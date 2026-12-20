import {test,expect,type Page} from '@playwright/test';
const read=(p:Page)=>p.evaluate(()=>window.__ATLAS__!.read());
async function ready(p:Page){await expect.poll(async()=>{return p.evaluate(()=>{const s=window.__ATLAS__?.read().state;return Boolean(s?.committed&&!s.pending&&!s.error);});},{timeout:30000}).toBe(true);}
async function stopped(p:Page){await p.waitForTimeout(250);const n=(await read(p)).stats.frames;await p.waitForTimeout(900);expect((await read(p)).stats.frames-n).toBeLessThan(3);}
test('visible living light, pause, power saving, reduced motion and canonical stability',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('/atlas');await ready(page);await expect(page.getByLabel('动态光效',{exact:true})).toBeChecked();await page.waitForTimeout(700);
 await page.screenshot({path:info.outputPath('01-living-universe.png')});
 await page.getByLabel('搜索节点').fill('英语');await page.getByLabel('搜索节点').press('Enter');await expect.poll(async()=>(await read(page)).state?.committed?.context.intent.selectedNodeId).toBe('node-english');await ready(page);
 await page.getByRole('button',{name:'关闭详情'}).click();await page.getByRole('button',{name:'拉近',exact:true}).click();
 const before=await read(page),canvas=page.locator('canvas');expect(before.state?.committed?.context.intent.selectedNodeId).toBe('node-english');
 const a=await canvas.screenshot({path:info.outputPath('02-light-phase-a.png')});await page.waitForTimeout(1800);const b=await canvas.screenshot({path:info.outputPath('03-light-phase-b.png')});
 expect(a.equals(b),'actual canvas pixels must animate').toBe(false);
 const after=await read(page);expect(after.stats.frames-before.stats.frames).toBeGreaterThan(25);expect(after.stats.frames-before.stats.frames).toBeLessThan(180);expect(after.camera).toEqual(before.camera);expect(after.state?.committed?.context.committedLayout).toEqual(before.state?.committed?.context.committedLayout);expect(after.stats.edges).toBeGreaterThan(0);
 await page.screenshot({path:info.outputPath('04-curved-energy.png')});await page.waitForTimeout(5500);
 await ensureSettings(page);await page.getByLabel('动态光效',{exact:true}).uncheck();await stopped(page);
 const stillA=await canvas.screenshot();await page.waitForTimeout(500);expect((await canvas.screenshot()).equals(stillA),'paused canvas stays identical').toBe(true);
 await ensureSettings(page);await page.getByLabel('动态光效',{exact:true}).check();await ensureSettings(page);await page.getByLabel('省电').check();await expect(page.getByLabel('动态光效',{exact:true})).not.toBeChecked();await stopped(page);
 await ensureSettings(page);await page.getByLabel('省电').uncheck();await expect(page.getByLabel('动态光效',{exact:true})).toBeChecked();
 await expect.poll(async()=>(await read(page)).stats.edges,'real relations remain after rebuilding the power mode').toBeGreaterThan(0);
 await page.emulateMedia({reducedMotion:'reduce'});await expect(page.getByLabel('动态光效',{exact:true})).not.toBeChecked();await stopped(page);
 await page.emulateMedia({reducedMotion:'no-preference'});await expect(page.getByLabel('动态光效',{exact:true})).toBeChecked();
 await page.getByTestId('atlas-world').focus();await page.keyboard.down('w');await page.waitForTimeout(1000);await page.keyboard.up('w');await page.keyboard.down('e');await page.waitForTimeout(500);await page.keyboard.up('e');
 await page.getByRole('button',{name:'总览',exact:true}).click();await ready(page);await page.getByLabel('搜索节点').fill('航海英语');await page.getByLabel('搜索节点').press('Enter');await ready(page);await expect.poll(async()=>(await read(page)).state?.committed?.context.intent.selectedNodeId).toBe('node-sea-english');await page.getByRole('button',{name:'展开原始依据',exact:true}).click();await page.screenshot({path:info.outputPath('05-evidence.png')});
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'重新取景',exact:true}).click();await page.screenshot({path:info.outputPath('06-mobile.png')});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 expect(errors).toEqual([]);await info.attach('motion-state',{body:JSON.stringify({before,after}),contentType:'application/json'});
});
test('ambient bloom at 1k 5k 10k records render cadence, RAF and pause recovery',async({page},info)=>{
 test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
 await page.goto('/atlas');await ready(page);const samples=[];
 for(const mode of ['1k','5k','10k']){
  await page.getByLabel('选择知识空间').selectOption(mode);await ready(page);await page.getByText('更多选项',{exact:true}).click();await page.getByLabel('总览显示预算').selectOption(mode==='10k'?'10000':'3000');await page.waitForTimeout(400);
  const before=await read(page);
  const sample=await page.evaluate(()=>new Promise<{raf:number[];renders:number[];elapsed:number}>(resolve=>{const begin=performance.now(),raf:number[]=[],renders:number[]=[];let previous=begin,lastFrame=window.__ATLAS__!.read().stats.frames,lastRender=begin;function tick(t:number){raf.push(t-previous);previous=t;const n=window.__ATLAS__!.read().stats.frames;if(n!==lastFrame){renders.push(t-lastRender);lastFrame=n;lastRender=t;}if(t-begin<4000)requestAnimationFrame(tick);else resolve({raf,renders,elapsed:t-begin});}requestAnimationFrame(tick);}));
  const after=await read(page);expect(after.stats.nodes).toBe(mode==='10k'?10000:mode==='5k'?3000:1000);expect(after.stats.frames-before.stats.frames).toBeGreaterThan(40);expect(after.stats.frames-before.stats.frames).toBeLessThan(300);
  await page.screenshot({path:info.outputPath(`${mode}-ambient.png`)});await ensureSettings(page);await page.getByLabel('动态光效',{exact:true}).uncheck();await stopped(page);await ensureSettings(page);await page.getByLabel('动态光效',{exact:true}).check();samples.push({mode,before,after,sample});
 }
 await info.attach('ambient-performance-NOT-GPU',{body:JSON.stringify(samples),contentType:'application/json'});
});

test('navigation commits even when browser paint callbacks are suspended',async({page})=>{
 await page.goto('/atlas');await ready(page);
 await page.evaluate(()=>{
  const request=window.requestAnimationFrame,cancel=window.cancelAnimationFrame,pending=new Map<number,FrameRequestCallback>();let serial=0;
  const restore=()=>{window.requestAnimationFrame=request;window.cancelAnimationFrame=cancel;for(const cb of pending.values())request(cb);pending.clear();};
  Object.defineProperty(window,'__restoreTestPaint',{value:restore,configurable:true});
  window.requestAnimationFrame=cb=>{const id=--serial;pending.set(id,cb);return id;};window.cancelAnimationFrame=id=>{if(id<0)pending.delete(id);else cancel(id);};
 });
 try{
  await page.getByLabel('搜索节点').fill('英语');await page.getByLabel('搜索节点').press('Enter');
  await expect.poll(()=>page.evaluate(()=>window.__ATLAS__?.read().state?.committed?.context.intent.selectedNodeId)).toBe('node-english');
  const state=await read(page);expect(state.state?.pending).toBeNull();expect(state.camera).toEqual(state.state?.committed?.context.camera);
 }finally{await page.evaluate(()=>{const resume=(window as unknown as {__restoreTestPaint:()=>void}).__restoreTestPaint;resume();delete (window as unknown as {__restoreTestPaint?:()=>void}).__restoreTestPaint;});}
 await page.getByRole('button',{name:'总览',exact:true}).click();await expect.poll(()=>page.evaluate(()=>window.__ATLAS__?.read().state?.committed?.context.intent.selectedNodeId)).toBe(null);
});

async function ensureSettings(page:Page){const settings=page.locator('details').filter({has:page.getByText('画面设置',{exact:true})});if(await settings.count()&&!(await settings.getAttribute('open')!==null))await page.getByText('画面设置',{exact:true}).click();}
