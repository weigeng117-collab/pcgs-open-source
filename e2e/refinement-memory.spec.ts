import {test,expect} from '@playwright/test';
import {writeFile} from 'node:fs/promises';
test('isolated untraced mount retention measurement',async({page},info)=>{
 test.setTimeout(180000);const client=await page.context().newCDPSession(page);await client.send('Performance.enable');await page.goto('/atlas');
 const ready=async()=>expect.poll(()=>page.evaluate(()=>Boolean(window.__ATLAS__?.read().state?.committed&&!window.__ATLAS__.read().state?.pending)),{timeout:30000}).toBe(true);
 await ready();const samples=[];
 for(let i=0;i<=20;i++){
  if(i){await page.getByLabel('选择知识空间').selectOption('demo');await ready();}
  await page.getByLabel('选择知识空间').selectOption('5k');await ready();await page.waitForTimeout(750);await client.send('HeapProfiler.collectGarbage');
  const metrics=await client.send('Performance.getMetrics');const state=await page.evaluate(()=>({stats:window.__ATLAS__!.read().stats,dom:document.querySelectorAll('*').length}));samples.push({round:i,metrics,state});
  await writeFile(info.outputPath('untraced-memory.json'),JSON.stringify(samples));
 }
 const counts=samples.slice(5).map(s=>s.metrics.metrics.find(m=>m.name==='Nodes')!.value);if(Math.max(...counts)-Math.min(...counts)>=200){let heap='';client.on('HeapProfiler.addHeapSnapshotChunk',({chunk})=>{heap+=chunk;});await client.send('HeapProfiler.takeHeapSnapshot');await writeFile(info.outputPath('retained-dom.heapsnapshot'),heap);}expect(Math.max(...counts)-Math.min(...counts)).toBeLessThan(200);
 await client.detach();
});

// Heavy sampling is never part of ordinary verification.
test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
