import {expect,test} from '@playwright/test';

test('mobile navigation keeps the brand and journal entry usable across viewports',async({page},info)=>{
 test.skip(info.project.name!=='desktop','One explicit simulated viewport matrix.');
 await page.goto('/atlas');
 await expect(page.getByLabel('搜索节点')).toBeEnabled();
 const measurements=[];
 for(const [width,height] of [[390,844],[652,734],[1024,768],[1440,900]]){
  await page.setViewportSize({width:width!,height:height!});
  const brand=page.getByText('PCGS',{exact:true});
  const journal=page.getByRole('button',{name:'打开记录',exact:true});
  await expect(brand).toBeInViewport();await expect(journal).toBeInViewport();
  const a=(await brand.boundingBox())!,b=(await journal.boundingBox())!;
  expect(a.x<b.x+b.width&&a.x+a.width>b.x&&a.y<b.y+b.height&&a.y+a.height>b.y,'navigation must not cover the product identity').toBe(false);
  const search=(await page.getByLabel('搜索节点').boundingBox())!;
  expect(a.x<search.x+search.width&&a.x+a.width>search.x&&a.y<search.y+search.height&&a.y+a.height>search.y,'search must not cover the product identity').toBe(false);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  const canvas=(await page.getByTestId('atlas-world').boundingBox())!;
  expect(canvas.height,'overview must leave substantial space to explore').toBeGreaterThan(height!*.45);
  measurements.push({width,height,brand:a,journal:b,canvas});
 }
 await page.setViewportSize({width:390,height:844});
 await expect(page.getByText('知识库工具',{exact:true})).toBeInViewport();
 await page.getByText('知识库工具',{exact:true}).click();
 await expect(page.getByRole('button',{name:'导出备份',exact:true})).toBeInViewport();
 await expect(page.getByRole('button',{name:'导入',exact:true})).toBeInViewport();
 await page.getByText('知识库工具',{exact:true}).press('Escape');
 await expect(page.getByRole('button',{name:'导出备份',exact:true})).toBeHidden();
 await expect(page.getByText('知识库工具',{exact:true})).toBeFocused();
 await page.getByRole('button',{name:'打开记录',exact:true}).click();
 await expect(page).toHaveURL(/\/journal/);await expect(page.getByLabel('日记正文')).toBeVisible();
 await info.attach('usable-layouts',{body:JSON.stringify({measurements,physicalDevices:'NOT VERIFIED'}),contentType:'application/json'});
});

test('overview breathes quietly and a real focus adds local living light',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto('/atlas');await expect(page.getByLabel('搜索节点')).toBeEnabled();
 const ready=()=>expect.poll(()=>page.evaluate(()=>Boolean(window.__ATLAS__?.read().state?.committed&&!window.__ATLAS__?.read().state?.pending))).toBe(true);
 await ready();await page.waitForTimeout(800);
 const read=()=>page.evaluate(()=>window.__ATLAS__!.read());
 // Screenshot capture can take seconds under load; sample cadence afterwards.
 const restImage=await page.locator('canvas').screenshot(),before=await read(),restStarted=Date.now();await page.waitForTimeout(900);const resting=await read(),restElapsedMs=Date.now()-restStarted;
 expect(resting.stats.frames-before.stats.frames,'bounded idle breath follows the updated product requirement').toBeGreaterThan(5);
 expect(resting.stats.frames-before.stats.frames).toBeLessThanOrEqual(Math.ceil(restElapsedMs*.03)+2);
 expect((await page.locator('canvas').screenshot()).equals(restImage),'idle canvas now breathes').toBe(false);
 expect(resting.camera).toEqual(before.camera);expect(resting.allocations).toEqual(before.allocations);
 expect(resting.state?.committed?.context.committedLayout).toEqual(before.state?.committed?.context.committedLayout);
 await page.getByLabel('搜索节点').fill('英语');await page.getByLabel('搜索节点').press('Enter');
 await expect.poll(async()=>(await read()).state?.committed?.context.intent.selectedNodeId).toBe('node-english');await ready();
 const focus=await read();await page.waitForTimeout(900);const awake=await read();
 expect(awake.stats.frames-focus.stats.frames).toBeGreaterThan(10);expect(awake.state?.committed?.context.intent.selectedNodeId).toBe('node-english');
 expect(awake.state?.committed?.context.committedLayout).toEqual(focus.state?.committed?.context.committedLayout);
 expect(errors).toEqual([]);
 await info.attach('quiet-overview-focus',{body:JSON.stringify({restFrames:resting.stats.frames-before.stats.frames,restElapsedMs,focusFrames:awake.stats.frames-focus.stats.frames,physicalDevice:'NOT VERIFIED'}),contentType:'application/json'});
});

test('journal canvas foundation is continuous and short capture survives navigation',async({page},info)=>{
 await page.goto('/journal');
 const editor=page.getByLabel('日记正文');await expect(editor).toBeVisible();
 const foundation=await page.evaluate(()=>{
  const main=document.querySelector('main')!,rect=main.getBoundingClientRect();
  const grid=getComputedStyle(document.body,'::before');
  return {width:innerWidth,main:{x:rect.x,width:rect.width},gridVisible:grid.display!=='none'&&grid.content!=='none'&&grid.backgroundImage!=='none',overflow:document.documentElement.scrollWidth>innerWidth};
 });
 expect(foundation.main.x).toBeLessThan(1);expect(foundation.main.width).toBeGreaterThan(foundation.width-1);
 expect(foundation.gridVisible,'legacy presentation grid must not overlay journal reading').toBe(false);expect(foundation.overflow).toBe(false);
 const body='【自动化合成测试】今天记录中文、English 与 emoji 🌌🙂，这不是个人日记。';
 await editor.fill(body);await page.getByRole('button',{name:'保存记录',exact:true}).click();
 await expect(page.getByRole('status')).toContainText('已保存到本机');
 await page.getByRole('button',{name:'返回图谱 ↗',exact:true}).click();await expect(page).toHaveURL(/\/atlas/);
 await expect(page.getByRole('button',{name:'打开记录',exact:true})).toBeEnabled();
 await page.getByRole('button',{name:'打开记录',exact:true}).click();
 await page.getByRole('button').filter({hasText:body}).click();await expect(editor).toHaveValue(body);
 await info.attach('journal-foundation',{body:JSON.stringify({...foundation,realIME:'NOT VERIFIED'}),contentType:'application/json'});
});
