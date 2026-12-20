import { test,expect,type Page } from "@playwright/test";
import { mkdir,writeFile } from "node:fs/promises";
import { execSync } from "node:child_process";
import path from "node:path";
import type {} from "../src/app/layout-lab/lab";

const root=()=>test.info().outputPath('evidence');
const head=execSync("git rev-parse HEAD").toString().trim();
const read=(p:Page)=>p.evaluate(()=>window.__M2_LAB__!.read());
function compact(s:Awaited<ReturnType<typeof read>>){return {sample:s.sample,attached:s.attached,selected:s.selected,report:s.report,owners:s.owners,candidate:s.candidate,renderer:s.renderer,visible:s.graph.nodes.length,edges:s.graph.edges.length,labels:s.screen?.labels.length??0,landmarks:s.landmarks};}
const idle=(s:Awaited<ReturnType<typeof read>>)=>s.candidate.objects===0&&s.candidate.initializing===0&&s.owners.every(o=>Object.values(o).every(v=>v===0));
async function ready(p:Page,count:number){await p.waitForFunction(()=>!!window.__M2_LAB__);await expect.poll(async()=>(await read(p)).screen?.nodes).toBe(count);}
async function save(name:string,data:unknown){await mkdir(root(),{recursive:true});await writeFile(path.join(root(),name),JSON.stringify({sourceHead:head,data},null,2));}
test.use({trace:"retain-on-failure"});

test("局部真实求解、拾取、取消与十次释放",async({page,isMobile},info)=>{
  test.setTimeout(150000);
  const cap=isMobile?120:180,records:unknown[]=[];
  const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
  await page.setViewportSize(isMobile?{width:412,height:839}:{width:1280,height:720});
  try {
    await page.goto("/layout-lab");await ready(page,cap-1);
    for(let sample=0;sample<2;sample++){
      if(sample){await page.getByRole("button",{name:"切换样本"}).click();await expect.poll(async()=>(await read(page)).sample).toBe(1);await ready(page,cap-1);}
      const initial=await read(page);
      await page.getByRole("button",{name:"加入局部测试节点"}).click();await ready(page,cap);
      const before=await read(page);
      for(const [id,point] of Object.entries(initial.committed.positions))expect(before.committed.positions[id]).toEqual(point);
      await page.getByRole("button",{name:"开始求解"}).click();
      await expect.poll(async()=>(await read(page)).report?.phase,{timeout:15000}).toBe("settled");
      await expect.poll(async()=>idle(await read(page))).toBe(true);await ready(page,cap);
      const settled=await read(page);
      expect(settled.candidate.realTicks).toBeGreaterThanOrEqual(settled.report!.ticks);expect(settled.candidate.generatedRenderObjects).toBe(0);
      expect(settled.report!.ticks).toBeGreaterThan(8);expect(settled.report!.movedIds.length).toBeGreaterThan(0);
      expect(settled.activeIds.some(id=>JSON.stringify(settled.committed.positions[id])!==JSON.stringify(before.committed.positions[id]))).toBe(true);
      for(const n of before.graph.nodes)if(!before.activeIds.includes(n.id))expect(settled.committed.positions[n.id]).toEqual(before.committed.positions[n.id]);
      expect(settled.graph).toEqual(before.graph);expect(settled.landmarks.passed).toBe(true);expect(settled.landmarks.diameter).toBeGreaterThan(0);
      expect(settled.screen!.points.every(p=>p.inViewport)).toBe(true);expect(settled.screen!.area.scrollY).toBe(0);
      const point=settled.screen!.points.find(p=>settled.activeIds.includes(p.id)&&settled.screen!.points.every(q=>q.id===p.id||Math.hypot(q.x-p.x,q.y-p.y)>q.radius+p.radius+2));
      expect(point).toBeTruthy();
      if(isMobile)await page.touchscreen.tap(point!.x,point!.y);else await page.mouse.click(point!.x,point!.y);
      await expect.poll(async()=>(await read(page)).selected).toBe(point!.id);
      await expect.poll(async()=>(await read(page)).screen?.labels.find(l=>l.id===point!.id)?.readable).toBe(true);
      await page.waitForTimeout(250);expect((await read(page)).report!.ticks).toBe(settled.report!.ticks);
      const picked=await read(page);expect(picked.screen!.labels.length).toBeLessThanOrEqual(4);expect(picked.screen!.labels.every(l=>l.readable)).toBe(true);
      await mkdir(root(),{recursive:true});await page.screenshot({path:path.join(root(),`${info.project.name}-${sample}.png`),fullPage:false});
      records.push({sample,before,settled,picked:{...compact(picked),screen:picked.screen}});
      await page.evaluate(()=>window.__M2_LAB__!.start("budget"));await expect.poll(async()=>(await read(page)).report?.phase).toBe("budget");expect((await read(page)).committed).toEqual(picked.committed);await expect.poll(async()=>idle(await read(page))).toBe(true);
      for(let cycle=0;cycle<5;cycle++){
        await page.evaluate(()=>window.__M2_LAB__!.start("continuous"));await expect.poll(async()=>(await read(page)).report?.ticks??0).toBeGreaterThan(0);
        await page.getByRole("button",{name:"卸载场景"}).click();await expect(page.locator("canvas")).toHaveCount(0);
        await expect.poll(async()=>{const s=await read(page);return idle(s)&&Object.values(s.renderer).every(v=>v===0);}).toBe(true);
        const stopped=await read(page);await page.waitForTimeout(100);expect((await read(page)).report?.ticks).toBe(stopped.report?.ticks);
        records.push({sample,cycle,stopped:compact(stopped)});
        await page.getByRole("button",{name:"挂载场景"}).click();await ready(page,cap);
        await expect.poll(async()=>(await read(page)).renderer).toEqual({geometry:2,material:2,instances:1,canvas:1,subscriptions:1});
      }
    }
    // Same-turn replacement while candidate initialization is pending.
    await page.evaluate(()=>{const a=window.__M2_LAB__!;a.start("continuous");a.stop();a.start();});
    await expect.poll(async()=>(await read(page)).report?.phase,{timeout:15000}).toBe("settled");await expect.poll(async()=>idle(await read(page))).toBe(true);
    records.push({replacement:compact(await read(page))});expect(errors).toEqual([]);
    const pending=await page.evaluate(async()=>{
      const a=window.__M2_LAB__!;a.start("continuous");
      for(let i=0;i<40;i++){await Promise.resolve();if(a.read().candidate.initializing>0){const before=a.read();a.stop();return {observed:true,before};}}
      a.stop();return {observed:false};
    });
    expect(pending.observed).toBe(true);await expect.poll(async()=>idle(await read(page))).toBe(true);records.push({pending:{observed:pending.observed,before:pending.before?compact(pending.before):null}});
    await page.evaluate(()=>window.__M2_LAB__!.start("continuous"));await expect.poll(async()=>(await read(page)).report?.ticks??0).toBeGreaterThan(0);
    await page.getByRole("button",{name:"切换样本"}).click();await ready(page,cap-1);await expect.poll(async()=>idle(await read(page))).toBe(true);
    await page.waitForTimeout(200);expect((await read(page)).report).toBeNull();records.push({replacedScene:compact(await read(page))});expect(errors).toEqual([]);
  } finally {await save(`${info.project.name}-functional.json`,{records,errors,last:await read(page).then(compact).catch(()=>null)});}
});

test("求解与收敛分离性能采样",async({page,isMobile},info)=>{
 test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
  test.skip(process.env.LOCAL_PROFILE!=="1","显式长采样，不混入普通回归");test.setTimeout(540000);
  const cap=isMobile?120:180,records:unknown[]=[];
  await page.setViewportSize(isMobile?{width:412,height:839}:{width:1280,height:720});await page.goto("/layout-lab");await ready(page,cap-1);
  const env=await page.evaluate(()=>{const c=document.querySelector("canvas")!,gl=c.getContext("webgl2")!;const ext=gl.getExtension("WEBGL_debug_renderer_info");return {userAgent:navigator.userAgent,dpr:devicePixelRatio,gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};});
  try {
    for(const workload of ["continuous","settled"] as const)for(let round=0;round<3;round++){
      await page.evaluate(()=>window.__M2_LAB__!.reset());await ready(page,cap-1);await page.evaluate(()=>window.__M2_LAB__!.add());await ready(page,cap);
      await page.evaluate(continuous=>window.__M2_LAB__!.start(continuous?"continuous":"normal"),workload==="continuous");
      await expect.poll(async()=>(await read(page)).report?.phase,{timeout:15000}).toBe(workload==="continuous"?"running":"settled");
      await page.waitForTimeout(5000);
      // BasicGraph invalidates evidence on each input commit. Capture evidence and
      // measurement boundary atomically on a rendered frame; never reuse a stale
      // screen from a previous layout or stop the solver to make sampling pass.
      const beginning=await page.waitForFunction(()=>{const api=window.__M2_LAB__!,s=api.read();if(!s.screen)return null;api.beginMeasurement();return s;});
      const before=(await beginning.jsonValue())!;await beginning.dispose();await page.waitForTimeout(30000);
      const ending=await page.waitForFunction(()=>{const api=window.__M2_LAB__!,after=api.read();return after.screen?{after,measurement:api.endMeasurement()}:null;});
      const {measurement,after}=(await ending.jsonValue())!;await ending.dispose();
      const stopStart=Date.now(),stop=await page.evaluate(()=>{const t=performance.now();window.__M2_LAB__!.stop();return performance.now()-t;});await expect.poll(async()=>idle(await read(page))).toBe(true);
      const record={workload,round,env,before:compact(before),after:compact(after),measurement,stopCallMs:stop,quiescenceUpperBoundMs:Date.now()-stopStart,stopped:compact(await read(page))};records.push(record);await save(`${info.project.name}-profile.json`,records);
      expect(measurement!.fps).toBeGreaterThanOrEqual(isMobile?30:45);expect(after.screen!.nodes).toBe(cap);expect(after.report!.active+after.report!.boundary).toBe(13);
      expect(before.report!.phase).toBe(workload==="continuous"?"running":"settled");expect(after.report!.phase).toBe(before.report!.phase);
      if(workload==="continuous")expect(after.report!.ticks-before.report!.ticks).toBeGreaterThan(100);else expect(after.report!.ticks).toBe(before.report!.ticks);
      expect(after.screen!.points.every(p=>p.inViewport)).toBe(true);expect(after.screen!.labels.every(l=>l.readable)).toBe(true);
    }
  } finally {await save(`${info.project.name}-profile.json`,records);}
});
