import {test,expect,type Page} from '@playwright/test';
const read=(p:Page)=>p.evaluate(()=>window.__ATLAS__!.read());
async function ready(p:Page){await expect.poll(async()=>{const s=(await read(p)).state;return Boolean(s?.committed&&!s.pending&&!s.error);}).toBe(true);}
async function blank(p:Page){return p.getByTestId('atlas-world').evaluate(el=>{const r=el.getBoundingClientRect();for(const fx of [.65,.7,.45,.3])for(const fy of [.5,.65,.4]){const x=r.x+r.width*fx,y=r.y+r.height*fy;if(document.elementFromPoint(x,y)?.tagName==='CANVAS')return{x,y};}throw Error('No clear canvas');});}
async function navigate(p:Page,action:()=>Promise<unknown>){const generation=(await read(p)).state?.committed?.generation??0;await action();await expect.poll(async()=>(await read(p)).state?.committed?.generation??0).toBeGreaterThan(generation);await ready(p);}
async function choose(p:Page,title:string){await p.getByLabel('搜索节点').fill(title);await navigate(p,()=>p.getByLabel('搜索节点').press('Enter'));}
test('mouse exploration, label drag, selection, approach, interruption and Back',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));await page.goto('/atlas');await ready(page);
 await page.screenshot({path:info.outputPath('01-overview.png')});const overview=(await read(page)).camera;
 await navigate(page,()=>page.getByRole('button',{name:'进入空间',exact:true}).click());const entered=(await read(page)).camera;expect(entered).not.toEqual(overview);
 const point=await blank(page);await page.mouse.move(point.x,point.y);await page.mouse.down();await page.mouse.move(point.x+90,point.y+25,{steps:15});await page.mouse.up();const turned=(await read(page)).camera;expect(turned.position).toEqual(entered.position);expect(turned.target).not.toEqual(entered.target);
 await page.mouse.down({button:'right'});await page.mouse.move(point.x+130,point.y+60,{steps:12});await page.mouse.up({button:'right'});expect((await read(page)).camera.position).not.toEqual(turned.position);
 const beforeWheel=(await read(page)).camera;await page.mouse.wheel(0,-70);await expect.poll(async()=>(await read(page)).camera.position).not.toEqual(beforeWheel.position);
 await page.screenshot({path:info.outputPath('02-free-flight.png')});
 const beforeSelection=(await read(page)).camera;await choose(page,'航海英语');expect((await read(page)).camera).toEqual(beforeSelection);
 await navigate(page,()=>page.getByRole('button',{name:'靠近此节点'}).click());expect((await read(page)).camera).not.toEqual(beforeSelection);await page.screenshot({path:info.outputPath('03-focus.png')});
 await page.getByRole('button',{name:'展开原始依据',exact:true}).click();await page.screenshot({path:info.outputPath('04-evidence.png')});
 await page.getByRole('button',{name:'返回上一上下文'}).click();await expect.poll(async()=>(await read(page)).camera).toEqual(beforeSelection);await ready(page);
 await page.getByRole('button',{name:'返回上一上下文'}).click();await expect.poll(async()=>(await read(page)).state?.committed?.context.intent.selectedNodeId).toBeNull();expect((await read(page)).camera).toEqual(beforeSelection);
 await navigate(page,()=>page.getByRole('button',{name:'总览',exact:true}).click());
 const label=page.locator('[data-atlas-node]:visible').first();const bounds=await label.boundingBox();expect(bounds).not.toBeNull();const prior=(await read(page)).camera;
 await page.mouse.move(bounds!.x+bounds!.width/2,bounds!.y+bounds!.height/2);await page.mouse.down();await page.mouse.move(bounds!.x+100,bounds!.y+30,{steps:15});await page.mouse.up();await ready(page);expect((await read(page)).camera.target).not.toEqual(prior.target);expect((await read(page)).state?.committed?.context.intent.selectedNodeId).toBeNull();
 await page.getByRole('button',{name:'进入空间',exact:true}).click();const pt=await blank(page);await page.mouse.move(pt.x,pt.y);await page.mouse.down();await page.mouse.move(pt.x-60,pt.y+20,{steps:5});await page.mouse.up();const interrupted=(await read(page)).camera;await page.waitForTimeout(900);expect((await read(page)).camera).toEqual(interrupted);
 expect(errors).toEqual([]);
});
test('responsive layouts, settings, breathing and reduced motion',async({page},info)=>{
 await page.goto('/atlas');await ready(page);await page.getByText('画面设置',{exact:true}).click();
 const canvas=page.locator('canvas'),a=await canvas.screenshot();await page.waitForTimeout(1300);expect((await canvas.screenshot()).equals(a)).toBe(false);
 await page.getByLabel('动态光效',{exact:true}).uncheck();await page.waitForTimeout(250);const paused=await canvas.screenshot();await page.waitForTimeout(600);expect((await canvas.screenshot()).equals(paused)).toBe(true);
 await page.emulateMedia({reducedMotion:'reduce'});await expect(page.getByLabel('动态光效',{exact:true})).toBeDisabled();await page.emulateMedia({reducedMotion:'no-preference'});await page.getByLabel('动态光效',{exact:true}).check();await page.getByText('画面设置',{exact:true}).click();
 for(const [width,height] of [[390,844],[652,734],[1440,900],[1920,1080]] as const){
  await page.setViewportSize({width,height});await navigate(page,()=>page.getByRole('button',{name:'总览',exact:true}).click());await page.screenshot({path:info.outputPath(`${width}-overview.png`)});
  await choose(page,'英语');await page.screenshot({path:info.outputPath(`${width}-reading.png`)});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const world=await page.getByTestId('atlas-world').boundingBox();expect(world!.height).toBeGreaterThan(230);await page.getByRole('button',{name:'关闭详情'}).click();
 }
});
test('1k 5k 10k with actual relationships records RAF and rendered frames',async({page},info)=>{
 test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
 await page.goto('/atlas');await ready(page);const samples=[];
 for(const mode of ['1k','5k','10k']){
  await page.getByLabel('选择知识空间').selectOption(mode);await ready(page);await page.getByText('更多选项',{exact:true}).click();await page.getByLabel('总览显示预算').selectOption(mode==='10k'?'10000':'3000');
  await choose(page,'英语');await navigate(page,()=>page.getByRole('button',{name:'靠近此节点'}).click());await page.waitForTimeout(1000);const before=await read(page);expect(before.stats.edges).toBeGreaterThan(0);
  const intervals=await page.evaluate(()=>new Promise<{raf:number[];render:number[]}>(resolve=>{const start=performance.now(),raf:number[]=[],render:number[]=[];let previous=start,rendered=start,frames=window.__ATLAS__!.read().stats.frames;function tick(now:number){raf.push(now-previous);previous=now;const next=window.__ATLAS__!.read().stats.frames;if(next!==frames){render.push(now-rendered);rendered=now;frames=next;}if(now-start<10000)requestAnimationFrame(tick);else resolve({raf,render});}requestAnimationFrame(tick);}));
  samples.push({mode,before,after:await read(page),intervals});await page.screenshot({path:info.outputPath(`${mode}-relationships.png`)});
 }
 await info.attach('performance-actual-edges-NOT-GPU',{body:JSON.stringify(samples),contentType:'application/json'});
});
test('200 percent equivalent layout and text-input isolation',async({page},info)=>{
 await page.setViewportSize({width:720,height:450});await page.goto('/atlas');await ready(page);await choose(page,'英语');
 const camera=(await read(page)).camera;await page.getByLabel('搜索节点').fill('wasdqe');await page.getByLabel('搜索节点').press('ArrowDown');expect((await read(page)).camera).toEqual(camera);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);await expect(page.getByRole('button',{name:'关闭详情'})).toBeInViewport();
 await page.screenshot({path:info.outputPath('200-percent-equivalent-layout.png')});
});

test('pointer capture, Shift pan, panel scroll and window blur boundaries',async({page})=>{
 await page.goto('/atlas');await ready(page);await navigate(page,()=>page.getByRole('button',{name:'进入空间',exact:true}).click());
 const pt=await blank(page),before=(await read(page)).camera;
 await page.mouse.move(pt.x,pt.y);await page.keyboard.down('Shift');await page.mouse.down();await page.mouse.move(pt.x+80,pt.y-50,{steps:12});await page.mouse.up();await page.keyboard.up('Shift');
 const panned=(await read(page)).camera;expect(panned.position).not.toEqual(before.position);
 for(const axis of ['x','y','z'] as const)expect(panned.target[axis]-panned.position[axis]).toBeCloseTo(before.target[axis]-before.position[axis]);
 // Release over the header, outside the canvas; a subsequent hover must not turn.
 await page.mouse.move(pt.x,pt.y);await page.mouse.down();await page.mouse.move(20,10,{steps:20});await page.mouse.up();const released=(await read(page)).camera;
 await page.mouse.move(pt.x+30,pt.y+30,{steps:10});expect((await read(page)).camera).toEqual(released);
 // The window-blur event clears a held drag even before its eventual pointerup.
 await page.mouse.down();await page.mouse.move(pt.x+60,pt.y+50,{steps:5});await page.evaluate(()=>window.dispatchEvent(new Event('blur')));const blurred=(await read(page)).camera;
 await page.mouse.move(pt.x+100,pt.y+80,{steps:10});await page.mouse.up();expect((await read(page)).camera).toEqual(blurred);
 await choose(page,'英语');const reading=(await read(page)).camera,inspector=page.getByTestId('atlas-inspector'),box=await inspector.boundingBox();expect(box).not.toBeNull();
 await page.mouse.move(box!.x+box!.width/2,box!.y+box!.height/2);await page.mouse.wheel(0,600);await page.waitForTimeout(250);expect((await read(page)).camera).toEqual(reading);
});
