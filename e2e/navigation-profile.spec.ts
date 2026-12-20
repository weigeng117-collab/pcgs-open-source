import {test,expect,type Page} from '@playwright/test';
async function ready(page:Page){await expect.poll(async()=>{const s=await page.evaluate(()=>window.__ATLAS__?.read().state);return Boolean(s?.committed&&!s.pending&&!s.error);},{timeout:30000}).toBe(true);}
test('5k navigation feedback and transition frame intervals',async({page},info)=>{
 await page.goto('/atlas');await ready(page);await page.getByLabel('选择知识空间').selectOption('5k');await ready(page);const records=[];
 for(const index of [901,902,903]){
  await page.getByLabel('搜索节点').fill(`模拟节点 ${index}`);
  const feedback=page.evaluate(()=>new Promise<number>(resolve=>{let start=0;const onKey=(event:KeyboardEvent)=>{if(event.key!=='Enter')return;start=performance.now();const observer=new MutationObserver(()=>{const status=Array.from(document.querySelectorAll('[role="status"]')).some(el=>el.textContent?.includes('正在过渡')||el.textContent?.includes('正在靠近所选节点'));if(status){observer.disconnect();resolve(performance.now()-start);}});observer.observe(document.body,{subtree:true,childList:true,characterData:true});setTimeout(()=>{observer.disconnect();resolve(-1);},5000);};document.querySelector('[aria-label="搜索节点"]')!.addEventListener('keydown',onKey as EventListener,{once:true,capture:true});}));
  const sampling=page.evaluate(()=>new Promise<number[]>(resolve=>{const intervals:number[]=[];let previous=performance.now();const start=previous;function tick(t:number){intervals.push(t-previous);previous=t;if(t-start<1700)requestAnimationFrame(tick);else resolve(intervals);}requestAnimationFrame(tick);}));
  const start=Date.now();await page.getByLabel('搜索节点').press('Enter');await ready(page);await expect.poll(async()=>await page.evaluate(()=>window.__ATLAS__?.read().state?.committed?.context.intent.selectedNodeId)).toBe(`node-synthetic-${String(index).padStart(5,'0')}`);const doneMs=Date.now()-start;
  records.push({index,feedbackMs:await feedback,doneMs,rafIntervals:await sampling,state:await page.evaluate(()=>window.__ATLAS__?.read())});
 }
 await info.attach('navigation-samples',{body:JSON.stringify({records,userAgent:await page.evaluate(()=>navigator.userAgent),viewport:page.viewportSize()}),contentType:'application/json'});
});

// Heavy sampling is never part of ordinary verification.
test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
