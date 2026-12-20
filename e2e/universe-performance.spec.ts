import {test,expect,type Page} from '@playwright/test';
const read=(p:Page)=>p.evaluate(()=>window.__ATLAS__?.read());
async function blank(p:Page){return p.getByTestId('atlas-world').evaluate(el=>{const r=el.getBoundingClientRect();for(const fx of [.85,.75,.65,.5,.35])for(const fy of [.72,.6,.8,.5]){const x=r.x+r.width*fx,y=r.y+r.height*fy;if(document.elementFromPoint(x,y)?.tagName==='CANVAS')return {x,y};}throw Error('No unobstructed canvas for active sampling');});}
async function ready(p:Page){await expect.poll(async()=>{const s=(await read(p))?.state;return Boolean(s?.committed&&!s.pending&&!s.error);},{timeout:30000}).toBe(true);}
test('reproducible active render and idle samples at 1k 5k 10k',async({page},info)=>{
 const all=[];await page.goto('/atlas');await ready(page);
 for(const [mode,total,budget] of [['1k',1000,'1000'],['5k',5000,'3000'],['10k',10000,'10000']] as const){
  const start=Date.now();await page.getByLabel('选择知识空间').selectOption(mode);await ready(page);await expect.poll(async()=>(await read(page))?.overview?.total).toBe(total);const prepareMs=Date.now()-start;await page.getByLabel('总览显示预算').selectOption(budget);await expect.poll(async()=>(await read(page))?.stats.nodes).toBe(Number(budget));await page.waitForTimeout(300);
  const before=await read(page);
  const collecting=page.evaluate(()=>new Promise<{dt:number;rendered:number;labelMs:number}[]>(resolve=>{const result:{dt:number;rendered:number;labelMs:number}[]=[];let last=performance.now();const start=last;function tick(t:number){const s=window.__ATLAS__!.read();result.push({dt:t-last,rendered:s.stats.frames,labelMs:s.stats.labelMs});last=t;if(t-start<6000)requestAnimationFrame(tick);else resolve(result);}requestAnimationFrame(tick);}));
  for(let i=0;i<8;i++){const {x,y}=await blank(page);await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+(i%2?150:-150),y+(i%2?35:-35),{steps:35});await page.mouse.up();await page.waitForTimeout(450);}
  const frames=await collecting,after=await read(page);expect(after!.camera.position).not.toEqual(before!.camera.position);expect(after!.stats.frames-before!.stats.frames).toBeGreaterThan(150);await page.getByLabel('动态光效',{exact:true}).uncheck();await page.waitForTimeout(300);const quiet=(await read(page))!.stats.frames;await page.waitForTimeout(1500);const idleFrames=(await read(page))!.stats.frames-quiet;expect(idleFrames).toBeLessThan(3);
  const env=await page.locator('canvas').evaluate(el=>{const gl=(el as HTMLCanvasElement).getContext('webgl2')!,ext=gl.getExtension('WEBGL_debug_renderer_info');return {userAgent:navigator.userAgent,dpr:devicePixelRatio,viewport:{width:innerWidth,height:innerHeight},gpu:ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):'not exposed',gpuTimerAvailable:Boolean(gl.getExtension('EXT_disjoint_timer_query_webgl2')),visibility:document.visibilityState};});
  await page.screenshot({path:info.outputPath(`${mode}-active.png`)});all.push({mode,total,budget:Number(budget),prepareMs,before,after,idleFrames,env,frames});
 }
 await info.attach('performance-raw',{body:JSON.stringify(all),contentType:'application/json'});
});

// Heavy sampling is never part of ordinary verification.
test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
