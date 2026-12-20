import {test,expect} from '@playwright/test';

test('settings Escape closes only the active disclosure and preserves navigation',async({page})=>{
 await page.goto('/atlas');
 await expect(page.getByLabel('搜索节点')).toBeEnabled();
 await page.getByLabel('搜索节点').fill('英语');await page.getByLabel('搜索节点').press('Enter');
 await expect.poll(()=>page.evaluate(()=>window.__ATLAS__?.read().state?.committed?.context.intent.selectedNodeId)).toBe('node-english');
 await expect.poll(()=>page.evaluate(()=>Boolean(window.__ATLAS__?.read().state?.pending))).toBe(false);
 const before=await page.evaluate(()=>window.__ATLAS__!.read());
 for(const [menu,field] of [['探索选项','漫游速度'],['画面设置','动态光效']]){
  const summary=page.getByText(menu!,{exact:true}),control=page.getByLabel(field!);
  await summary.click();await expect(control).toBeVisible();
  await summary.press('Escape');await expect(control).toBeHidden();await expect(summary).toBeFocused();
  await summary.click();await control.focus();
  await control.dispatchEvent('keydown',{key:'Escape',isComposing:true,bubbles:true});await expect(control).toBeVisible();
  await control.press('Escape');await expect(control).toBeHidden();await expect(summary).toBeFocused();
  const after=await page.evaluate(()=>window.__ATLAS__!.read());expect(after.camera).toEqual(before.camera);expect(after.state!.committed!.context.intent).toEqual(before.state!.committed!.context.intent);
 }
});

test('reduced motion applies to inspector and navigation UI as well as light',async({page})=>{
 await page.emulateMedia({reducedMotion:'reduce'});await page.goto('/atlas');await expect(page.getByLabel('搜索节点')).toBeEnabled();
 await page.getByLabel('搜索节点').fill('英语');await page.getByLabel('搜索节点').press('Enter');await expect(page.getByTestId('atlas-inspector')).toBeVisible();
 const durations=await page.evaluate(()=>Array.from(document.querySelectorAll('[data-testid="atlas-inspector"], [data-testid="atlas-inspector"] > *, [data-atlas-tools] > button')).map(el=>({tag:el.tagName,animation:getComputedStyle(el).animationDuration,transition:getComputedStyle(el).transitionDuration})));
 for(const value of durations){expect(value.animation).toMatch(/^0s(?:, 0s)*$/);expect(value.transition).toMatch(/^0s(?:, 0s)*$/);}
});

test('tablet and short mobile viewports retain readable controls and separate evidence space',async({page},info)=>{
 await page.goto('/atlas');await expect(page.getByLabel('搜索节点')).toBeEnabled();const measurements=[];
 for(const [width,height] of [[652,734],[768,1024],[1024,768],[390,400]]){
  await page.setViewportSize({width:width!,height:height!});
  const brand=page.getByText('PCGS',{exact:true}),search=page.getByLabel('搜索节点'),journal=page.getByRole('button',{name:'打开记录',exact:true});
  for(const el of [brand,search,journal])await expect(el).toBeInViewport({ratio:1});
  const a=(await brand.boundingBox())!,b=(await search.boundingBox())!;expect(a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y).toBe(false);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await search.fill('英语');await search.press('Enter');await expect(page.getByTestId('atlas-inspector')).toBeVisible();
  await page.getByRole('button',{name:'查看关系依据：英语 → 航海英语',exact:true}).click();
  await expect(page.getByRole('heading',{name:'关系依据：英语 → 航海英语',exact:true})).toBeVisible();
  const areas=await page.evaluate(()=>{const w=document.querySelector('[data-testid="atlas-world"]')!.getBoundingClientRect(),p=document.querySelector('[data-testid="atlas-inspector"]')!.getBoundingClientRect();return {world:{x:w.x,y:w.y,right:w.right,bottom:w.bottom,height:w.height},panel:{x:p.x,y:p.y,right:p.right,bottom:p.bottom}};});
  expect(areas.world.height).toBeGreaterThanOrEqual(80);expect(areas.world.right<=areas.panel.x+1||areas.world.bottom<=areas.panel.y+1).toBe(true);
  for(const name of ['拉近','拉远','取消节点选择'])await expect(page.getByRole('button',{name,exact:true})).toBeInViewport({ratio:1});
  measurements.push({width,height,...areas});await page.getByRole('button',{name:'取消节点选择',exact:true}).click();await expect(page.getByTestId('atlas-inspector')).toHaveCount(0);
 }
 await info.attach('effective-viewport-matrix',{body:JSON.stringify({measurements,physicalDevice:'NOT VERIFIED'}),contentType:'application/json'});
});

test('journal writing and return controls remain reachable on a keyboard-sized viewport',async({page},info)=>{
 await page.goto('/journal');await expect(page.getByLabel('日记正文')).toBeVisible();const measurements=[];
 for(const [width,height] of [[652,734],[768,1024],[1024,768],[390,400]]){
  await page.setViewportSize({width:width!,height:height!});
  const writing=page.getByLabel('日记正文');await writing.focus();
  expect(await writing.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
  for(const name of ['保存记录','返回图谱 ↗']){const el=page.getByRole('button',{name,exact:true});await el.scrollIntoViewIfNeeded();const box=(await el.boundingBox())!;expect(box.height).toBeGreaterThanOrEqual(44);await expect(el).toBeInViewport({ratio:1});}
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  measurements.push({width,height,editor:await writing.boundingBox()});
 }
 await info.attach('journal-ui-matrix',{body:JSON.stringify({measurements,keyboard:'simulated viewport; NOT physical keyboard verification'}),contentType:'application/json'});
});
