import { expect, test, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const output=()=>test.info().outputPath('evidence');
const steps = ["01 我","02 英语","03 海员英语","04 海员职业","05 自动化"];
const ids = ["node-you","node-english","node-sea-english","node-sea-career","node-automation"];
type NativeCounts = {raf:{created:number;released:number;live:number};timers:{created:number;released:number;live:number};listeners:{created:number;removed:number;connected:number;detached:number}};
declare global {interface Window {__M1_NATIVE__?:()=>NativeCounts;}}
async function instrumentNative(page:Page) {
  await page.addInitScript(()=>{
    const frames=new Set<number>(),timers=new Set<number>();
    let rafCreated=0,rafReleased=0,timerCreated=0,timerReleased=0,listenerCreated=0,listenerRemoved=0;
    const raf=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window);
    window.requestAnimationFrame=(callback)=>{rafCreated++;let id=0;id=raf((time)=>{if(frames.delete(id))rafReleased++;callback(time);});frames.add(id);return id;};
    window.cancelAnimationFrame=(id)=>{if(frames.delete(id))rafReleased++;cancel(id);};
    const timeout=window.setTimeout.bind(window),clear=window.clearTimeout.bind(window);
    window.setTimeout=((handler:TimerHandler,ms?:number,...args:unknown[])=>{
      if(typeof handler!=="function")return timeout(handler,ms,...args);
      timerCreated++;let id=0;id=timeout(()=>{if(timers.delete(id))timerReleased++;handler(...args);},ms);timers.add(id);return id;
    }) as typeof window.setTimeout;
    window.clearTimeout=(id)=>{if(typeof id==="number" && timers.delete(id))timerReleased++;clear(id);};
    type Subscription={target:WeakRef<EventTarget>;callback:WeakRef<EventListenerOrEventListenerObject>;type:string;capture:boolean};
    const subscriptions:Subscription[]=[];
    const add=EventTarget.prototype.addEventListener,remove=EventTarget.prototype.removeEventListener;
    EventTarget.prototype.addEventListener=function(type,callback,options) {
      const capture=typeof options==="boolean"?options:Boolean(options?.capture);
      if(callback && !subscriptions.some(s=>s.target.deref()===this && s.callback.deref()===callback && s.type===type && s.capture===capture)) {
        listenerCreated++;subscriptions.push({target:new WeakRef(this),callback:new WeakRef(callback),type,capture});
      }
      return add.call(this,type,callback,options);
    };
    EventTarget.prototype.removeEventListener=function(type,callback,options) {
      const capture=typeof options==="boolean"?options:Boolean(options?.capture);
      const index=subscriptions.findIndex(s=>s.target.deref()===this && s.callback.deref()===callback && s.type===type && s.capture===capture);
      if(index>=0){subscriptions.splice(index,1);listenerRemoved++;}
      return remove.call(this,type,callback,options);
    };
    window.__M1_NATIVE__=()=>{
      let connected=0,detached=0;
      for(const s of subscriptions){const target=s.target.deref();if(!target || !s.callback.deref() || target instanceof Node && !target.isConnected)detached++;else connected++;}
      return {raf:{created:rafCreated,released:rafReleased,live:frames.size},timers:{created:timerCreated,released:timerReleased,live:timers.size},listeners:{created:listenerCreated,removed:listenerRemoved,connected,detached}};
    };
  });
}
async function save(name:string,data:unknown) {await mkdir(output(),{recursive:true});await writeFile(path.join(output(),name),JSON.stringify(data)+"\n");}
async function ready(page:Page) {
  await page.goto("/spikes/m1");
  await expect.poll(()=>page.evaluate(()=>Boolean(window.__M1_SPIKE__?.diagnostics().evidence))).toBe(true);
}
async function arrived(page:Page,id:string|null) {
  await expect.poll(()=>page.evaluate((id)=>{const e=window.__M1_SPIKE__?.diagnostics().evidence;return e?.focus===id && !e.moving;},id)).toBe(true);
}
async function focus(page:Page,index:number) {await page.getByRole("button",{name:steps[index],exact:true}).click();await arrived(page,ids[index]!);}

test.describe("M1-R03 全路径过渡视口复验（保留R01/R02边界）",()=>{
  test.beforeEach(async({page},info)=>{await page.setViewportSize(info.project.name.includes("mobile")?{width:412,height:839}:{width:1280,height:720});});
  test("完整路径、实际屏幕可读性、局部加入与可中断轨迹",async({page},info)=>{
    test.setTimeout(120000);
    const errors:string[]=[];
    page.on("pageerror",error=>errors.push(error.message));
    page.on("console",message=>{if(message.type()==="error")errors.push(message.text());});
    await ready(page);
    expect(await page.locator("canvas").evaluate((canvas)=>Boolean((canvas as HTMLCanvasElement).getContext("webgl2")))).toBe(true);
    const initial=await page.evaluate(()=>window.__M1_SPIKE__!.snapshot());
    expect(initial.storedNodes).toBe(1000);
    const stages:unknown[]=[];
    for(const mode of ["fixed","force"]) {
      if(mode==="force") {
        await focus(page,3);
        await page.evaluate(()=>window.__M1_SPIKE__!.recordTrajectory(true));
        await page.getByRole("button",{name:"加入局部节点",exact:true}).click();
        await expect(page.getByTestId("layout-mode")).toHaveText("局部力学布局");
        await arrived(page,"node-sea-career");
        const local=await page.evaluate(()=>window.__M1_SPIKE__!.snapshot());
        expect(local.inputUnchanged).toBe(true);
        expect(local.graphFocusNodeId).toBe(local.focusNodeId);
        expect(local.settled).toBe(true);
        expect(local.forceTicks).toBeGreaterThan(0);
        expect(local.landmarkMedian).toBeLessThan(.02);
        expect(local.landmarkP95).toBeLessThan(.05);
        expect(local.simulatedNodeIds).not.toContain("node-finance");
        await page.waitForTimeout(1100);
        expect(await page.evaluate(()=>window.__M1_SPIKE__!.snapshot().forceTicks)).toBe(local.forceTicks);
        const addition=await page.evaluate(()=>window.__M1_SPIKE__!.diagnostics());
        const after=addition.evidence;
        stages.push({mode:"after-addition",local,screen:after,...addition});
        await save(`${info.project.name}-path.json`,stages);
        await page.screenshot({path:path.join(output(),`${info.project.name}-after-addition.png`),fullPage:false});
        expect(after?.readable).toBe(true);
        expect(addition.screens.length).toBeGreaterThan(10);
        expect(addition.screens.every(screen=>screen.readable)).toBe(true);
      }
      for(let index=0;index<steps.length;index++) {
        await page.evaluate(()=>window.__M1_SPIKE__!.recordTrajectory(true));
        await page.evaluate(()=>window.__M1_SPIKE__!.beginMeasurement());
        if(info.project.name.includes("mobile") && index===2) {
          await page.getByRole("button",{name:steps[index],exact:true}).tap();
        } else await page.getByRole("button",{name:steps[index],exact:true}).click();
        await page.waitForTimeout(100);
        await page.screenshot({path:path.join(output(),`${info.project.name}-${mode}-${index}-early.png`),fullPage:false});
        await arrived(page,ids[index]!);
        const transitionPerformance=await page.evaluate(()=>window.__M1_SPIKE__!.endMeasurement());
        await page.waitForTimeout(1100);
        const data=await page.evaluate(()=>({scene:window.__M1_SPIKE__!.snapshot(),...window.__M1_SPIKE__!.diagnostics()}));
        stages.push({mode,index,transitionPerformance,...data});
        await save(`${info.project.name}-path.json`,stages);
        await page.screenshot({path:path.join(output(),`${info.project.name}-${mode}-${index}.png`),fullPage:false});
        expect(data.evidence?.readable,JSON.stringify(data.evidence)).toBe(true);
        expect(data.evidence?.viewportReadable).toBe(true);
        expect(data.evidence?.nodes.every(n=>n.sphereInViewport && n.labelInViewport && n.uiUnobscured)).toBe(true);
        expect(data.scene.graphFocusNodeId).toBe(ids[index]);
        expect(data.trace.length).toBeGreaterThan(30);
        {
          const screens=data.screens.filter(e=>e.focus===ids[index]);
          expect(screens.some(e=>e.moving)).toBe(true);
          expect(screens.every(e=>e.readable),JSON.stringify(screens.filter(e=>!e.readable))).toBe(true);
          const still=screens.filter(e=>!e.moving);
          expect(still.at(-1)!.time-still[0]!.time).toBeGreaterThan(950);
        }
      }
    }
    await focus(page,1);
    await page.evaluate(()=>window.__M1_SPIKE__!.recordTrajectory(true));
    for(const index of [2,4,3,4,2,3]) {await page.getByRole("button",{name:steps[index],exact:true}).click();await page.waitForTimeout(100);}
    await arrived(page,"node-sea-career"); await page.waitForTimeout(1100);
    const rapid=await page.evaluate(()=>window.__M1_SPIKE__!.diagnostics());
    await save(`${info.project.name}-rapid.json`,rapid);
    expect(rapid.evidence?.readable).toBe(true);
    expect(rapid.screens.every(e=>e.viewportReadable)).toBe(true);
    expect(new Set(rapid.trace.map(t=>t.camera.position.x.toFixed(3))).size).toBeGreaterThan(10);
    for(let i=1;i<rapid.trace.length;i++) {
      const a=rapid.trace[i-1]!,b=rapid.trace[i]!;
      const speed=Math.hypot(b.camera.position.x-a.camera.position.x,b.camera.position.y-a.camera.position.y,b.camera.position.z-a.camera.position.z)/Math.max(1,b.time-a.time);
      expect(speed).toBeLessThan(.1);
    }
    // Actual raycast selection and drag-vs-tap, using measured screen coordinates.
    const scene=page.getByTestId("m1-scene");
    const box=(await scene.boundingBox())!, screen=rapid.evidence!.nodes[0]!;
    if(info.project.name.includes("mobile"))await page.touchscreen.tap(box.x+screen.x,box.y+screen.y);
    else await page.mouse.click(box.x+screen.x,box.y+screen.y);
    await expect(page.getByTestId("selected-node")).toHaveText("英语");
    if(info.project.name.includes("mobile"))await page.touchscreen.tap(box.x+screen.x,box.y+screen.y);
    else await page.mouse.click(box.x+screen.x,box.y+screen.y);
    await expect(page.getByTestId("focused-node")).toHaveText("英语");
    await page.getByRole("button",{name:"回到总览"}).click();await arrived(page,null);
    const dragBox=(await scene.boundingBox())!;
    await page.mouse.move(dragBox.x+100,dragBox.y+100);await page.mouse.down();
    await page.mouse.move(dragBox.x+180,dragBox.y+120,{steps:5});await page.mouse.up();
    await expect(page.getByTestId("selected-node")).toHaveText("—");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });

  test("真实冻结输入、取消竞态、同页十次场景挂载释放",async({page},info)=>{
    test.setTimeout(120000);
    await instrumentNative(page);
    await ready(page);
    const boundary=await page.evaluate(()=>window.__M1_SPIKE__!.boundaryChecks());
    await save(`${info.project.name}-boundary.json`,boundary);
    expect(boundary.inputUnchanged && boundary.graphFrozen && boundary.previousFrozen).toBe(true);
    expect(boundary.cases.map(c=>c.outcomes)).toEqual([["cancelled"],["cancelled"],["cancelled","settled"]]);
    for(const item of boundary.cases) for(const kind of ["forceTask","forceObject","timer"]) expect(item.resources[kind]?.live ?? 0).toBe(0);
    const cycles:unknown[]=[];
    let warmOff:NativeCounts|undefined,warmOn:NativeCounts|undefined;
    for(let i=0;i<10;i++) {
      // Pending force + actual React/Canvas unmount, without page navigation/reload.
      const before=await page.evaluate(()=>window.__M1_SPIKE__!.snapshot());
      await page.evaluate(async()=>{const api=window.__M1_SPIKE__!;const pending=api.runLocalForce();api.setMounted(false);await pending;});
      await expect(page.locator("canvas")).toHaveCount(0);
      await expect.poll(()=>page.evaluate(()=>Object.entries(window.__M1_SPIKE__!.resources()).filter(([key])=>key!=="listener").every(([,value])=>value.live===0))).toBe(true);
      await page.waitForTimeout(600);
      const off=await page.evaluate(()=>({resources:window.__M1_SPIKE__!.resources(),gpu:window.__M1_SPIKE__!.diagnostics().gpu,scene:window.__M1_SPIKE__!.snapshot(),native:window.__M1_NATIVE__!()}));
      expect(off.scene.visibleNodes).toBe(before.visibleNodes);
      expect(off.gpu.geometries).toBe(0);
      expect(off.gpu.textures).toBeLessThanOrEqual(1);
      expect(off.gpu.subscribers).toBe(0);
      await page.evaluate(()=>window.__M1_SPIKE__!.setMounted(true));
      await expect.poll(()=>page.evaluate(()=>window.__M1_SPIKE__!.diagnostics().evidence?.readable)).toBe(true);
      const on=await page.evaluate(()=>({resources:window.__M1_SPIKE__!.resources(),gpu:window.__M1_SPIKE__!.diagnostics().gpu,native:window.__M1_NATIVE__!()}));
      cycles.push({i,off,on});await save(`${info.project.name}-lifecycle.json`,cycles);
      expect(on.gpu.geometries).toBe(3);expect(on.gpu.subscribers).toBe(1);
      expect(on.gpu.textures).toBeLessThanOrEqual(1);
      expect(on.resources.geometry?.live).toBe(3);expect(on.resources.material?.live).toBe(3);expect(on.resources.instances?.live).toBe(1);
      expect(on.resources.listener?.live).toBe(2);
      if(i===1){warmOff=off.native;warmOn=on.native;}
      if(i>1) {
        expect(off.native.raf.live).toBe(warmOff!.raf.live);
        expect(on.native.raf.live).toBe(warmOn!.raf.live);
        expect(off.native.timers.live).toBeLessThanOrEqual(warmOff!.timers.live+1);
        expect(on.native.timers.live).toBeLessThanOrEqual(warmOn!.timers.live+1);
        expect(off.native.listeners.connected).toBe(warmOff!.listeners.connected);
        expect(on.native.listeners.connected).toBe(warmOn!.listeners.connected);
      }
    }
  });

  test("减少动态效果立即应用实际相机",async({page},info)=>{
    test.setTimeout(90000);
    await page.emulateMedia({reducedMotion:"reduce"});await ready(page);
    const stages=[];
    for(const mode of ["fixed","force"]) {
      if(mode==="force") {
        await focus(page,3);
        await page.getByRole("button",{name:"加入局部节点",exact:true}).click();
        await expect(page.getByTestId("layout-mode")).toHaveText("局部力学布局");
        await arrived(page,"node-sea-career");
      }
      for(let index=0;index<steps.length;index++) {
        await page.evaluate(()=>window.__M1_SPIKE__!.recordTrajectory(true));
        await focus(page,index);await page.waitForTimeout(1100);
        const data=await page.evaluate(()=>window.__M1_SPIKE__!.diagnostics());
        const focused=data.trace.filter(t=>t.focus===ids[index]);
        expect(focused.length).toBeGreaterThan(0);
        expect(focused.every(t=>!t.moving)).toBe(true);
        expect(new Set(focused.map(t=>JSON.stringify(t.camera))).size).toBe(1);
        expect(focused[0]!.camera).toEqual(data.goal);
        expect(data.evidence?.readable).toBe(true);
        expect(data.screens.filter(s=>s.focus===ids[index]).every(s=>s.viewportReadable)).toBe(true);
        stages.push({mode,index,...data});
        await save(`${info.project.name}-reduced-motion.json`,stages);
        await page.screenshot({path:path.join(output(),`${info.project.name}-reduced-${mode}-${index}.png`),fullPage:false});
      }
    }
  });

  test("旧距离24取景负例能触发A5失败",async({page},info)=>{
    await ready(page);await focus(page,3);
    await page.evaluate(()=>window.__M1_SPIKE__!.reproduceLegacyCamera());await page.waitForTimeout(1100);
    const legacy=await page.evaluate(()=>window.__M1_SPIKE__!.diagnostics().evidence);
    await save(`${info.project.name}-legacy-distance24.json`,legacy);
    await page.screenshot({path:path.join(output(),`${info.project.name}-legacy-distance24.png`),fullPage:false});
    expect(legacy?.readable).toBe(false);
    expect(legacy?.nodes.find(n=>n.id==="node-english")?.inFrustum).toBe(false);
    await focus(page,2);await focus(page,3);
    expect(await page.evaluate(()=>window.__M1_SPIKE__!.diagnostics().evidence?.readable)).toBe(true);
  });

  test("聚焦职业并局部加入后的三轮固定时长性能",async({page},info)=>{
 test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
    test.skip(process.env.M1_PROFILE!=="1","显式启用性能复验");test.setTimeout(150000);
    await ready(page);await focus(page,3);
    await page.getByRole("button",{name:"加入局部节点"}).click();await expect(page.getByTestId("layout-mode")).toHaveText("局部力学布局");
    await arrived(page,"node-sea-career");
    const samples=[];
    for(let i=0;i<3;i++) {
      await page.waitForTimeout(5000);
      await page.evaluate(()=>window.__M1_SPIKE__!.beginMeasurement());await page.waitForTimeout(30000);
      const sample=await page.evaluate(()=>window.__M1_SPIKE__!.endMeasurement());samples.push(sample);
      expect(Object.values(sample).every(Number.isFinite)).toBe(true);
      expect(sample.durationMs).toBeGreaterThanOrEqual(29900);expect(sample.durationMs).toBeLessThan(33000);
      expect(sample.fps).toBeGreaterThanOrEqual(info.project.name.includes("mobile")?30:45);
      expect(sample.visibleNodes).toBe(info.project.name.includes("mobile")?120:180);
      expect(sample.drawCallsMax).toBeGreaterThan(0);expect(sample.drawCallsMax).toBeLessThanOrEqual(5);
      expect(sample.labels).toBe(3);expect(sample.simulatedNodes).toBe(13);
    }
    const data=await page.evaluate(()=>{
      const canvas=document.querySelector("canvas")!,gl=canvas.getContext("webgl2")!,extension=gl.getExtension("WEBGL_debug_renderer_info");
      return {scene:window.__M1_SPIKE__!.snapshot(),screen:window.__M1_SPIKE__!.diagnostics().evidence,environment:{userAgent:navigator.userAgent,viewport:{width:innerWidth,height:innerHeight},devicePixelRatio,actualCanvasDpr:canvas.width/canvas.getBoundingClientRect().width,renderer:extension?gl.getParameter(extension.UNMASKED_RENDERER_WEBGL):"unavailable"}};
    });
    await save(`${info.project.name}-profile.json`,{recordedAt:new Date().toISOString(),warmupMsPerRun:5000,sampleMsPerRun:30000,runs:3,phase:"stable-sea-career-after-addition",samples,...data});
    expect(data.scene.focusNodeId).toBe("node-sea-career");expect(data.scene.graphFocusNodeId).toBe(data.scene.focusNodeId);expect(data.screen?.readable).toBe(true);
  });
});
