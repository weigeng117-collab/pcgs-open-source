import {test,expect,type Page} from '@playwright/test';
const read=(p:Page)=>p.evaluate(()=>window.__ATLAS__!.read());
async function ready(p:Page){await expect.poll(()=>p.evaluate(()=>Boolean(window.__ATLAS__?.read().state?.committed&&!window.__ATLAS__?.read().state?.pending))).toBe(true);}
async function selectEnglish(p:Page){await p.getByLabel('搜索节点').fill('英语');await p.getByLabel('搜索节点').press('Enter');await expect.poll(async()=>(await read(p)).state?.committed?.context.intent.selectedNodeId).toBe('node-english');await ready(p);}
test.beforeEach(async({page})=>{await page.goto('/atlas');await ready(page);});

test('keyboard search can select the second real result instead of always the first',async({page})=>{
 const input=page.getByLabel('搜索节点');await input.fill('英语');await input.press('ArrowDown');await input.press('Enter');
 await expect.poll(async()=>(await read(page)).state?.committed?.context.intent.selectedNodeId).toBe('node-sea-english');
 await ready(page);await expect(page.getByRole('heading',{name:'航海英语',exact:true})).toHaveCount(2);
});

test('reopening the stable current node restores its panel without adding a Back entry',async({page},info)=>{
 await selectEnglish(page);await page.getByRole('button',{name:'关闭详情',exact:true}).click();await page.waitForTimeout(350);const before=await read(page);
 await page.getByLabel('搜索节点').fill('英语');await page.getByLabel('搜索节点').press('Enter');await expect(page.getByTestId('atlas-inspector')).toBeVisible();await ready(page);await page.waitForTimeout(350);const after=await read(page);
 await info.attach('current-node-reopen',{body:JSON.stringify({beforeDepth:before.state?.backDepth,afterDepth:after.state?.backDepth,beforeGeneration:before.state?.committed?.generation,afterGeneration:after.state?.committed?.generation}),contentType:'application/json'});
 expect(after.state?.backDepth).toBe(before.state?.backDepth);expect(after.state?.committed?.generation).toBe(before.state?.committed?.generation);expect(after.camera).toEqual(before.camera);expect(after.state?.committed?.context).toEqual(before.state?.committed?.context);expect(after.allocations).toEqual(before.allocations);
});

test('reopening wins over Back even before the old request publishes pending',async({page},info)=>{
 await selectEnglish(page);await page.getByRole('button',{name:'关闭详情',exact:true}).click();await page.waitForTimeout(350);const before=await read(page);
 const startup=await page.getByRole('button',{name:'返回上一上下文',exact:true}).evaluate(back=>{
  if(!(back instanceof HTMLButtonElement))throw Error('Actual Back button missing');
  const world=document.querySelector('[data-testid="atlas-world"]');const reopen=[...world!.querySelectorAll<HTMLButtonElement>('button')].find(b=>b.textContent?.trim()==='英语');if(!reopen)throw Error('Actual current-node label missing');
  back.click();const state=window.__ATLAS__!.read().state;reopen.click();return {pending:state?.pending,jobs:state?.resources.jobs};
 });
 await info.attach('back-startup-window',{body:JSON.stringify(startup),contentType:'application/json'});
 expect(startup.pending).toBeNull();expect(startup.jobs).toBeGreaterThan(0);
 await expect.poll(async()=>{const state=(await read(page)).state;return !state?.pending&&state?.resources.jobs===0&&state?.committed?.context.intent.selectedNodeId;}).toBe('node-english');
 await page.waitForTimeout(600);const after=await read(page);expect(after.state?.committed?.context.intent.selectedNodeId).toBe('node-english');expect(after.camera).toEqual(before.camera);await expect(page.getByTestId('atlas-inspector')).toBeVisible();
 await info.attach('synchronous-back-reopen',{body:JSON.stringify({startup,beforeSelected:before.state?.committed?.context.intent.selectedNodeId,afterSelected:after.state?.committed?.context.intent.selectedNodeId}),contentType:'application/json'});
});

test('knowledge tools preserves synthetic IME Escape and ordinary Escape returns focus',async({page},info)=>{
 const summary=page.getByText('知识库工具',{exact:true}),exportButton=page.getByRole('button',{name:'导出备份',exact:true});const before=await read(page);
 await summary.click();await expect(exportButton).toBeVisible();await summary.dispatchEvent('keydown',{key:'Escape',isComposing:true,bubbles:true});await expect(exportButton).toBeVisible();
 await summary.press('Escape');await expect(exportButton).toBeHidden();await expect(summary).toBeFocused();const after=await read(page);expect(after.camera).toEqual(before.camera);expect(after.state?.committed?.context.intent).toEqual(before.state?.committed?.context.intent);
 await info.attach('input-limit',{body:JSON.stringify({realOSIME:'NOT VERIFIED; synthetic composition event only'}),contentType:'application/json'});
});

test('search exposes active real options, keeps focus, supports mouse and synthetic IME',async({page},info)=>{
 const input=page.getByRole('combobox',{name:'搜索节点',exact:true});await input.fill('英语');await expect(input).toHaveAttribute('aria-expanded','true');
 const list=page.getByRole('listbox',{name:'匹配节点',exact:true}),options=list.getByRole('option');await expect(options).toHaveCount(2);
 expect(await options.first().locator('span').first().evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.left+Math.min(12,r.width/2),r.top+r.height/2);return Boolean(hit&&el.closest('[role="option"]')?.contains(hit));}),'result text must receive clicks rather than a canvas/filter overlay').toBe(true);
 await input.press('ArrowDown');await expect(options.nth(1)).toHaveAttribute('aria-selected','true');await expect(input).toBeFocused();
 expect(await input.getAttribute('aria-activedescendant')).toBe(await options.nth(1).getAttribute('id'));
 await input.press('ArrowDown');await expect(options.first()).toHaveAttribute('aria-selected','true');await input.press('ArrowUp');await expect(options.nth(1)).toHaveAttribute('aria-selected','true');
 await input.dispatchEvent('compositionstart',{bubbles:true});await input.dispatchEvent('keydown',{key:'Enter',isComposing:false,bubbles:true});expect((await read(page)).state?.committed?.context.intent.selectedNodeId).toBe(null);
 await input.dispatchEvent('compositionend',{bubbles:true});await options.nth(1).click();await expect.poll(async()=>(await read(page)).state?.committed?.context.intent.selectedNodeId).toBe('node-sea-english');await ready(page);
 await input.fill('英语');await input.press('Escape');await expect(list).toHaveCount(0);expect((await read(page)).state?.committed?.context.intent.selectedNodeId).toBe('node-sea-english');
 await input.fill('xyz-no-match');await expect(page.getByRole('status').filter({hasText:'没有匹配的节点'})).toBeVisible();await expect(input).toHaveAttribute('aria-expanded','false');await input.press('Enter');expect((await read(page)).state?.committed?.context.intent.selectedNodeId).toBe('node-sea-english');
 await info.attach('real-input-limit',{body:JSON.stringify({systemIME:'NOT VERIFIED; synthetic events only'}),contentType:'application/json'});
});

test('search scrolling keeps the active option visible with bounded responsive controls',async({page},info)=>{
 const input=page.getByLabel('搜索节点');await input.fill('探索示例');const list=page.getByRole('listbox',{name:'匹配节点',exact:true});const options=list.getByRole('option');const count=await options.count();expect(count).toBeGreaterThan(12);
 for(let i=0;i<12;i++)await input.press('ArrowDown');const active=list.locator('[aria-selected="true"]');await expect(active).toBeInViewport({ratio:1});
 const bounds=await active.boundingBox();expect(bounds).not.toBeNull();if(info.project.name==='mobile-simulated'){expect(bounds!.height).toBeGreaterThanOrEqual(44);expect(await input.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);}
 const paint=await active.evaluate(el=>({background:getComputedStyle(el).backgroundColor,outline:getComputedStyle(el).borderColor}));const inactivePaint=await options.first().evaluate(el=>getComputedStyle(el).backgroundColor);expect(paint.background).not.toBe(inactivePaint);
 // The listbox holds all results; its parent is the clipped, locally scrolling popup.
 const rect=await list.locator('..').boundingBox();expect(rect).not.toBeNull();expect(rect!.y+rect!.height).toBeLessThanOrEqual(info.project.use.viewport!.height);expect(bounds!.y).toBeGreaterThanOrEqual(rect!.y);expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(rect!.y+rect!.height);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await info.attach('search-layout',{body:JSON.stringify({viewport:info.project.use.viewport,active:bounds,popup:rect,count,paint,realDevices:'NOT VERIFIED'}),contentType:'application/json'});
});
