import {test,expect,type Page} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
const read=(p:Page)=>p.evaluate(()=>window.__ATLAS__?.read());
async function ready(p:Page){await expect.poll(async()=>{const s=(await read(p))?.state;return Boolean(s?.committed&&!s.pending&&!s.error);},{timeout:30000}).toBe(true);}
test('30 minute 5k endurance, 100 select Back and 20 view mounts',async({page},info)=>{
 test.setTimeout(33*60*1000);const begin=Date.now(),errors:string[]=[],samples:unknown[]=[];page.on('pageerror',e=>errors.push(e.message));
 const client=await page.context().newCDPSession(page);await client.send('Performance.enable');
 await page.goto('/atlas');await ready(page);await page.getByLabel('选择知识空间').selectOption('5k');await ready(page);
 async function sample(label:string){const state=await read(page);const metrics=await client.send('Performance.getMetrics');const item={label,elapsedMs:Date.now()-begin,state,metrics};samples.push(item);await writeFile(info.outputPath('endurance-samples.json'),JSON.stringify({startedAt:new Date(begin).toISOString(),durationMs:Date.now()-begin,samples,errors},null,2));console.log(`${label}: ${Math.round((Date.now()-begin)/1000)}s, nodes=${state?.overview?.visible}, geometries=${state?.stats.geometries}, jobs=${state?.state?.resources.jobs}`);}
 await sample('warmup');
 for(let i=0;i<100;i++){
  await page.getByLabel('搜索节点').fill(`模拟节点 ${100+i}`);await page.getByLabel('搜索节点').press('Enter');await expect.poll(async()=>(async()=>{const s=(await read(page))?.state;return !s?.pending&&s?.committed?.projection.graph.nodes.some(n=>n.id===s.committed?.context.intent.selectedNodeId&&n.title===`Synthetic ${100+i}`);})()).toBe(true);await ready(page);
  await page.getByRole('button',{name:'返回上一上下文'}).click();await ready(page);await expect.poll(async()=>(await read(page))?.state?.committed?.context.intent.selectedNodeId).toBe(null);
  if(i%10===9){await client.send('HeapProfiler.collectGarbage');await sample(`select-back-${i+1}`);}
 }
 for(let i=0;i<20;i++){await page.getByLabel('选择知识空间').selectOption('demo');await ready(page);await page.getByLabel('选择知识空间').selectOption('5k');await ready(page);if(i%5===4){await client.send('HeapProfiler.collectGarbage');await sample(`mount-${i+1}`);}}
 let round=0;
 while(Date.now()-begin<30*60*1000){
  await page.getByRole('button',{name:'重新取景',exact:true}).click();
  const rect=(await page.getByTestId('atlas-world').boundingBox())!,x=rect.x+rect.width*.72,y=rect.y+rect.height*.6;
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+(round%2?70:-70),y+(round%2?15:-15),{steps:30});await page.mouse.up();
  if(round%3===0){await page.getByLabel('搜索节点').fill(`模拟节点 ${300+round}`);await page.getByLabel('搜索节点').press('Enter');await ready(page);await page.getByRole('button',{name:'返回上一上下文'}).click();await ready(page);}
  await page.waitForTimeout(Math.min(15000,Math.max(1,30*60*1000-(Date.now()-begin))));
  await client.send('HeapProfiler.collectGarbage');await sample(`steady-${++round}`);expect((await read(page))?.stats.labels).toBeGreaterThan(0);
 }
 await page.screenshot({path:info.outputPath('after-30-minutes.png')});await sample('final');expect(errors).toEqual([]);const final=await read(page);expect(final?.state?.resources.jobs).toBe(0);expect(final?.stats.geometries).toBeLessThan(40);expect(final?.state?.resources.receipts).toBeLessThanOrEqual(66);await client.detach();
});

// Heavy sampling is never part of ordinary verification.
test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
