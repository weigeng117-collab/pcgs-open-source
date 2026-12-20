import {test,expect,type Page} from '@playwright/test';
const read=(page:Page)=>page.evaluate(()=>window.__ATLAS__!.read());
async function ready(page:Page){await expect.poll(async()=>{return page.evaluate(()=>{const s=window.__ATLAS__?.read().state;return Boolean(s?.committed&&!s.pending&&!s.error);});},{timeout:25000}).toBe(true);}
async function blank(page:Page){return page.getByTestId('atlas-world').evaluate(el=>{const r=el.getBoundingClientRect();for(const fx of [.8,.65,.5,.4])for(const fy of [.65,.75,.55]){const x=r.x+r.width*fx,y=r.y+r.height*fy;if(document.elementFromPoint(x,y)?.tagName==='CANVAS')return {x,y};}throw Error('No unobstructed canvas start for drag');});}

test('V2 continuous explore look pan search interrupt Back and idle rendering',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/atlas');await ready(page);await page.screenshot({path:info.outputPath('global.png')});
 const before=(await read(page)).camera;
 const {x,y}=await blank(page);
 await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x-110,y-45,{steps:24});await page.mouse.up();
 const orbit=(await read(page)).camera;expect(orbit.position).toEqual(before.position);expect(orbit.target).not.toEqual(before.target);
 await page.screenshot({path:info.outputPath('orbit.png')});
 const panStart=await blank(page);await page.keyboard.down('Shift');await page.mouse.move(panStart.x,panStart.y);await page.mouse.down();await page.mouse.move(panStart.x+55,panStart.y+20,{steps:16});await page.mouse.up();await page.keyboard.up('Shift');
 const pan=(await read(page)).camera;expect(pan.target).not.toEqual(orbit.target);await page.screenshot({path:info.outputPath('pan.png')});
 await page.getByLabel('搜索节点').fill('英语');await page.getByLabel('搜索节点').press('Enter');await ready(page);
 await expect.poll(async()=>page.evaluate(()=>window.__ATLAS__!.read().state?.committed?.context.intent.selectedNodeId)).toBe('node-english');
 const nav=page.getByRole('navigation',{name:'示例认知路线'});
 await nav.getByRole('button',{name:'航海英语',exact:true}).click();await nav.getByRole('button',{name:'航海职业',exact:true}).click();await ready(page);
 await expect.poll(async()=>page.evaluate(()=>window.__ATLAS__!.read().state?.committed?.context.intent.selectedNodeId)).toBe('node-sea-career');
 await page.screenshot({path:info.outputPath('detail.png')});
 await nav.getByRole('button',{name:'自动化',exact:true}).click();await page.waitForFunction(()=>Boolean(window.__ATLAS__?.read().state?.pending));
 await page.getByRole('button',{name:'返回上一上下文'}).click();await ready(page);
 await page.getByRole('button',{name:'关闭详情'}).click();await page.getByRole('button',{name:'重新取景',exact:true}).click();
 await ensureSettings(page);await page.getByLabel('动态光效',{exact:true}).uncheck();await page.waitForTimeout(250);const count=(await read(page)).stats.frames;await page.waitForTimeout(800);expect((await read(page)).stats.frames-count).toBeLessThan(3);
 const sampling=page.evaluate(()=>new Promise<{intervals:number[];elapsed:number}>(resolve=>{const intervals:number[]=[];let previous=performance.now();const start=previous;function tick(now:number){intervals.push(now-previous);previous=now;if(now-start<5000)requestAnimationFrame(tick);else resolve({intervals,elapsed:now-start});}requestAnimationFrame(tick);}));
 for(let i=0;i<5;i++){await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+(i%2?70:-70),y-15,{steps:30});await page.mouse.up();await page.waitForTimeout(850);}
 const sample=await sampling;
 await info.attach('raf-sample-NOT-GPU',{body:JSON.stringify({sample,state:await read(page),userAgent:await page.evaluate(()=>navigator.userAgent)}),contentType:'application/json'});
 await ensureSettings(page);await page.getByLabel('薄云').uncheck();await page.screenshot({path:info.outputPath('no-cloud.png')});expect(errors).toEqual([]);
});
test('V2 IME composition does not navigate and all sample IDs are searchable',async({page})=>{
 await page.goto('/atlas');await ready(page);const search=page.getByLabel('搜索节点');await search.fill('英语');
 await search.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true})));
 await page.waitForTimeout(200);expect((await read(page)).state?.committed?.context.intent.selectedNodeId).toBe(null);
 await search.fill('可重复流程');await search.press('Enter');await ready(page);await expect(page.getByTestId('atlas-inspector')).toContainText('可重复流程');
});
test('V2 dense picking resolves a canonical ID and two-touch gestures keep roll locked',async({page})=>{
 await page.goto('/atlas');await ready(page);
 const canvas=page.locator('canvas');
 const original=(await read(page)).camera;
 // Explicit synthetic pointer coverage, not a claim of physical iOS testing.
 await canvas.dispatchEvent('pointerdown',{pointerId:11,pointerType:'touch',button:0,buttons:1,clientX:120,clientY:300});
 await canvas.dispatchEvent('pointerdown',{pointerId:12,pointerType:'touch',button:0,buttons:1,clientX:220,clientY:300});
 await canvas.dispatchEvent('pointermove',{pointerId:12,pointerType:'touch',buttons:1,clientX:260,clientY:320});
 await canvas.dispatchEvent('pointerup',{pointerId:12,pointerType:'touch',button:0,clientX:260,clientY:320});
 await canvas.dispatchEvent('pointerup',{pointerId:11,pointerType:'touch',button:0,clientX:120,clientY:300});
 const moved=(await read(page)).camera;expect(moved.target).not.toEqual(original.target);expect(moved.up).toEqual({x:0,y:1,z:0});
 expect((await read(page)).state?.committed?.context.intent.selectedNodeId).toBe(null);
 await page.getByRole('button',{name:'重新取景',exact:true}).click();
 // The page's published canonical snapshot drives an independent CPU projection in the test.
 const state=await read(page),rect=(await canvas.boundingBox())!;
 const {PerspectiveCamera,Vector3}=await import('three');const camera=new PerspectiveCamera(46,rect.width/rect.height,.1,10000),c=state.camera;
 camera.position.set(c.position.x,c.position.y,c.position.z);camera.up.set(c.up.x,c.up.y,c.up.z);camera.lookAt(c.target.x,c.target.y,c.target.z);camera.updateMatrixWorld();
 const nodes=state.state!.committed!.projection.graph.nodes,positions=state.state!.committed!.context.committedLayout.canonical.positions;
 const points=nodes.map(n=>{const p=positions[n.id]!,v=new Vector3(p.x,p.y,p.z).project(camera);return {id:n.id,x:(v.x+1)*rect.width/2+rect.x,y:(1-v.y)*rect.height/2+rect.y,z:v.z};});
 const candidate=points.find(p=>p.y>rect.y+130&&p.y<rect.y+rect.height-90&&p.x>rect.x+25&&p.x<rect.x+rect.width-25&&points.filter(q=>Math.hypot(p.x-q.x,p.y-q.y)<12).length>1);expect(candidate).toBeTruthy();
 await canvas.dispatchEvent('pointerdown',{pointerId:1,pointerType:'mouse',button:0,clientX:candidate!.x,clientY:candidate!.y});
 await canvas.dispatchEvent('pointerup',{pointerId:1,pointerType:'mouse',button:0,clientX:candidate!.x,clientY:candidate!.y});
 const choices=page.getByRole('region',{name:'选择重叠节点'});await expect(choices).toBeVisible();
 await choices.getByRole('button').first().click();await ready(page);
 await expect.poll(async()=>page.evaluate(()=>window.__ATLAS__!.read().state?.committed?.context.intent.selectedNodeId)).toBe(candidate!.id);
});

async function ensureSettings(page:Page){const settings=page.locator('details').filter({has:page.getByText('画面设置',{exact:true})});if(await settings.count()&&!(await settings.getAttribute('open')!==null))await page.getByText('画面设置',{exact:true}).click();}
