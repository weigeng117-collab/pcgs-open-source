import {test,expect,type Page} from "@playwright/test";
import {mkdir,writeFile} from "node:fs/promises";
import {execSync} from "node:child_process";
import path from "node:path";
import type {} from "../src/app/layout-lab/lab";

const root=()=>test.info().outputPath('evidence');
const sourceHead=execSync("git rev-parse HEAD").toString().trim();
type IO={reads:number;writes:number;removes:number;keys:string[]};
declare global{interface Window{__REFRESH_IO__:IO;__REFRESH_FAULT__:(v:string)=>void}}
const read=(p:Page)=>p.evaluate(()=>window.__M2_LAB__!.read());
async function save(name:string,data:unknown){await mkdir(root(),{recursive:true});await writeFile(path.join(root(),name),JSON.stringify({sourceHead,data},null,2));}
async function instrument(p:Page){await p.addInitScript(()=>{
  const io:IO={reads:0,writes:0,removes:0,keys:[]};window.__REFRESH_IO__=io;
  let fault=new URL(location.href).searchParams.get("cacheFailure")??"";window.__REFRESH_FAULT__=v=>{fault=v;};
  const proto=Storage.prototype,get=proto.getItem,set=proto.setItem,remove=proto.removeItem;
  proto.getItem=function(k){if(k.startsWith("pcg:layout-lab:mock:")){io.reads++;if(fault==="read")throw new DOMException("blocked","SecurityError");}return get.call(this,k);};
  proto.setItem=function(k,v){if(k.startsWith("pcg:layout-lab:mock:")){io.writes++;io.keys.push(k);if(fault==="quota")throw new DOMException("full","QuotaExceededError");}return set.call(this,k,v);};
  proto.removeItem=function(k){if(k.startsWith("pcg:layout-lab:mock:")){io.removes++;if(fault==="remove")throw new DOMException("blocked","SecurityError");}return remove.call(this,k);};
});}
async function ready(p:Page){await p.waitForFunction(()=>{const s=window.__M2_LAB__?.read();return s&&s.cache.state!=="reading"&&s.screen?.nodes===s.graph.nodes.length;});}
async function open(p:Page,mobile:boolean,url="/layout-lab"){await instrument(p);await p.setViewportSize(mobile?{width:412,height:839}:{width:1280,height:720});await p.goto(url);await ready(p);}
async function solve(p:Page){await p.getByRole("button",{name:"开始求解",exact:true}).click();await expect.poll(async()=>(await read(p)).report?.phase).toBe("settled");await ready(p);}
async function visible(p:Page){
  await ready(p);
  const proof=await p.evaluate(()=>{
    const panel=document.querySelector<HTMLElement>('[data-testid="lab-panel"]')!,v=visualViewport;
    const area={left:v?.offsetLeft??0,top:v?.offsetTop??0,right:Math.min(innerWidth,(v?.offsetLeft??0)+(v?.width??innerWidth)),bottom:Math.min(innerHeight,(v?.offsetTop??0)+(v?.height??innerHeight))};
    const bounds=panel.getBoundingClientRect();
    const blocks=[...panel.querySelectorAll<HTMLElement>("p,h1,button,output")].map(e=>{const r=e.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(e);return {text:e.textContent,rect:{x:r.x,y:r.y,right:r.right,bottom:r.bottom},lines:[...range.getClientRects()].map(r=>({x:r.x,y:r.y,right:r.right,bottom:r.bottom,unobscured:[r.x+2,(r.x+r.right)/2,r.right-2].every(x=>e.contains(document.elementFromPoint(x,(r.y+r.bottom)/2)))})),scrollHeight:e.scrollHeight,clientHeight:e.clientHeight};});
    return {area,panel:{x:bounds.x,y:bounds.y,right:bounds.right,bottom:bounds.bottom,scrollTop:panel.scrollTop},scrollY,blocks,screen:window.__M2_LAB__!.read().screen};
  });
  expect(proof.scrollY).toBe(0);expect(proof.panel.scrollTop).toBe(0);
  if(proof.blocks.some(b=>b.lines.some(l=>!l.unobscured)))await save("occlusion-failure.json",proof);
  for(const b of proof.blocks)expect(b.lines.every(l=>l.unobscured),b.text??"").toBe(true);
  for(const b of proof.blocks){expect(b.scrollHeight,b.text??"").toBeLessThanOrEqual(b.clientHeight+1);for(const r of [b.rect,...b.lines]){expect(r.x,b.text??"").toBeGreaterThanOrEqual(proof.area.left);expect(r.y,b.text??"").toBeGreaterThanOrEqual(proof.area.top);expect(r.right,b.text??"").toBeLessThanOrEqual(proof.area.right+1);expect(r.bottom,b.text??"").toBeLessThanOrEqual(Math.min(proof.area.bottom,proof.panel.bottom)+1);}}
  expect(proof.screen!.points.every(q=>q.inViewport)).toBe(true);expect(proof.screen!.labels.every(q=>q.readable)).toBe(true);return proof;
}
test.use({trace:"retain-on-failure"});

test("真实求解刷新恢复、预览隔离及完整手机说明",async({page,isMobile},info)=>{
  test.setTimeout(120000);const records:unknown[]=[],errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
  try{
    await open(page,isMobile);const first=await read(page);expect(first.cache.state).toBe("empty");expect(await page.evaluate(()=>window.__REFRESH_IO__.writes)).toBe(0);
    await page.getByRole("button",{name:"加入局部测试节点"}).click();await ready(page);await solve(page);
    const committed=await read(page);expect(committed.cache.state).toBe("saved");expect(committed.report!.movedIds).toHaveLength(12);expect(await page.evaluate(()=>window.__REFRESH_IO__.writes)).toBe(2);
    const serialized=await page.evaluate(k=>localStorage.getItem(k),committed.cache.key);
    await page.reload();await ready(page);const restored=await read(page);expect(restored.cache.state).toBe("restored");expect(restored.committed).toEqual(committed.committed);expect(restored.graph).toEqual(committed.graph);expect(restored.report).toBeNull();expect(restored.candidate.realTicks).toBe(0);expect(await page.evaluate(()=>window.__REFRESH_IO__.writes)).toBe(0);
    const point=restored.screen!.points.find(p=>restored.activeIds.includes(p.id)&&restored.screen!.points.every(q=>q.id===p.id||Math.hypot(q.x-p.x,q.y-p.y)>q.radius+p.radius+2))!;expect(point).toBeTruthy();
    if(isMobile)await page.touchscreen.tap(point.x,point.y);else await page.mouse.click(point.x,point.y);
    await expect.poll(async()=>(await read(page)).selected).toBe(point.id);await expect.poll(async()=>(await read(page)).screen?.labels.find(l=>l.id===point.id)?.readable).toBe(true);
    const viewport=await visible(page);await mkdir(root(),{recursive:true});await page.screenshot({path:path.join(root(),`${info.project.name}-restored.png`),fullPage:false});records.push({stage:"restored",before:committed,after:await read(page),viewport});
    await page.evaluate(()=>window.__M2_LAB__!.start("continuous"));await expect.poll(async()=>(await read(page)).preview!==null).toBe(true);
    await page.waitForTimeout(1000);expect(await page.evaluate(()=>window.__REFRESH_IO__.writes)).toBe(0);expect(await page.evaluate(k=>localStorage.getItem(k),committed.cache.key)).toBe(serialized);
    await page.reload();await ready(page);expect((await read(page)).committed).toEqual(committed.committed);expect((await read(page)).report).toBeNull();records.push({stage:"reload-during-solve",snapshot:await read(page)});
    await page.evaluate(()=>window.__M2_LAB__!.start("continuous"));await expect.poll(async()=>(await read(page)).preview!==null).toBe(true);await page.getByRole("button",{name:"停止",exact:true}).click();expect(await page.evaluate(()=>window.__REFRESH_IO__.writes)).toBe(0);
    await page.evaluate(()=>window.__M2_LAB__!.start("budget"));await expect.poll(async()=>(await read(page)).report?.phase).toBe("budget");expect(await page.evaluate(k=>localStorage.getItem(k),committed.cache.key)).toBe(serialized);records.push({stage:"budget",viewport:await visible(page)});
    await page.evaluate(()=>{const a=window.__M2_LAB__!;a.start("continuous");a.stop();a.reset();a.add();a.start();});await expect.poll(async()=>(await read(page)).report?.phase).toBe("settled");await ready(page);
    const rapid=await read(page);expect(rapid.graph.nodes.length).toBe(isMobile?120:180);expect(rapid.cache.state).toBe("saved");await page.reload();await ready(page);expect((await read(page)).committed).toEqual(rapid.committed);records.push({stage:"rapid",snapshot:await read(page)});
    expect(errors).toEqual([]);
  }finally{await save(`${info.project.name}-refresh.json`,{records,errors,last:await read(page).catch(()=>null)});}
});

test("样本和视口键隔离、损坏缓存与存储异常",async({page,isMobile},info)=>{
  test.setTimeout(180000);const records:unknown[]=[];
  try{
    await open(page,isMobile);await page.getByRole("button",{name:"加入局部测试节点"}).click();await ready(page);await solve(page);const a=await read(page),aRaw=await page.evaluate(k=>localStorage.getItem(k),a.cache.key);
    await page.getByRole("button",{name:"切换样本"}).click();await ready(page);expect((await read(page)).sample).toBe(1);expect((await read(page)).cache.key).not.toBe(a.cache.key);await page.getByRole("button",{name:"加入局部测试节点"}).click();await ready(page);await solve(page);const b=await read(page);
    await page.reload();await ready(page);expect((await read(page)).sample).toBe(1);expect((await read(page)).committed).toEqual(b.committed);expect(await page.evaluate(k=>localStorage.getItem(k),a.cache.key)).toBe(aRaw);
    await page.setViewportSize(isMobile?{width:1280,height:720}:{width:412,height:839});await expect.poll(async()=>(await read(page)).mobile).toBe(!isMobile);await ready(page);expect((await read(page)).cache.key).not.toBe(b.cache.key);expect((await read(page)).committed.positions).toEqual((await read(page)).baseline.positions);records.push({stage:"different-budget",snapshot:await read(page),viewport:await visible(page)});
    await page.setViewportSize(isMobile?{width:412,height:839}:{width:1280,height:720});await expect.poll(async()=>(await read(page)).mobile).toBe(isMobile);await ready(page);expect((await read(page)).committed).toEqual(b.committed);
    await page.evaluate(()=>localStorage.setItem("foreign-refresh-test","keep"));await page.getByRole("button",{name:"恢复初始"}).click();await ready(page);expect(await page.evaluate(k=>localStorage.getItem(k),b.cache.key)).toBeNull();expect(await page.evaluate(k=>localStorage.getItem(k),a.cache.key)).toBe(aRaw);expect(await page.evaluate(()=>localStorage.getItem("foreign-refresh-test"))).toBe("keep");
    await page.reload();await ready(page);expect((await read(page)).cache.state).toBe("empty");
    for(const corruption of ["json","identity","missing","nonfinite"]){
      await page.evaluate(()=>window.__M2_LAB__!.add());await ready(page);const valid=await read(page);
      const raw=await page.evaluate(({key,corruption})=>{const e=JSON.parse(localStorage.getItem(key)!);if(corruption==="identity")e.scope.sourceId="wrong";if(corruption==="missing")delete e.snapshot.positions[Object.keys(e.snapshot.positions)[0]!];if(corruption==="nonfinite")e.snapshot.positions[Object.keys(e.snapshot.positions)[0]!].x=null;const raw=corruption==="json"?"{bad":JSON.stringify(e);localStorage.setItem(key,raw);return raw;},{key:valid.cache.key,corruption});
      await page.reload();await ready(page);const fallback=await read(page);expect(fallback.cache.state).toBe("invalid");expect(fallback.committed.positions).toEqual(fallback.baseline.positions);expect(await page.evaluate(k=>localStorage.getItem(k),fallback.cache.key)).toBe(raw);expect(await page.evaluate(()=>window.__REFRESH_IO__.writes)).toBe(0);records.push({stage:corruption,state:fallback.cache,viewport:await visible(page)});
    }
    await page.getByRole("button",{name:"恢复初始"}).click();await page.getByRole("button",{name:"加入局部测试节点"}).click();await ready(page);await solve(page);const saved=await read(page),savedRaw=await page.evaluate(k=>localStorage.getItem(k),saved.cache.key);
    await page.evaluate(()=>window.__REFRESH_FAULT__("quota"));await solve(page);expect((await read(page)).cache.state).toBe("write-failed");expect((await read(page)).committed.positions).toEqual((await read(page)).baseline.positions);expect(await page.evaluate(k=>localStorage.getItem(k),saved.cache.key)).toBe(savedRaw);records.push({stage:"quota",viewport:await visible(page)});
    await page.evaluate(()=>window.__REFRESH_FAULT__("remove"));await page.getByRole("button",{name:"恢复初始"}).click();expect((await read(page)).cache.state).toBe("clear-failed");expect(await page.evaluate(k=>localStorage.getItem(k),saved.cache.key)).toBe(savedRaw);
    await page.goto("/layout-lab?m2sample=1&cacheFailure=read");await ready(page);expect((await read(page)).cache.state).toBe("unavailable");expect((await read(page)).committed.positions).toEqual((await read(page)).baseline.positions);expect(await page.evaluate(()=>window.__REFRESH_IO__.writes)).toBe(0);records.push({stage:"disabled",viewport:await visible(page)});
    await mkdir(root(),{recursive:true});await page.screenshot({path:path.join(root(),`${info.project.name}-fallback.png`),fullPage:false});
  }finally{await save(`${info.project.name}-faults.json`,records);}
});

test("缓存路径同工作负载性能与非逐帧写入",async({page,isMobile},info)=>{
 test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
  test.skip(process.env.REFRESH_PROFILE!=="1","显式12长样本，不混入普通回归");test.setTimeout(540000);const records:unknown[]=[];
  await open(page,isMobile);const env=await page.evaluate(()=>{const gl=document.querySelector("canvas")!.getContext("webgl2")!,ext=gl.getExtension("WEBGL_debug_renderer_info");return {userAgent:navigator.userAgent,dpr:devicePixelRatio,gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)};});
  try{for(const workload of ["continuous","settled"] as const)for(let round=0;round<3;round++){
    await page.evaluate(()=>{const a=window.__M2_LAB__!;a.reset();a.add();});await ready(page);await page.evaluate(c=>window.__M2_LAB__!.start(c?"continuous":"normal"),workload==="continuous");await expect.poll(async()=>(await read(page)).report?.phase).toBe(workload==="continuous"?"running":"settled");await page.waitForTimeout(5000);
    const begin=await page.waitForFunction(()=>{const a=window.__M2_LAB__!,s=a.read();if(!s.screen)return null;a.beginMeasurement();return {snapshot:s,io:{...window.__REFRESH_IO__}};});const before=(await begin.jsonValue())!;await begin.dispose();await page.waitForTimeout(30000);
    const end=await page.waitForFunction(()=>{const a=window.__M2_LAB__!,s=a.read();return s.screen?{snapshot:s,io:{...window.__REFRESH_IO__},measurement:a.endMeasurement()}:null;});const after=(await end.jsonValue())!;await end.dispose();
    const stopCallMs=await page.evaluate(()=>{const t=performance.now();window.__M2_LAB__!.stop();return performance.now()-t;});await expect.poll(async()=>{const s=await read(page);return s.candidate.objects===0&&s.candidate.initializing===0&&s.owners.every(o=>Object.values(o).every(v=>v===0));}).toBe(true);
    const summary=(s:typeof before.snapshot)=>({report:s.report,cache:s.cache,candidate:s.candidate,owners:s.owners,visible:s.graph.nodes.length,edges:s.graph.edges.length,labels:s.screen?.labels.length});
    records.push({workload,round,env,before:summary(before.snapshot),after:summary(after.snapshot),ioBefore:before.io,ioAfter:after.io,measurement:after.measurement,stopCallMs});await save(`${info.project.name}-profile.json`,records);
    expect(after.io.writes).toBe(before.io.writes);expect(after.snapshot.cache.counters.writes).toBe(before.snapshot.cache.counters.writes);expect(after.measurement!.fps).toBeGreaterThanOrEqual(isMobile?30:45);expect(after.snapshot.graph.nodes.length).toBe(isMobile?120:180);expect(after.snapshot.report!.active+after.snapshot.report!.boundary).toBe(13);expect(after.snapshot.report!.phase).toBe(before.snapshot.report!.phase);
    if(workload==="continuous")expect(after.snapshot.report!.ticks-before.snapshot.report!.ticks).toBeGreaterThan(100);else expect(after.snapshot.report!.ticks).toBe(before.snapshot.report!.ticks);expect(after.snapshot.screen!.points.every(p=>p.inViewport)).toBe(true);expect(after.snapshot.screen!.labels.every(l=>l.readable)).toBe(true);
  }}finally{await save(`${info.project.name}-profile.json`,records);}
});
