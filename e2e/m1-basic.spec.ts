import { test, expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { execSync } from "node:child_process";
import path from "node:path";
import type { BasicFrame } from "../src/modules/rendering/basic/input";
import type { BasicEvidence } from "../src/modules/rendering/basic/basic-graph";

type Snapshot = {input:BasicFrame;screen:BasicEvidence|null;resources:{geometry:number;material:number;instances:number;canvas:number;subscriptions:number}};
const root=()=>test.info().outputPath('evidence');
const head=execSync("git rev-parse HEAD").toString().trim();
const snapshot=(page:Page)=>page.evaluate(()=>window.__BASIC_GRAPH_TEST__!.snapshot()) as Promise<Snapshot>;
async function ready(page:Page,count:number){await page.waitForFunction(()=>Boolean(window.__BASIC_GRAPH_TEST__));await expect.poll(async()=>{const s=await snapshot(page);return s.screen?.nodes===count&&s.screen.points.every((p,i)=>p.id===s.input.graph.nodes[i]?.id);}).toBe(true);}
async function save(name:string,data:unknown){await mkdir(root(),{recursive:true});await writeFile(path.join(root(),name),JSON.stringify({sourceHead:head,data},null,2));}
test.use({trace:"on",viewport:{width:1280,height:720}});

test("基础图真实拾取、错误恢复和资源释放",async({page,isMobile},info)=>{
  test.setTimeout(150_000);
  const count=isMobile?120:180;
  await page.setViewportSize(isMobile?{width:412,height:839}:{width:1280,height:720});
  const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});
  await page.goto("/graph");await ready(page,count);
  await expect(page.getByTestId("stored-count")).toHaveText("1000");
  const stages:unknown[]=[];
  for(const sample of ["a","b"]){
    await page.getByLabel("验证样本",{exact:true}).selectOption(sample);await ready(page,count);
    const before=await snapshot(page);const p=before.screen!.points[50]!;
    if(sample==="b")expect(before.input.graph.nodes.every(n=>!n.pinned)).toBe(true);
    expect(p.inViewport).toBe(true);
    if(isMobile)await page.touchscreen.tap(p.x,p.y);else await page.mouse.click(p.x,p.y);
    await expect(page.getByTestId("selection-id")).toHaveText(p.id);
    await expect.poll(async()=> (await snapshot(page)).screen?.labels.find(l=>l.id===p.id)?.readable).toBe(true);
    let current=await snapshot(page);expect(current.screen!.camera).toEqual(before.input.view.camera);
    expect(current.screen!.cameraDirection.z).toBeCloseTo(-1);
    const label=page.locator('[data-basic-label][data-selected="true"]');
    const rect=await label.boundingBox();expect(rect).not.toBeNull();
    const safe=current.screen!.area.safe;
    expect(rect!.x).toBeGreaterThanOrEqual(safe.x);expect(rect!.y).toBeGreaterThanOrEqual(safe.y);
    expect(rect!.x+rect!.width).toBeLessThanOrEqual(safe.x+safe.width+1);expect(rect!.y+rect!.height).toBeLessThanOrEqual(safe.y+safe.height+1);
    expect(current.screen!.nodes).toBe(count);expect(current.screen!.edges).toBe(current.input.graph.edges.length);
    expect(current.screen!.labels.length).toBeLessThanOrEqual(4);expect(current.screen!.points.every(p=>p.inViewport)).toBe(true);
    expect(current.screen!.area.scrollY).toBe(0);
    stages.push({sample,stage:"picked",snapshot:current});
    await mkdir(root(),{recursive:true});await page.screenshot({path:path.join(root(),`${info.project.name}-${sample}.png`),fullPage:false});
    await page.getByRole("button",{name:"反转输入顺序"}).click();
    await expect.poll(async()=> (await snapshot(page)).input.graph.nodes[0]!.id).toBe(before.input.graph.nodes.at(-1)!.id);
    await page.getByLabel("选择节点",{exact:true}).selectOption("");
    await expect(page.getByTestId("selection-id")).toHaveText("—");
    await ready(page,count);
    const point=(await snapshot(page)).screen!.points.find(n=>n.id===p.id)!;
    if(isMobile)await page.touchscreen.tap(point.x,point.y);else await page.mouse.click(point.x,point.y);
    await expect(page.getByTestId("selection-id")).toHaveText(p.id);
    // A drag ending over another sphere must not select it.
    await ready(page,count);
    const other=(await snapshot(page)).screen!.points.find(n=>n.id!==p.id&&n.inViewport)!;
    await page.mouse.move(point.x,point.y);await page.mouse.down();await page.mouse.move(other.x,other.y,{steps:8});await page.mouse.up();
    if(isMobile){const cdp=await page.context().newCDPSession(page);await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:point.x,y:point.y}]});await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:other.x,y:other.y}]});await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});await cdp.detach();}
    await expect(page.getByTestId("selection-id")).toHaveText(p.id);
    const picker=page.getByLabel("选择节点",{exact:true});await picker.focus();await picker.press("Home");await picker.press("ArrowDown");await picker.press("Enter");
    await expect.poll(async()=>(await snapshot(page)).input.view.selectedNodeId).toBe((await snapshot(page)).input.graph.nodes[0]!.id);
    await ready(page,count);
    current=await snapshot(page);expect(current.screen!.camera).toEqual(before.input.view.camera);stages.push({sample,stage:"reorder-keyboard",snapshot:current});
    await picker.selectOption("");await ready(page,count);
    if(isMobile){const cdp=await page.context().newCDPSession(page);await cdp.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[{x:point.x,y:point.y}]});await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:point.x+45,y:point.y+45}]});await cdp.send("Input.dispatchTouchEvent",{type:"touchMove",touchPoints:[{x:point.x,y:point.y}]});await cdp.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});await cdp.detach();}
    else{await page.mouse.move(point.x,point.y);await page.mouse.down();await page.mouse.move(point.x+45,point.y+45,{steps:6});await page.mouse.move(point.x,point.y,{steps:6});await page.mouse.up();}
    await expect(page.getByTestId("selection-id")).toHaveText("—");
  }
  for(const sample of ["invalid","empty"]){
    await page.getByLabel("验证样本",{exact:true}).selectOption(sample);
    await expect(page.getByText(sample==="invalid"?/无法显示图谱：节点坐标缺失/:/当前工作集为空/)).toBeVisible();
    await expect(page.locator("canvas")).toHaveCount(0);await expect(page.getByTestId("selection-id")).toHaveText("—");
    await expect.poll(async()=>(await snapshot(page)).resources).toEqual({geometry:0,material:0,instances:0,canvas:0,subscriptions:0});
    stages.push({sample,snapshot:await snapshot(page)});
  }
  await page.getByLabel("验证样本",{exact:true}).selectOption("a");await ready(page,count);
  for(let cycle=0;cycle<10;cycle++){
    await expect.poll(async()=>(await snapshot(page)).resources).toEqual({geometry:2,material:2,instances:1,canvas:1,subscriptions:1});
    await page.getByRole("button",{name:"卸载场景"}).click();
    await expect.poll(async()=>(await snapshot(page)).resources).toEqual({geometry:0,material:0,instances:0,canvas:0,subscriptions:0});
    stages.push({cycle,snapshot:await snapshot(page)});
    await page.getByRole("button",{name:"挂载场景"}).click();await ready(page,count);
  }
  await save(`${info.project.name}-functional.json`,{stages,errors});expect(errors).toEqual([]);
});

test("基础绘制串行性能采样",async({page,isMobile},info)=>{
 test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
  test.skip(process.env.BASIC_PROFILE!=="1","显式 BASIC_PROFILE=1 串行运行");test.setTimeout(160_000);
  await page.setViewportSize(isMobile?{width:412,height:839}:{width:1280,height:720});
  await page.goto("/graph");await ready(page,isMobile?120:180);
  const environment=await page.evaluate(()=>{const gl=document.querySelector("canvas")!.getContext("webgl2")!;const ext=gl.getExtension("WEBGL_debug_renderer_info");return {userAgent:navigator.userAgent,dpr:devicePixelRatio,gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):"不可用"};});
  const runs=[];
  for(let i=0;i<3;i++) {await page.waitForTimeout(5000);await page.evaluate(()=>window.__BASIC_GRAPH_TEST__!.begin());await page.waitForTimeout(30_000);runs.push(await page.evaluate(()=>window.__BASIC_GRAPH_TEST__!.end()));}
  await save(`${info.project.name}-profile.json`,{environment,runs});
  for(const run of runs){expect(run.fps).toBeGreaterThanOrEqual(isMobile?30:45);expect(run.screen!.nodes).toBe(isMobile?120:180);expect(run.drawCallsMax).toBeLessThanOrEqual(2);}
});
