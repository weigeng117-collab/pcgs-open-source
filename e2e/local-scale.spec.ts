import {test,expect,type Page} from '@playwright/test';
import {readFile} from 'node:fs/promises';
import {generateMockGraph} from '../src/modules/data-retrieval/mock-graph';
const read=(page:Page)=>page.evaluate(()=>window.__ATLAS__?.read());
async function ready(page:Page){await expect.poll(async()=>{const s=(await read(page))?.state;return Boolean(s?.committed&&!s.pending&&!s.error);},{timeout:45000}).toBe(true);}

test('10k raw graph imports into user library, reopens, and exports complete backup',async({page},info)=>{
 test.setTimeout(180000);const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 const graph=generateMockGraph(10000,'pcgs-universe-v2');await page.goto('/atlas');await ready(page);
 const begin=Date.now();await page.getByLabel('导入知识文件').setInputFiles({name:'10000-raw-graph.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(graph))});
 await expect(page.getByRole('dialog')).toContainText('10000');await page.getByRole('button',{name:'合并到我的知识库'}).click();await expect(page.getByRole('dialog')).toHaveCount(0,{timeout:45000});await ready(page);
 await expect.poll(async()=>(await read(page))?.overview?.total,{timeout:45000}).toBe(10000);const importMs=Date.now()-begin;
 await expect(page.getByLabel('选择知识空间')).toHaveValue('user');
 await page.getByLabel('搜索节点').fill('模拟节点 9990');await page.getByLabel('搜索节点').press('Enter');await ready(page);
 await expect.poll(async()=>(await read(page))?.state?.committed?.context.intent.selectedNodeId).toBe('node-synthetic-09990');
 await page.waitForTimeout(800);await page.reload();await ready(page);await expect.poll(async()=>(await read(page))?.overview?.total).toBe(10000);
 await expect.poll(async()=>(await read(page))?.state?.committed?.context.intent.selectedNodeId).toBe('node-synthetic-09990');
 const pending=page.waitForEvent('download');await page.getByRole('button',{name:'导出备份'}).click();const download=await pending;await download.saveAs(info.outputPath('10k-user-backup.json'));
 const raw=await readFile(info.outputPath('10k-user-backup.json'),'utf8'),backup=JSON.parse(raw);
 expect(backup.graph.nodes).toHaveLength(10000);expect(backup.graph.edges).toHaveLength(graph.edges.length);expect(backup.graph.evidence).toEqual(graph.evidence);expect(backup.graph.episodes).toEqual(graph.episodes);
 await page.getByLabel('导入知识文件').setInputFiles(info.outputPath('10k-user-backup.json'));await expect(page.getByRole('dialog')).toContainText('备份摘要校验通过');await page.getByRole('button',{name:'关闭对话框',exact:true}).click();
 await page.screenshot({path:info.outputPath('10k-user-library.png')});expect(errors).toEqual([]);
 await info.attach('local-scale',{body:JSON.stringify({importMs,backupBytes:Buffer.byteLength(raw),nodes:backup.graph.nodes.length,edges:backup.graph.edges.length,evidence:backup.graph.evidence.length,state:await read(page)}),contentType:'application/json'});
});

// Heavy sampling is never part of ordinary verification.
test.skip(process.env.PCGS_PROFILE!=='1','Opt-in only: PCGS_PROFILE=1');
