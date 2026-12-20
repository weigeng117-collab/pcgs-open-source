import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
test('sustained real input, label layout cost, selection and responsive reading',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
 const ready=()=>expect.poll(()=>page.evaluate(()=>Boolean(window.__ATLAS__?.read().state?.committed&&!window.__ATLAS__?.read().state?.pending))).toBe(true);
 await page.goto('/atlas');await ready();await page.getByRole('button',{name:'进入空间',exact:true}).click();await ready();await page.waitForTimeout(700);
 await page.screenshot({path:info.outputPath('space.png')});
 const cdp=await page.context().newCDPSession(page);await cdp.send('Performance.enable');const before=await cdp.send('Performance.getMetrics');
 const generation=await page.evaluate(()=>window.__ATLAS__!.read().state!.generation);
 const sample=page.evaluate(()=>new Promise<{intervals:number[];labels:number[];longTasks:number[]}>(resolve=>{const intervals:number[]=[],labels:number[]=[],longTasks:number[]=[];const observer=new PerformanceObserver(entries=>entries.getEntries().forEach(e=>longTasks.push(e.duration)));observer.observe({entryTypes:['longtask']});let previous=performance.now();const start=previous;function frame(now:number){intervals.push(now-previous);labels.push(window.__ATLAS__!.read().stats.labelMs);previous=now;if(now-start<12000)requestAnimationFrame(frame);else{observer.disconnect();resolve({intervals,labels,longTasks});}}requestAnimationFrame(frame);}));
 await page.mouse.move(850,560);await page.mouse.down();for(let i=0;i<200;i++){await page.mouse.move(850+Math.sin(i/20)*90,560+Math.sin(i/35)*35);await page.waitForTimeout(45);}await page.mouse.up();
 expect(await page.evaluate(()=>window.__ATLAS__!.read().state!.generation)).toBe(generation);
 const values=await sample,after=await cdp.send('Performance.getMetrics');
 const camera=await page.evaluate(()=>window.__ATLAS__!.read().camera);await page.mouse.wheel(0,-60);await page.waitForTimeout(150);expect(await page.evaluate(()=>window.__ATLAS__!.read().camera)).not.toEqual(camera);
 await page.getByLabel('搜索节点').fill('航海英语');await page.getByLabel('搜索节点').press('Enter');await ready();await page.getByRole('button',{name:'靠近此节点'}).click();await ready();await page.screenshot({path:info.outputPath('reading.png')});
 await page.getByRole('button',{name:'返回上一上下文'}).click();await ready();await page.setViewportSize({width:390,height:844});await page.screenshot({path:info.outputPath('mobile.png')});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await writeFile(info.outputPath('metrics.json'),JSON.stringify({values,before,after,errors},null,2));expect(errors).toEqual([]);await cdp.detach();
});

// Heavy sampling is never part of ordinary verification.
test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
