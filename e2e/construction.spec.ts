import {expect,test} from '@playwright/test';
test('editing content preserves the live camera with newly validated source',async({page},info)=>{
  await page.goto('/atlas');
  await expect(page.getByRole('button',{name:'新建节点',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'新建节点',exact:true}).click();
  await page.getByLabel('节点标题',{exact:true}).fill('合成上下文测试');
  await page.getByLabel('节点正文').fill('修订前的合成原文。');
  await page.getByRole('button',{name:'保存到我的知识库'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>Boolean(window.__ATLAS__?.read().state?.committed&&!window.__ATLAS__?.read().state?.pending))).toBe(true);
  await page.getByRole('button',{name:'拉近',exact:true}).click();
  const before=await page.evaluate(()=>window.__ATLAS__!.read());
  await page.getByRole('button',{name:'编辑节点',exact:true}).click();
  await page.getByLabel('节点正文').fill('修订后的合成原文。');
  await page.getByRole('button',{name:'保存到我的知识库'}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>{const s=window.__ATLAS__?.read();return Boolean(s?.state?.committed&&!s.state.pending&&s.state.committed.projection.graph.nodes.some(n=>n.summary==='修订后的合成原文。'));})).toBe(true);
  const after=await page.evaluate(()=>window.__ATLAS__!.read());
  expect(after.camera).toEqual(before.camera);
  expect(after.state!.committed!.context.intent.selectedNodeId).toBe(before.state!.committed!.context.intent.selectedNodeId);
  expect(after.state!.committed!.projection.identity.source.contentDigest).not.toBe(before.state!.committed!.projection.identity.source.contentDigest);
  expect(after.state!.backDepth).toBe(0);
  await expect(page.getByText(/保留视角；修改前的返回历史已结束/)).toBeVisible();
  await page.screenshot({path:info.outputPath('edited-context.png')});
});
test('camera progress retains resources and newer selection wins',async({page},info)=>{
  const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/atlas');
  const search=page.getByRole('combobox',{name:'搜索节点'});
  await expect(search).toBeEnabled();
  await search.fill('英语');await search.press('Enter');
  await expect.poll(()=>page.evaluate(()=>{const r=window.__ATLAS__?.read();return !r?.state?.pending&&r?.state?.committed?.context.intent.selectedNodeId;})).toBe('node-english');
  await page.getByRole('button',{name:'进入空间',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>Boolean(window.__ATLAS__?.read().state?.pending))).toBe(false);
  await search.fill('英语');await search.press('Enter');
  await expect.poll(()=>page.evaluate(()=>{const r=window.__ATLAS__?.read();return !r?.state?.pending&&r?.state?.committed?.context.intent.selectedNodeId;})).toBe('node-english');
  await page.screenshot({path:info.outputPath('before-approach.png')});
  const before=await page.evaluate(()=>window.__ATLAS__!.read());
  await page.evaluate(()=>{
    const w=window as typeof window&{__constructionSamples?:unknown[];__constructionTimer?:ReturnType<typeof setInterval>};
    w.__constructionSamples=[];w.__constructionTimer=setInterval(()=>{const s=window.__ATLAS__!.read();w.__constructionSamples!.push({time:performance.now(),pending:s.state?.pending?.stage,preview:Boolean(s.state?.pending?.previewCamera),generation:s.state?.committed?.generation,builds:s.resourceBuilds,disposals:s.resourceDisposals});},16);
  });
  await page.getByRole('button',{name:'靠近此节点'}).click();
  await expect.poll(()=>page.evaluate(()=>{const s=window.__ATLAS__!.read();return s.state?.pending?0:s.state?.committed?.generation??0;})).toBeGreaterThan(before.state!.committed!.generation);
  const samples=await page.evaluate(()=>{const w=window as typeof window&{__constructionSamples?:{time:number;preview:boolean;generation:number;builds:Record<string,number>}[];__constructionTimer?:ReturnType<typeof setInterval>};clearInterval(w.__constructionTimer);return w.__constructionSamples!;});
  const committedFrames=await page.evaluate(()=>window.__ATLAS__!.read().stats.frames);
  await expect.poll(()=>page.evaluate(()=>window.__ATLAS__!.read().stats.frames)).toBeGreaterThan(committedFrames+1);
  const after=await page.evaluate(()=>window.__ATLAS__!.read());
  await info.attach('exact-allocation-before-after',{body:JSON.stringify({before:before.allocations,after:after.allocations,delta:Object.fromEntries(Object.keys(before.allocations).map(k=>[k,after.allocations[k as keyof typeof after.allocations]-before.allocations[k as keyof typeof before.allocations]]))},null,2),contentType:'application/json'});
  expect(after.state!.committed!.context.committedLayout.canonical.positions).toEqual(before.state!.committed!.context.committedLayout.canonical.positions);
  expect(after.allocations).toEqual(before.allocations);
  const previews=samples.filter(s=>s.preview&&s.generation===before.state!.committed!.generation);
  await info.attach('resource-allocation-samples',{body:JSON.stringify({before:before.resourceBuilds,samples},null,2),contentType:'application/json'});
  expect(previews.length).toBeGreaterThan(2);
  for(const sample of previews)expect(sample.builds).toEqual(before.resourceBuilds);
  await page.screenshot({path:info.outputPath('after-approach.png')});
  await page.getByRole('button',{name:'进入空间',exact:true}).click();
  await search.fill('财务');await search.press('Enter');
  await search.fill('英语');await search.press('Enter');
  await expect.poll(()=>page.evaluate(()=>{const s=window.__ATLAS__!.read();return !s.state?.pending&&s.state?.committed?.context.intent.selectedNodeId;})).toBe('node-english');
  await expect(page.getByTestId('atlas-inspector')).toContainText('英语');
  expect(errors).toEqual([]);
});
test('reading layout remains usable across the four requested viewport sizes',async({page},info)=>{
 test.skip(info.project.name!=='desktop','One explicit viewport matrix, not four physical devices.');
 await page.goto('/atlas');await expect(page.getByLabel('搜索节点')).toBeEnabled();await page.getByLabel('搜索节点').fill('航海英语');await page.getByLabel('搜索节点').press('Enter');await expect(page.getByTestId('atlas-inspector')).toContainText('航海英语');await page.getByRole('button',{name:'展开原始依据'}).click();const layouts=[];
 for(const [width,height] of [[390,844],[652,734],[1440,900],[1920,1080]]){await page.setViewportSize({width:width!,height:height!});await page.getByRole('button',{name:'重新取景',exact:true}).click();await expect(page.getByRole('heading',{name:'关于航海英语的记录',exact:true})).toBeInViewport();await page.screenshot({path:info.outputPath(`reading-${width}x${height}.png`)});const measurement=await page.evaluate(()=>{const scene=document.querySelector('[data-testid="atlas-world"]')!.getBoundingClientRect(),inspector=document.querySelector('[data-testid="atlas-inspector"]')!.getBoundingClientRect();return {width:innerWidth,height:innerHeight,overflow:document.documentElement.scrollWidth>innerWidth,scene:{width:scene.width,height:scene.height},inspector:{width:inspector.width,height:inspector.height}};});expect(measurement.overflow).toBe(false);expect(measurement.scene.height).toBeGreaterThan(100);expect(measurement.inspector.height).toBeGreaterThan(200);layouts.push(measurement);}
 await info.attach('viewport-matrix',{body:JSON.stringify({layouts,physicalDevices:'NOT_RUN',actualBrowserZoom200:'NOT_RUN'}),contentType:'application/json'});
});

test('Focus Set and real curves fit the actual canvas beside the inspector and reading sheet',async({page},info)=>{
 const {PerspectiveCamera,Vector3}=await import('three');
 const {energyCurve,NEBULA_BOW}=await import('../src/modules/rendering/atlas/energy');
 await page.goto('/atlas');await expect(page.getByLabel('搜索节点')).toBeEnabled();await page.getByLabel('搜索节点').fill('英语');await page.getByLabel('搜索节点').press('Enter');
 await expect.poll(()=>page.evaluate(()=>{const s=window.__ATLAS__!.read().state;return !s?.pending&&s?.committed?.context.intent.selectedNodeId;})).toBe('node-english');
 const samples=[];
 for(const reading of [false,true]){
  if(reading)await page.getByRole('button',{name:'展开原始依据',exact:true}).click();
  await expect.poll(()=>page.getByTestId('atlas-world').evaluate(el=>{const canvas=el.querySelector('canvas')!.getBoundingClientRect(),host=el.getBoundingClientRect();return Math.abs(canvas.height-host.height)+Math.abs(canvas.width-host.width);})).toBeLessThan(1);
  await page.getByRole('button',{name:'重新取景',exact:true}).click();
  const measured=await page.evaluate(()=>{const s=window.__ATLAS__!.read(),canvas=document.querySelector('[data-testid="atlas-world"] canvas')!.getBoundingClientRect(),panel=document.querySelector('[data-testid="atlas-inspector"]')!.getBoundingClientRect();return {s,canvas:{x:canvas.x,y:canvas.y,width:canvas.width,height:canvas.height},panel:{x:panel.x,y:panel.y,width:panel.width,height:panel.height}};});
  const {s,canvas,panel}=measured,frame=s.state!.committed!,intent=frame.context.intent;
  const ids=new Set([intent.selectedNodeId,intent.focusNodeId,...intent.contextLandmarkIds]);
  for(const bridge of frame.projection.graph.bridges){const e=frame.projection.graph.edges.find(e=>e.id===bridge.edgeId)!;ids.add(e.sourceId);ids.add(e.targetId);}
  const positions=frame.context.committedLayout.canonical.positions;
  const points=[...ids].flatMap(id=>id&&positions[id]?[positions[id]!]:[]);
  for(const e of frame.projection.graph.edges)if(ids.has(e.sourceId)&&ids.has(e.targetId)&&positions[e.sourceId]&&positions[e.targetId])points.push(...energyCurve(positions[e.sourceId]!,positions[e.targetId]!,e.id,NEBULA_BOW).getPoints(256));
  expect(points.length).toBeGreaterThan(2);
  const c=new PerspectiveCamera(46,canvas.width/canvas.height,.1,10000);c.position.copy(s.camera.position);c.up.copy(s.camera.up);c.lookAt(new Vector3().copy(s.camera.target));c.updateMatrixWorld();
  for(const p of points){const v=new Vector3().copy(p);expect(v.clone().applyMatrix4(c.matrixWorldInverse).z).toBeLessThan(0);v.project(c);expect(Math.abs(v.x)).toBeLessThan(.73);expect(Math.abs(v.y)).toBeLessThan(1);const x=canvas.x+(v.x+1)*canvas.width/2,y=canvas.y+(1-v.y)*canvas.height/2;expect(x>=panel.x&&x<=panel.x+panel.width&&y>=panel.y&&y<=panel.y+panel.height).toBe(false);}
  samples.push({reading,canvas,panel,checkedPoints:points.length,camera:s.camera});
 }
 await info.attach('effective-viewport-focus-fit',{body:JSON.stringify({samples,physicalDevice:'NOT VERIFIED'}),contentType:'application/json'});
});
