import {test,expect,type Page} from '@playwright/test';
const read=(p:Page)=>p.evaluate(()=>window.__ATLAS__!.read());
const distance=(a:{x:number;y:number;z:number},b:typeof a)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
async function ready(p:Page){await expect.poll(async()=>{return p.evaluate(()=>{const s=window.__ATLAS__?.read().state;return Boolean(s?.committed&&!s.pending&&!s.error);});},{timeout:30000}).toBe(true);}
async function select(p:Page){await p.getByLabel('搜索节点').fill('英语');await p.getByLabel('搜索节点').press('Enter');await expect.poll(async()=>p.evaluate(()=>window.__ATLAS__!.read().state?.committed?.context.intent.selectedNodeId??null)).toBe('node-english');await ready(p);}
async function approach(p:Page){const before=(await read(p)).state!.committed!.generation;await p.getByRole('button',{name:'靠近此节点',exact:true}).click();await expect.poll(async()=>{return p.evaluate(before=>{const s=window.__ATLAS__!.read().state;return Boolean(s?.committed&&!s.pending&&s.committed.generation>before);},before);},{timeout:30000}).toBe(true);}
async function blank(p:Page){return p.getByTestId('atlas-world').evaluate(el=>{const r=el.getBoundingClientRect();for(const fx of [.85,.78,.7,.2])for(const fy of [.42,.35,.6]){const x=r.x+r.width*fx,y=r.y+r.height*fy;if(document.elementFromPoint(x,y)?.tagName==='CANVAS')return{x,y};}throw Error('No uncovered canvas area');});}
test.beforeEach(async({page})=>{await page.goto('/atlas');await ready(page);});
test('plus adapts to actual scene depth instead of a constant step',async({page},info)=>{
 await select(page);const far=(await read(page)).camera;await page.getByRole('button',{name:'拉近',exact:true}).click();await page.waitForTimeout(350);const farStep=distance((await read(page)).camera.position,far.position);
 await approach(page);const near=(await read(page)).camera;await page.getByRole('button',{name:'拉近',exact:true}).click();await page.waitForTimeout(350);const nearStep=distance((await read(page)).camera.position,near.position);
 expect(nearStep).toBeGreaterThan(0);expect(farStep).toBeGreaterThan(nearStep*1.5);
 await info.attach('depth-adaptation',{body:JSON.stringify({far,near,farStep,nearStep}),contentType:'application/json'});
});
test('cancel selection clears committed identity while retaining camera and focus',async({page})=>{
 await select(page);await approach(page);const before=await read(page),intent=before.state!.committed!.context.intent;
 await page.getByRole('button',{name:/^取消(?:节点)?选择$/}).click();await expect.poll(async()=>page.evaluate(()=>window.__ATLAS__!.read().state?.committed?.context.intent.selectedNodeId)).toBe(null);await ready(page);
 const after=await read(page);expect(after.camera).toEqual(before.camera);expect(after.state!.committed!.context.intent.focusNodeId).toBe(intent.focusNodeId);expect(after.state!.committed!.context.intent.contextLandmarkIds).toEqual(intent.contextLandmarkIds);expect(after.state!.committed!.context.committedLayout.canonical.positions).toEqual(before.state!.committed!.context.committedLayout.canonical.positions);await expect(page.getByTestId('atlas-inspector')).toHaveCount(0);
});
test('Escape resolves search and evidence before cancelling the canvas selection',async({page})=>{
 await select(page);await page.getByLabel('搜索节点').fill('abc');await page.getByLabel('搜索节点').press('Escape');expect((await read(page)).state!.committed!.context.intent.selectedNodeId).toBe('node-english');await expect(page.getByLabel('搜索节点')).toHaveValue('');
 await page.getByRole('button',{name:'查看关系依据：英语 → 航海英语',exact:true}).click();await expect(page.getByRole('heading',{name:'关系依据：英语 → 航海英语',exact:true})).toBeVisible();await page.getByTestId('atlas-inspector').press('Escape');expect((await read(page)).state!.committed!.context.intent.selectedNodeId).toBe('node-english');await expect(page.getByRole('heading',{name:'关系依据：英语 → 航海英语',exact:true})).toHaveCount(0);
 const before=(await read(page)).camera;await page.getByTestId('atlas-world').press('Escape');await expect.poll(async()=>page.evaluate(()=>window.__ATLAS__!.read().state?.committed?.context.intent.selectedNodeId)).toBe(null);expect((await read(page)).camera).toEqual(before);
});
test('Escape also cancels when a node label or navigation button owns focus',async({page})=>{
 await select(page);const before=(await read(page)).camera;
 await page.locator('[data-atlas-node="node-english"]').press('Escape');
 await expect.poll(()=>page.evaluate(()=>window.__ATLAS__!.read().state?.committed?.context.intent.selectedNodeId)).toBe(null);await ready(page);
 expect((await read(page)).camera).toEqual(before);
 await select(page);await page.getByRole('button',{name:'拉近',exact:true}).press('Escape');
 await expect.poll(()=>page.evaluate(()=>window.__ATLAS__!.read().state?.committed?.context.intent.selectedNodeId)).toBe(null);await ready(page);
 expect((await read(page)).camera).toEqual(before);
});
test('drag turns the view without changing eye or cancelling, blank click cancels',async({page})=>{
 await select(page);await page.getByRole('button',{name:'关闭详情',exact:true}).click();const before=(await read(page)).camera,pt=await blank(page);
 await page.mouse.move(pt.x,pt.y);await page.mouse.down();await page.mouse.move(pt.x-120,pt.y+35,{steps:20});await page.mouse.up();const turned=await read(page);expect(turned.camera.position).toEqual(before.position);expect(turned.camera.target).not.toEqual(before.target);expect(turned.state!.committed!.context.intent.selectedNodeId).toBe('node-english');
 const empty=await blank(page);await page.mouse.click(empty.x,empty.y);await expect.poll(async()=>page.evaluate(()=>window.__ATLAS__!.read().state?.committed?.context.intent.selectedNodeId)).toBe(null);
});
test('holding plus moves continuously and stops on release',async({page})=>{
 const button=page.getByRole('button',{name:'拉近',exact:true}),rect=await button.boundingBox();expect(rect).not.toBeNull();const before=(await read(page)).camera;
 await page.mouse.move(rect!.x+rect!.width/2,rect!.y+rect!.height/2);await page.mouse.down();await page.waitForTimeout(450);const a=(await read(page)).camera;expect(distance(a.position,before.position)).toBeGreaterThan(0);await page.waitForTimeout(200);const b=(await read(page)).camera;expect(distance(b.position,a.position)).toBeGreaterThan(0);await page.mouse.up();await page.waitForTimeout(100);const stopped=(await read(page)).camera;await page.waitForTimeout(250);expect((await read(page)).camera).toEqual(stopped);
});
test('reading scroll and editor input do not fly; keyboard stops at release',async({page})=>{
 await select(page);const before=(await read(page)).camera;await page.getByLabel('搜索节点').fill('wasdqe');await page.getByLabel('搜索节点').press('w');expect((await read(page)).camera).toEqual(before);await page.getByLabel('搜索节点').fill('');
 const inspector=page.getByTestId('atlas-inspector');await inspector.hover();await page.mouse.wheel(0,240);await page.waitForTimeout(100);expect((await read(page)).camera).toEqual(before);
 await page.getByTestId('atlas-world').focus();await page.keyboard.down('w');await page.waitForTimeout(200);await page.keyboard.up('w');const stopped=(await read(page)).camera;expect(distance(stopped.position,before.position)).toBeGreaterThan(0);await page.waitForTimeout(200);expect((await read(page)).camera).toEqual(stopped);
});
test('wheel interrupts a focus transition without a late camera overwrite',async({page})=>{
 await select(page);await page.getByRole('button',{name:'靠近此节点',exact:true}).click();
 const point=await blank(page);await page.mouse.move(point.x,point.y);await page.mouse.wheel(0,-60);await page.waitForTimeout(100);
 const interrupted=(await read(page)).camera;await page.waitForTimeout(800);
 expect((await read(page)).camera).toEqual(interrupted);expect((await read(page)).state?.pending).toBeNull();
 expect((await read(page)).state?.committed?.context.intent.selectedNodeId).toBe('node-english');
});
test('Back restores the departure camera after following a real relation',async({page})=>{
 await select(page);await approach(page);await page.getByRole('button',{name:'拉远',exact:true}).click();const departure=await read(page);
 await page.getByTestId('atlas-inspector').getByRole('button',{name:/^航海英语 出向记录/}).click();
 await expect.poll(()=>page.evaluate(()=>window.__ATLAS__!.read().state?.committed?.context.intent.selectedNodeId)).toBe('node-sea-english');await ready(page);
 await page.getByRole('button',{name:'返回上一上下文',exact:true}).click();
 await expect.poll(()=>page.evaluate(()=>window.__ATLAS__!.read().state?.committed?.context.intent.selectedNodeId)).toBe('node-english');await ready(page);
 expect((await read(page)).camera).toEqual(departure.camera);
 expect((await read(page)).state?.committed?.context.committedLayout.canonical.positions).toEqual(departure.state!.committed!.context.committedLayout.canonical.positions);
});
test('primary navigation controls stay visible and usable beside the reading sheet',async({page},info)=>{
 await select(page);
 for(const reading of [false,true]){
  if(reading)await page.getByRole('button',{name:'查看来源与依据 ↗',exact:true}).click();
  for(const name of ['拉近','拉远','取消节点选择']){
   const button=page.getByRole('button',{name,exact:true});await expect(button).toBeInViewport({ratio:1});
   const size=await button.boundingBox();expect(size!.width).toBeGreaterThanOrEqual(44);expect(size!.height).toBeGreaterThanOrEqual(44);
  }
  const layout=await page.evaluate(()=>{const world=document.querySelector('[data-testid="atlas-world"]')!.getBoundingClientRect(),panel=document.querySelector('[data-testid="atlas-inspector"]')!.getBoundingClientRect(),tools=document.querySelector('[aria-label="取消节点选择"]')!.parentElement!.getBoundingClientRect();return {overflow:document.documentElement.scrollWidth>innerWidth,tools:{x:tools.x,right:tools.right},world:{x:world.x,y:world.y,right:world.right,bottom:world.bottom},panel:{x:panel.x,y:panel.y,right:panel.right,bottom:panel.bottom}};});
  expect(layout.overflow).toBe(false);expect(layout.world.right<=layout.panel.x+1||layout.world.bottom<=layout.panel.y+1).toBe(true);
  expect(layout.tools.x).toBeGreaterThanOrEqual(layout.world.x);expect(layout.tools.right).toBeLessThanOrEqual(layout.world.right);
  if(!reading){
   const overlap=await page.locator('[data-atlas-intro]').evaluate(intro=>{const a=intro.getBoundingClientRect(),b=document.querySelector('[aria-label="探索选项"]')!.parentElement!.getBoundingClientRect();return a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;});
   expect(overlap,'intro and domain controls must occupy separate visible slots').toBe(false);
  }
  // Explicit opt-in: two review images only. Normal e2e keeps no success media.
  if(!reading&&process.env.PCGS_NAV_VISUAL==='1')await page.screenshot({path:`.artifacts/navigation-visual/${info.project.name}.png`});
 }
});
