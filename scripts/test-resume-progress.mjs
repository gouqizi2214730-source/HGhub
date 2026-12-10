import assert from "node:assert/strict";

export async function testResumeProgress({ page, dispatch, base, report }) {
  // The second work keeps its entry episode in a later playlist, as multi-list sources do.
  const code = `export const meta = {id:"fixture.resume",name:"续播测试源",version:"1.0.0",protocol:1,allowInsecureHttp:true,defaultHeaders:{"X-Fixture-Token":"local-fixture"}};
    export default () => ({
      feed:{list:()=>({items:[
        {id:"single",title:"续播测试剧",type:"series",episodeCount:2,entryEpisodeId:"ep1"},
        {id:"lists",title:"多列表测试剧",type:"series",episodeCount:2,entryEpisodeId:"later"}
      ],next:null})},
      media:{
        getDetail({id}){return id==="lists"
          ?{id,title:"多列表测试剧",playlists:[{id:"main",episodes:[{id:"first",index:1,label:"首列表分集"}]},{id:"other",episodes:[{id:"later",index:1,label:"次列表分集"}]}]}
          :{id,title:"续播测试剧",playlists:[{id:"main",episodes:[{id:"ep1",index:1,label:"第1集"},{id:"ep2",index:2,label:"第2集"}]}]};},
        resolvePlayback:()=>({streams:[{url:${JSON.stringify(base)}+"/clip.mp4",format:"progressive",label:"原画"}]})
      }
    });`;
  const imported = await dispatch({action:"import",params:{code}});
  assert(imported.ok, JSON.stringify(imported));
  await page.evaluate(() => localStorage.setItem("hpp.preferences", JSON.stringify({autoNext:false})));
  await page.reload();

  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const rail = page.getByRole("navigation", {name:"主导航"});
  const details = page.getByRole("dialog", {name:"作品详情"});
  const watching = page.locator(".hg-watching video");
  const saved = () => page.waitForResponse(r => r.url().endsWith("/__hpp_test_ipc") && r.request().postDataJSON().action === "library.progress.set" && r.request().postDataJSON().params.positionSec >= 3);
  // The home queue is shuffled, so each work is continued whichever order it arrives in.
  const works = {"续播测试剧":"第1集 /", "多列表测试剧":"次列表分集 /"};
  for (let index = 0; index < 2; index++) {
    if (index) {
      await rail.getByRole("button", {name:"首页", exact:true}).click();
      await page.getByRole("button", {name:"下一个", exact:true}).click();
    }
    await page.locator(".mode-preview video").waitFor();
    const title = await page.locator(".hg-preview-copy h1").innerText();
    assert(title in works, title);
    const stored = saved();
    await page.locator(".mode-preview video").evaluate(video => { video.currentTime = 3; video.dispatchEvent(new Event("timeupdate")); video.pause(); });
    await stored;

    await rail.getByRole("button", {name:"我的", exact:true}).click();
    await page.getByRole("navigation", {name:"片库分栏"}).getByRole("button", {name:/^历史/}).click();
    const card = page.locator(".hpp-local-entry").filter({hasText:title});
    assert.match(await card.innerText(), /看到 0:03/);
    await card.getByRole("button", {name:"继续观看", exact:true}).click();
    await details.getByRole("button", {name:"继续观看", exact:true}).click();
    await page.waitForFunction(() => { const video = document.querySelector(".hg-watching video"); return video?.readyState >= 2 && video.currentTime > .2; });
    const position = await watching.evaluate(video => video.currentTime);
    assert(position >= 3, `${title}: expected to resume at 3s, started at ${position}s`);
    const heading = await page.locator(".hg-watch-title").innerText();
    assert(heading.includes(works[title]), `${title}: expected ${works[title]}, got ${heading.replace(/\n/g, " | ")}`);
    await page.getByRole("button", {name:"返回", exact:true}).click();
  }
  assert.deepEqual(errors, []);
  report.passed.push("History continues an episode saved by the home feed: the recorded episode plays from its saved position, in single- and multi-list works");
}
