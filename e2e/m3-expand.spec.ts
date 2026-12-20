import {test,expect,type Page} from "@playwright/test";
test("MASTER mobile width must use mobile admission after explicit reframe",async({page},info)=>{
  await page.setViewportSize({width:1280,height:900});await page.goto("/expand-lab");await ready(page);
  await page.getByLabel("验证样本").selectOption("1k");await ready(page);
  await page.getByRole("button",{name:"展开 英语",exact:true}).click();await ready(page);
  expect((await read(page)).screen!.nodes).toBeGreaterThan(120);
  await page.setViewportSize({width:390,height:844});
  await page.getByRole("button",{name:"重新取景",exact:true}).click();await ready(page);
  await page.screenshot({path:info.outputPath("mobile-after-desktop.png"),fullPage:false});
  const result=await read(page);await info.attach("actual-state",{body:JSON.stringify(result),contentType:"application/json"});
  expect.soft(result.state!.committed!.context.intent.budget.device).toBe("mobile");
  expect(result.screen!.nodes).toBeLessThanOrEqual(120);
  await visible(page);
});
test("MASTER empty Back during camera restores actual committed camera",async({page},info)=>{
  await page.goto("/expand-lab");await ready(page);
  const baseline=(await read(page)).state!.committed!.context;
  await page.getByRole("button",{name:"展开 A",exact:true}).click();
  await page.waitForFunction(()=>{const r=window.__M3_WEB__?.read();return r?.resources.animations===1&&r.state?.pending?.previewCamera&&JSON.stringify(r.state.pending.previewCamera)!==JSON.stringify(r.state.committed?.context.camera);});
  await page.getByRole("button",{name:"返回",exact:true}).click();await ready(page);
  await page.waitForTimeout(450);
  await page.screenshot({path:info.outputPath("empty-back-camera.png"),fullPage:false});
  const result=await read(page);await info.attach("actual-state",{body:JSON.stringify(result),contentType:"application/json"});
  expect(result.state!.committed!.context).toEqual(baseline);
  expect(result.screen!.camera).toEqual(baseline.camera);
});
import {mkdir,writeFile} from "node:fs/promises";
import {execSync} from "node:child_process";
import path from "node:path";
import type {} from "../src/app/expand-lab/lab";
const sourceHead=execSync("git rev-parse HEAD").toString().trim();
const root=()=>test.info().outputPath('evidence');
const read=(p:Page)=>p.evaluate(()=>window.__M3_WEB__!.read());
const consoleErrors=new WeakMap<Page,string[]>();
test.beforeEach(({page})=>{const errors:string[]=[];consoleErrors.set(page,errors);page.on("pageerror",e=>errors.push(e.message));page.on("console",m=>{if(m.type()==="error")errors.push(m.text());});});
test.afterEach(({page})=>{expect(consoleErrors.get(page)).toEqual([]);});
async function ready(p:Page){await p.waitForFunction(()=>{const r=window.__M3_WEB__?.read();return r?.state?.committed&&!r.state.pending&&r.screen?.generation===r.state.committed.generation&&r.resources.animations===0;});}
async function save(p:Page,name:string){await mkdir(root(),{recursive:true});await p.screenshot({path:path.join(root(),name+".png"),fullPage:false});await writeFile(path.join(root(),name+".json"),JSON.stringify({sourceHead,data:await read(p)},null,2));}
async function pick(p:Page,kind:"node"|"supernode",id:string){await ready(p);const point=(await read(p)).screen!.points.find(n=>n.ref.kind===kind&&n.ref.id===id)!;expect(point,`${kind}:${id}`).toBeTruthy();expect(point.readable).toBe(true);const x=point.x+(kind==="supernode"?point.radius*.95:0);if(await p.evaluate(()=>matchMedia("(pointer: coarse)").matches))await p.touchscreen.tap(x,point.y);else await p.mouse.click(x,point.y);await ready(p);if(kind==="node")expect((await read(p)).state!.committed!.context.intent.selectedNodeId).toBe(id);}
async function visible(p:Page){await ready(p);const r=await read(p);expect(await p.evaluate(()=>scrollY)).toBe(0);for(const point of r.screen!.points)expect(point.readable,point.key).toBe(true);expect(r.screen!.labels.every(l=>l.readable)).toBe(true);expect(r.screen!.nodes).toBe(r.state!.committed!.projection.graph.nodes.length+r.state!.committed!.projection.graph.supernodes.length);
  const f=r.state!.committed!,mandatory=new Set([f.context.intent.selectedNodeId,f.context.intent.focusNodeId,...f.context.intent.contextLandmarkIds,...f.projection.graph.bridges.flatMap(b=>{const e=f.projection.graph.edges.find(e=>e.id===b.edgeId)!;return [e.sourceId,e.targetId];})].filter(Boolean));
  for(const id of mandatory){const found=r.screen!.labels.some(l=>l.key===JSON.stringify(["node",id]));if(!found)await save(p,`missing-label-${id}`);expect(found,`required label ${id}`).toBe(true);}
  const dom=await p.evaluate(()=>[...document.querySelectorAll<HTMLElement>("main button,main select,main [role=status]")].map(e=>{const b=e.getBoundingClientRect();return {text:e.textContent,visible:b.width>0&&b.height>0&&b.x>=0&&b.y>=0&&b.right<=innerWidth&&b.bottom<=innerHeight};}));for(const d of dom)expect(d.visible,d.text??"").toBe(true);
}
test("F2 actual picking expands shared nodes and Back restores complete context",async({page},info)=>{
  await page.goto("/expand-lab");await ready(page);await visible(page);await save(page,info.project.name+"-f2-base");
  await pick(page,"supernode","A");const a=(await read(page)).state!.committed!;expect(a.context.intent.expandedCommunityIds).toEqual(["A"]);
  await pick(page,"supernode","B");const ab=(await read(page)).state!.committed!;expect(ab.context.intent.expandedCommunityIds).toEqual(["A","B"]);await visible(page);
  await page.getByRole("button",{name:"收起 A",exact:true}).click();await ready(page);const b=(await read(page)).state!.committed!;expect(b.projection.graph.nodes.filter(n=>n.id==="s")).toHaveLength(1);for(const id of ["s","r"])expect(b.context.committedLayout.canonical.positions[id]).toEqual(a.context.committedLayout.canonical.positions[id]);await visible(page);await save(page,info.project.name+"-f2-collapse");
  await page.getByRole("button",{name:"返回",exact:true}).click();await ready(page);expect((await read(page)).state!.committed!.context).toEqual(ab.context);await visible(page);await save(page,info.project.name+"-f2-back");
});
test("F3 pure communities and typed same-name entities are distinct",async({page},info)=>{
  await page.goto("/expand-lab");await ready(page);await page.getByLabel("验证样本").selectOption("F3");await ready(page);expect((await read(page)).state!.committed!.projection.graph.nodes).toHaveLength(0);expect((await read(page)).screen!.nodes).toBe(3);await visible(page);await save(page,info.project.name+"-f3");
  await page.getByLabel("验证样本").selectOption("typed");await ready(page);const points=(await read(page)).screen!.points.filter(p=>p.ref.id==="a");expect(points).toHaveLength(2);expect(new Set(points.map(p=>p.key)).size).toBe(2);await pick(page,"node","a");expect((await read(page)).state!.committed!.context.intent.selectedNodeId).toBe("a");await pick(page,"supernode","a");expect((await read(page)).state!.committed!.context.intent.expandedCommunityIds).toContain("a");await save(page,info.project.name+"-typed");
});

test("1k real bridges stay visible through expansion and explicit viewport reframing",async({page},info)=>{
  await page.goto("/expand-lab");await ready(page);await page.getByLabel("验证样本").selectOption("1k");await ready(page);
  const initial=(await read(page)).state!.committed!,bridge=initial.projection.graph.edges.find(e=>e.sourceId==="node-sea-english"&&e.targetId==="node-sea-career")!;expect(bridge).toBeTruthy();
  for(const button of ["展开 英语","展开 航海职业","收起 英语"]){await page.getByRole("button",{name:button,exact:true}).click();await ready(page);const f=(await read(page)).state!.committed!;expect(f.projection.graph.edges.find(e=>e.id===bridge.id)).toEqual(bridge);await visible(page);}
  await pick(page,"node","node-sea-english");await visible(page);await save(page,info.project.name+"-1k-bridge");
  await page.getByRole("button",{name:"查看依据",exact:true}).click();await page.getByRole("button",{name:"重新取景",exact:true}).click();await ready(page);await visible(page);await save(page,info.project.name+"-1k-panel");
  const before=(await read(page)).state!.committed!.context;await page.getByRole("button",{name:"重新取景",exact:true}).click();await ready(page);
  const size=page.viewportSize()!;await page.setViewportSize({width:size.width,height:size.height-55});await page.getByRole("button",{name:"返回",exact:true}).click();await ready(page);expect((await read(page)).state!.committed!.context).toEqual(before);await expect(page.getByTestId("m3-status")).toContainText("视口已变化");
  await page.getByRole("button",{name:"重新取景",exact:true}).click();await ready(page);await visible(page);await save(page,info.project.name+"-1k-resize");
});

test("rapid input, pending Back, invalid-input recovery, drag and reduced motion",async({page},info)=>{
  await page.goto("/expand-lab");await ready(page);await pick(page,"supernode","A");const a=(await read(page)).state!.committed!;
  await page.getByRole("button",{name:"展开 B",exact:true}).click();await page.waitForFunction(()=>Boolean(window.__M3_WEB__?.read().state?.pending));await page.getByRole("button",{name:"返回",exact:true}).click();await ready(page);expect((await read(page)).state!.committed!.context.intent.expandedCommunityIds).toEqual([]);
  await page.getByRole("button",{name:"展开 A",exact:true}).click();await page.getByRole("button",{name:"展开 B",exact:true}).click();await ready(page);expect((await read(page)).state!.committed!.context.intent.expandedCommunityIds).toEqual(["A","B"]);
  const before=(await read(page)).state!.committed!;await page.getByRole("button",{name:"验证输入错误",exact:true}).click();await expect(page.getByTestId("m3-status")).toContainText("输入无效");expect((await read(page)).state!.committed).toEqual(before);
  await page.getByRole("button",{name:"重新取景",exact:true}).click();await ready(page);expect((await read(page)).state!.error).toBeNull();
  const start=await read(page),p=start.screen!.points.find(p=>p.ref.kind==="node"&&p.ref.id==="a")!;await page.mouse.move(p.x,p.y);await page.mouse.down();await page.mouse.move(p.x+30,p.y+20,{steps:5});await page.mouse.up();expect((await read(page)).state!.generation).toBe(start.state!.generation);
  await page.emulateMedia({reducedMotion:"reduce"});await page.getByRole("button",{name:"返回",exact:true}).click();await ready(page);expect((await read(page)).resources.animations).toBe(0);await visible(page);await save(page,info.project.name+"-reduced");expect(a.context.intent.expandedCommunityIds).toEqual(["A"]);
});

test("ten mount/dispose cycles release scene and session resources",async({page},info)=>{
 test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
  test.setTimeout(90000);await page.goto("/expand-lab");await ready(page);const cycles=[];
  for(let i=0;i<10;i++){await page.getByRole("button",{name:"卸载场景",exact:true}).click();await expect.poll(async()=>Object.values((await read(page)).resources).reduce((a,b)=>a+b,0)).toBe(0);cycles.push((await read(page)).resources);await page.getByRole("button",{name:"挂载场景",exact:true}).click();await ready(page);}
  await mkdir(root(),{recursive:true});await writeFile(path.join(root(),info.project.name+"-release.json"),JSON.stringify({sourceHead,cycles},null,2));
});

test("fixed-window 1k projected load performance",async({page},info)=>{
 test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
  test.setTimeout(60000);await page.goto("/expand-lab");await ready(page);await page.getByLabel("验证样本").selectOption("1k");await ready(page);await page.getByRole("button",{name:"展开 英语",exact:true}).click();await ready(page);await page.getByRole("button",{name:"开始采样",exact:true}).click();await page.waitForTimeout(10000);await page.getByRole("button",{name:"结束采样",exact:true}).click();await save(page,info.project.name+"-performance");const p=(await read(page)).performance as {fps:number;frameTimeP95:number;drawCallsMax:number};expect(p.fps).toBeGreaterThanOrEqual(info.project.name.startsWith("mobile")?30:45);expect(p.frameTimeP95).toBeLessThan(50);expect(p.drawCallsMax).toBeLessThanOrEqual(5);
});

test("viewport mutation during camera movement invalidates the candidate and stops real callbacks",async({page},info)=>{
  await page.goto("/expand-lab");await ready(page);const base=(await read(page)).state!.committed!;
  await page.getByRole("button",{name:"展开 A",exact:true}).click();await page.waitForFunction(()=>window.__M3_WEB__?.read().resources.animations===1);
  const size=page.viewportSize()!;await page.setViewportSize({width:size.width,height:size.height-40});
  await expect.poll(async()=>(await read(page)).resources.animations).toBe(0);expect((await read(page)).state!.committed!.context).toEqual(base.context);
  await page.waitForTimeout(450);expect((await read(page)).state!.committed!.context).toEqual(base.context);
  await page.getByRole("button",{name:"重新取景",exact:true}).click();await ready(page);await visible(page);await save(page,info.project.name+"-viewport-cancel");
});

test("history trimming retains the current camera viewport origin",async({page})=>{
  await page.goto("/expand-lab");await ready(page);const original=(await read(page)).state!.committed!.context;
  const size=page.viewportSize()!;await page.setViewportSize({width:size.width,height:size.height-60});
  await page.getByRole("button",{name:"清理历史",exact:true}).click();
  await page.getByRole("button",{name:"重新取景",exact:true}).click();await ready(page);
  await page.getByRole("button",{name:"返回",exact:true}).click();await ready(page);
  expect((await read(page)).state!.committed!.context).toEqual(original);
  await expect(page.getByTestId("m3-status")).toContainText("视口已变化");
});

test("R01 bidirectional width budgets preserve history and refuse incompatible Back",async({page},info)=>{
  test.setTimeout(90000);
  for(const initialWidth of [390,1280]){
    const otherWidth=initialWidth===390?1280:390,device=initialWidth===390?"mobile":"desktop",other=device==="mobile"?"desktop":"mobile";
    await page.setViewportSize({width:initialWidth,height:844});await page.goto("/expand-lab");await ready(page);
    await page.getByLabel("验证样本").selectOption("1k");await ready(page);
    await page.getByRole("button",{name:"展开 英语",exact:true}).click();await ready(page);await visible(page);
    const original=(await read(page)).state!.committed!.context;
    expect(original.intent.budget.device).toBe(device);
    expect((await read(page)).screen!.nodes).toBeLessThanOrEqual(initialWidth===390?120:180);
    await page.setViewportSize({width:otherWidth,height:844});
    await expect(page.getByTestId("m3-status")).toContainText("旧画面暂停");
    await expect.poll(async()=>(await read(page)).screen).toBeNull();
    expect((await read(page)).state!.committed!.context).toEqual(original);
    await page.getByRole("button",{name:"重新取景",exact:true}).click();await ready(page);await visible(page);
    const reframed=await read(page);expect(reframed.state!.committed!.context.intent.budget.device).toBe(other);
    expect(reframed.screen!.nodes).toBeLessThanOrEqual(otherWidth===390?120:180);
    await page.getByRole("button",{name:"返回",exact:true}).click();
    await expect(page.getByTestId("m3-status")).toContainText("返回未执行");await page.waitForTimeout(450);
    const denied=await read(page);expect(denied.state!.committed!.context).toEqual(reframed.state!.committed!.context);expect(denied.state!.backDepth).toBe(reframed.state!.backDepth);expect(denied.screen!.camera).toEqual(denied.state!.committed!.context.camera);
    await save(page,`${info.project.name}-r01-${device}-to-${other}`);
    await page.setViewportSize({width:initialWidth,height:844});await page.getByRole("button",{name:"返回",exact:true}).click();await ready(page);
    expect((await read(page)).state!.committed!.context).toEqual(original);await expect.poll(async()=>(await read(page)).screen!.camera).toEqual(original.camera);
    // A regular expansion, not only explicit reframe, adopts the new category.
    await page.setViewportSize({width:otherWidth,height:844});await page.getByRole("button",{name:"展开 航海职业",exact:true}).click();await ready(page);await visible(page);
    expect((await read(page)).state!.committed!.context.intent.budget.device).toBe(other);
    await page.getByRole("button",{name:"查看依据",exact:true}).click();await page.getByRole("button",{name:"重新取景",exact:true}).click();await ready(page);await visible(page);
    await page.getByRole("button",{name:"关闭依据",exact:true}).click();await page.getByRole("button",{name:"重新取景",exact:true}).click();await ready(page);await visible(page);
    await page.getByRole("button",{name:"清理历史",exact:true}).click();await ready(page);expect((await read(page)).state!.backDepth).toBe(0);
    await page.getByRole("button",{name:"返回",exact:true}).click();await ready(page);await visible(page);
  }
});

test("R01 failed replacement, cancellation and newer camera ownership stay coherent",async({page},info)=>{
  await page.goto("/expand-lab");await ready(page);const original=(await read(page)).state!.committed!.context;
  const moving=()=>page.waitForFunction(()=>{const r=window.__M3_WEB__?.read();return r?.resources.animations===1&&r.state?.pending?.previewCamera&&JSON.stringify(r.state.pending.previewCamera)!==JSON.stringify(r.state.committed?.context.camera);});
  await page.getByRole("button",{name:"展开 A",exact:true}).click();await moving();
  await page.getByRole("button",{name:"验证输入错误",exact:true}).click();await ready(page);await expect(page.getByTestId("m3-status")).toContainText("输入无效");await page.waitForTimeout(450);
  expect((await read(page)).state!.committed!.context).toEqual(original);expect((await read(page)).screen!.camera).toEqual(original.camera);
  await page.getByRole("button",{name:"展开 A",exact:true}).click();await moving();
  await page.getByRole("button",{name:"展开 B",exact:true}).click();await ready(page);
  const replaced=(await read(page)).state!.committed!.context;expect(replaced.intent.expandedCommunityIds).toEqual(["A","B"]);
  await page.waitForTimeout(450);expect((await read(page)).screen!.camera).toEqual(replaced.camera);expect((await read(page)).resources.animations).toBe(0);
  await page.getByRole("button",{name:"收起 A",exact:true}).click();await moving();await page.getByRole("button",{name:"查看依据",exact:true}).click();await ready(page);await page.waitForTimeout(450);
  expect((await read(page)).state!.committed!.context).toEqual(replaced);expect((await read(page)).screen!.camera).toEqual(replaced.camera);
  await save(page,info.project.name+"-r01-camera-rollback");
  await page.getByRole("button",{name:"重新取景",exact:true}).click();await ready(page);await visible(page);
});
