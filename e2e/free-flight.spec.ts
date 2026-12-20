import {test,expect,type Page} from '@playwright/test';
const read=(p:Page)=>p.evaluate(()=>window.__ATLAS__!.read());
async function ready(p:Page){await expect.poll(async()=>{return p.evaluate(()=>{const s=window.__ATLAS__?.read().state;return Boolean(s?.committed&&!s.pending&&!s.error);});},{timeout:30000}).toBe(true);}
async function blank(p:Page){return p.getByTestId('atlas-world').evaluate(el=>{const r=el.getBoundingClientRect();for(const fx of [.8,.7,.45,.3])for(const fy of [.65,.75,.5]){const x=r.x+r.width*fx,y=r.y+r.height*fy;if(document.elementFromPoint(x,y)?.tagName==='CANVAS')return{x,y};}throw Error('No clear canvas');});}
const direction=(c:{position:{x:number;y:number;z:number};target:{x:number;y:number;z:number}})=>({x:c.target.x-c.position.x,y:c.target.y-c.position.y,z:c.target.z-c.position.z});
test('free flight crosses pivot, turns at fixed eye, rises, stops on blur and preserves reading',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});await page.goto('/atlas');await ready(page);const world=page.getByTestId('atlas-world');await world.focus();const start=(await read(page)).camera,d=direction(start);
 await page.screenshot({path:info.outputPath('01-enter-space.png')});
 await page.keyboard.down('Shift');await page.keyboard.down('w');
 await expect.poll(async()=>{const p=(await read(page)).camera.position;return (p.x-start.target.x)*d.x+(p.y-start.target.y)*d.y+(p.z-start.target.z)*d.z;},{timeout:15000}).toBeGreaterThan(0);
 await page.keyboard.up('w');await page.keyboard.up('Shift');const passed=(await read(page)).camera;
 expect(direction(passed).x).toBeCloseTo(d.x);expect(direction(passed).y).toBeCloseTo(d.y);expect(direction(passed).z).toBeCloseTo(d.z);
 await page.screenshot({path:info.outputPath('02-crossed-original-focus.png')});
 const pt=await blank(page);await page.mouse.move(pt.x,pt.y);await page.mouse.down();await page.mouse.move(pt.x-240,pt.y+65,{steps:35});await page.mouse.up();const turned=(await read(page)).camera;
 expect(turned.position).toEqual(passed.position);expect(turned.target).not.toEqual(passed.target);expect(turned.up).toEqual({x:0,y:1,z:0});
 // Scene-relative speed replaces the old fixed >1 world unit in 500ms.
 // Verify sustained vertical travel, fixed horizontal axes, and release stop.
 await world.focus();await page.keyboard.down('e');await page.waitForTimeout(500);const rising=(await read(page)).camera;expect(rising.position.y).toBeGreaterThan(turned.position.y);await page.waitForTimeout(250);await page.keyboard.up('e');const raised=(await read(page)).camera;expect(raised.position.y).toBeGreaterThan(rising.position.y);expect(raised.position.x).toBeCloseTo(turned.position.x);expect(raised.position.z).toBeCloseTo(turned.position.z);for(const axis of ['x','y','z'] as const)expect(direction(raised)[axis]).toBeCloseTo(direction(turned)[axis]);await page.waitForTimeout(200);expect((await read(page)).camera).toEqual(raised);
 await page.keyboard.down('w');await page.waitForTimeout(250);await page.getByLabel('搜索节点').focus();const stopped=(await read(page)).camera;await page.waitForTimeout(200);await page.keyboard.up('w');await page.getByLabel('搜索节点').fill('wasdqe');expect((await read(page)).camera).toEqual(stopped);
 await page.getByLabel('搜索节点').fill('英语');await page.getByLabel('搜索节点').press('Enter');await ready(page);await expect(page.getByTestId('atlas-inspector')).toContainText('英语');await page.screenshot({path:info.outputPath('03-near-sphere-and-evidence.png')});
 const beforeClose=(await read(page)).camera;await page.getByRole('button',{name:'关闭详情'}).click();await page.waitForTimeout(250);expect((await read(page)).camera).toEqual(beforeClose);
 await ensureSettings(page);await page.getByLabel('省电').check();await page.waitForTimeout(200);expect((await read(page)).stats.dpr).toBe(1);await page.screenshot({path:info.outputPath('04-low-power.png')});await ensureSettings(page);await page.getByLabel('省电').uncheck();
 await page.getByRole('button',{name:'返回上一上下文'}).click();await ready(page);expect(errors).toEqual([]);
 await info.attach('flight-samples',{body:JSON.stringify({start,passed,turned,raised,final:await read(page)}),contentType:'application/json'});
});
test('sphere field remains usable at 1k 5k and 10k with genuine motion and idle stop',async({page},info)=>{
 test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
 await page.goto('/atlas');await ready(page);const samples=[];
 for(const mode of ['1k','5k','10k']){
  await page.getByLabel('选择知识空间').selectOption(mode);await ready(page);await page.getByText('更多选项',{exact:true}).click();await page.getByLabel('总览显示预算').selectOption(mode==='10k'?'10000':'3000');await page.getByTestId('atlas-world').focus();
  const sampling=page.evaluate(()=>new Promise<number[]>(resolve=>{let previous=performance.now();const begin=previous,values:number[]=[];function frame(t:number){values.push(t-previous);previous=t;if(t-begin<3000)requestAnimationFrame(frame);else resolve(values);}requestAnimationFrame(frame);}));
  await page.keyboard.down('d');await page.waitForTimeout(1200);await page.keyboard.up('d');await page.keyboard.down('w');await page.waitForTimeout(1200);await page.keyboard.up('w');const intervals=await sampling;
  await page.screenshot({path:info.outputPath(`${mode}-flight.png`)});await ensureSettings(page);await page.getByLabel('动态光效',{exact:true}).uncheck();await page.waitForTimeout(400);const idle=(await read(page)).stats.frames;await page.waitForTimeout(800);expect((await read(page)).stats.frames-idle).toBeLessThan(3);
  samples.push({mode,intervals,state:await read(page)});
 }
 await info.attach('sphere-performance',{body:JSON.stringify(samples),contentType:'application/json'});
});

test('repeated sphere quality changes and scene remounts release resources',async({page},info)=>{
 test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
 await page.goto('/atlas');await ready(page);await page.getByLabel('选择知识空间').selectOption('5k');await ready(page);
 const samples=[];
 for(let i=0;i<20;i++){
  await ensureSettings(page);await page.getByLabel('省电').check();await page.getByTestId('atlas-world').focus();await page.keyboard.down('w');await page.waitForTimeout(100);await page.keyboard.up('w');
  await ensureSettings(page);await page.getByLabel('省电').uncheck();
  await page.getByLabel('选择知识空间').selectOption('demo');await ready(page);
  await page.getByLabel('选择知识空间').selectOption('5k');await ready(page);await page.waitForTimeout(250);const generation=(await read(page)).state!.committed!.generation;await page.getByRole('button',{name:'进入空间',exact:true}).click();await expect.poll(async()=>{const s=(await read(page)).state;return !s?.pending&&(s?.committed?.generation??0)>generation;}).toBe(true);
  const state=await read(page);expect(state.stats.geometries).toBeLessThan(40);expect(state.state?.resources.jobs).toBe(0);samples.push({round:i+1,stats:state.stats,resources:state.state?.resources});
 }
 await info.attach('sphere-resource-cycles',{body:JSON.stringify(samples),contentType:'application/json'});
 expect(Math.max(...samples.slice(5).map(s=>s.stats.geometries))-Math.min(...samples.slice(5).map(s=>s.stats.geometries))).toBeLessThan(3);
});

async function ensureSettings(page:Page){const settings=page.locator('details').filter({has:page.getByText('画面设置',{exact:true})});if(await settings.count()&&!(await settings.getAttribute('open')!==null))await page.getByText('画面设置',{exact:true}).click();}
