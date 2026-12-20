import {test,expect,type Page} from '@playwright/test';
import {createRequire} from 'node:module';
// Reuse Next's already installed image runtime; no new dependency.
const sharp=createRequire(require.resolve('next/package.json'))('sharp');
const read=(page:Page)=>page.evaluate(()=>window.__ATLAS__!.read());
async function ready(page:Page){await expect.poll(()=>page.evaluate(()=>Boolean(window.__ATLAS__?.read().state?.committed&&!window.__ATLAS__?.read().state?.pending))).toBe(true);}
async function settings(page:Page){const disclosure=page.locator('details').filter({has:page.getByText('画面设置',{exact:true})});if(await disclosure.getAttribute('open')===null)await page.getByText('画面设置',{exact:true}).click();}

test('idle universe breathes subtly without moving camera graph or rebuilding resources',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('/atlas');await ready(page);await page.waitForTimeout(800);
 const firstSample=await page.evaluate(()=>({snapshot:window.__ATLAS__!.read(),time:performance.now()})),before=firstSample.snapshot,a=await page.locator('canvas').screenshot();await page.waitForTimeout(2400);const b=await page.locator('canvas').screenshot(),lastSample=await page.evaluate(()=>({snapshot:window.__ATLAS__!.read(),time:performance.now()})),after=lastSample.snapshot,elapsedMs=lastSample.time-firstSample.time;
 const first=await sharp(a).removeAlpha().raw().toBuffer(),second=await sharp(b).removeAlpha().raw().toBuffer();
 expect(first.length).toBe(second.length);let absolute=0,totalA=0,totalB=0,changed=0;
 for(let i=0;i<first.length;i++){const d=Math.abs(first[i]-second[i]);absolute+=d;totalA+=first[i];totalB+=second[i];if(d)changed++;}
 const metrics={frames:after.stats.frames-before.stats.frames,elapsedMs,meanAbsolutePixelDelta:absolute/first.length,meanA:totalA/first.length,meanB:totalB/second.length,changedFraction:changed/first.length,allocationBefore:before.allocations,allocationAfter:after.allocations};
 await info.attach('idle-breath-measurements',{body:JSON.stringify(metrics),contentType:'application/json'});
 expect(metrics.frames,'enabled idle light must render at a bounded decorative cadence').toBeGreaterThan(10);
 // Screenshot/transport time varies. Bound the actual measured window to <30Hz,
 // with two endpoint-frame tolerance; keep pixel, identity and resource assertions.
 expect(metrics.frames).toBeLessThan(elapsedMs/1000*30+2);
 expect(metrics.meanAbsolutePixelDelta,'actual canvas pixels must breathe').toBeGreaterThan(0);expect(metrics.meanAbsolutePixelDelta,'breathing must remain restrained').toBeLessThan(4);
 expect(Math.abs(metrics.meanA-metrics.meanB)).toBeLessThan(Math.max(.35,metrics.meanA*.15));
 expect(after.camera).toEqual(before.camera);expect(after.state?.committed?.context.committedLayout).toEqual(before.state?.committed?.context.committedLayout);expect(after.state?.committed?.context.intent).toEqual(before.state?.committed?.context.intent);expect(after.allocations).toEqual(before.allocations);expect(after.resourceBuilds).toEqual(before.resourceBuilds);expect(errors).toEqual([]);
});

test('idle breathing freezes for pause reduced motion and evidence reading',async({page},info)=>{
 await page.goto('/atlas');await ready(page);const canvas=page.locator('canvas');
 async function frozen(stage:string){await page.waitForTimeout(300);const before=await read(page),image=await canvas.screenshot(),opacityBefore=await canvas.evaluate(el=>getComputedStyle(el).opacity);await page.waitForTimeout(900);const after=await read(page),other=await canvas.screenshot(),opacityAfter=await canvas.evaluate(el=>getComputedStyle(el).opacity);await info.attach(`freeze-${stage}`,{body:JSON.stringify({frames:after.stats.frames-before.stats.frames,opacityBefore,opacityAfter,pixelBuffersEqual:other.equals(image)}),contentType:'application/json'});expect(after.stats.frames-before.stats.frames).toBeLessThan(3);expect(other.equals(image)).toBe(true);}
 await settings(page);await page.getByLabel('动态光效',{exact:true}).uncheck();await frozen('pause');
 await page.getByLabel('动态光效',{exact:true}).check();await page.emulateMedia({reducedMotion:'reduce'});await expect(page.getByLabel('动态光效',{exact:true})).not.toBeChecked();await frozen('reduced');
 await page.emulateMedia({reducedMotion:'no-preference'});await page.getByText('画面设置',{exact:true}).click();
 await page.getByLabel('搜索节点').fill('英语');await page.getByLabel('搜索节点').press('Enter');await ready(page);await page.getByRole('button',{name:'查看关系依据：英语 → 航海英语',exact:true}).click();
 // The reading crossfade is a finite UI transition, separate from continuous light.
 await expect.poll(()=>canvas.evaluate(el=>getComputedStyle(el).opacity)).toBe('0.3');await frozen('evidence');
});

test('simulated hidden lifecycle pauses the scene clock and resumes without rebuilding',async({page},info)=>{
 await page.goto('/atlas');await ready(page);await page.waitForTimeout(400);
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));});
 await page.waitForTimeout(300);const hidden=await read(page);await page.waitForTimeout(900);const quiet=await read(page);expect(quiet.stats.frames-hidden.stats.frames).toBeLessThan(3);
 await page.evaluate(()=>{delete (document as unknown as {hidden?:boolean}).hidden;document.dispatchEvent(new Event('visibilitychange'));});
 await page.waitForTimeout(900);const resumed=await read(page);expect(resumed.stats.frames-quiet.stats.frames).toBeGreaterThan(5);expect(resumed.allocations).toEqual(hidden.allocations);expect(resumed.camera).toEqual(hidden.camera);
 await info.attach('visibility-lifecycle',{body:JSON.stringify({hiddenFrames:quiet.stats.frames-hidden.stats.frames,resumedFrames:resumed.stats.frames-quiet.stats.frames,physicalBackgrounding:'NOT VERIFIED; synthetic visibility lifecycle'}),contentType:'application/json'});
});
