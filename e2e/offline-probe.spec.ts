import {test,expect,chromium} from '@playwright/test';
import {execFileSync,spawn} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import https from 'node:https';
const url='/offline-check/index.html';
const probePort=Number(process.env.PCGS_PROBE_TEST_PORT||3113);
test.skip(({baseURL})=>baseURL!==`http://127.0.0.1:${probePort}`,'Use isolated offline-probe config; no real library test.');
test.beforeEach(async({page})=>{await page.goto(url);await expect(page.locator('#draft')).toBeEnabled();await expect(page.locator('#offline')).toContainText('离线页面已准备');});
test('offline new page restores saved text and new draft; no real library touched',async({page,context})=>{
 await page.locator('#draft').fill('合成事件 A：今天读书 🌱');await page.locator('#save').click();await expect(page.locator('#status')).toContainText('已保存到本机');
 await context.setOffline(true);await page.close();
 const cold=await context.newPage();await cold.goto(url);
 await expect(cold.locator('#saved')).toHaveText('合成事件 A：今天读书 🌱');
 await cold.locator('#draft').fill('离线的新草稿 B 🧭');await expect(cold.locator('#status')).toHaveText('草稿已保存');
 await cold.reload();await expect(cold.locator('#draft')).toHaveValue('离线的新草稿 B 🧭');
 expect(await cold.evaluate(async()=>(await indexedDB.databases()).map(db=>db.name))).toEqual(['pcgs-offline-probe-v1']);
 expect(await cold.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('IME Enter never submits; long mixed text and pagehide flush',async({page})=>{
 await page.locator('#draft').dispatchEvent('compositionstart');await page.locator('#draft').fill('合成中文 English 🌱\n'.repeat(1500));
 await page.locator('#draft').press('Enter');await expect(page.locator('#save')).toBeDisabled();await expect(page.locator('#saved')).toHaveText('尚无');
 await page.locator('#draft').dispatchEvent('compositionend');await expect(page.locator('#status')).toHaveText('草稿已保存');
 await page.locator('#draft').fill('pagehide 待写入文本');await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
 await expect(page.locator('#status')).toHaveText('草稿已保存');await page.reload();await expect(page.locator('#draft')).toHaveValue('pagehide 待写入文本');
});
test('cross-tab CAS preserves first writer and losing page input',async({page,context})=>{
 const other=await context.newPage();await other.goto(url);await expect(other.locator('#draft')).toBeEnabled();
 await page.locator('#draft').fill('第一页面');await expect(page.locator('#status')).toHaveText('草稿已保存');
 await other.locator('#draft').fill('第二页面未覆盖');await expect(other.locator('#status')).toContainText('另一页面已修改');await expect(other.locator('#draft')).toHaveValue('第二页面未覆盖');
 await page.reload();await expect(page.locator('#draft')).toHaveValue('第一页面');
});
test('backup restore is read back in independent DB and refuses overwrite',async({page},info)=>{
 await page.locator('#draft').fill('合成备份原文 🪴');await page.locator('#save').click();await expect(page.locator('#status')).toContainText('已保存到本机');
 const download=page.waitForEvent('download');await page.locator('#export').click();const file=await download;const path=info.outputPath('synthetic-backup.json');await file.saveAs(path);
 await page.locator('#draft').fill('源库后续草稿');await expect(page.locator('#status')).toHaveText('草稿已保存');
 await page.locator('#import').setInputFiles(path);await expect(page.locator('#backup')).toContainText('恢复读回一致');
 await page.locator('#import').setInputFiles(path);await expect(page.locator('#backup')).toContainText('恢复库已有内容');
 await page.goto(url+'?restore=1');await expect(page.locator('#draft')).toHaveValue('合成备份原文 🪴');await expect(page.locator('#saved')).toHaveText('合成备份原文 🪴');
 await page.goto(url);await expect(page.locator('#draft')).toHaveValue('源库后续草稿');
});
test('transaction failure retains previous persisted content and current input',async({page})=>{
 await page.locator('#draft').fill('已保存的旧文本');await expect(page.locator('#status')).toHaveText('草稿已保存');
 await page.evaluate(()=>{IDBObjectStore.prototype.put=function(){throw new DOMException('Synthetic quota failure','QuotaExceededError');};});
 await page.locator('#draft').fill('空间不足后的新输入');await expect(page.locator('#status')).toContainText('保存失败');await expect(page.locator('#draft')).toHaveValue('空间不足后的新输入');
 await page.reload();await expect(page.locator('#draft')).toHaveValue('已保存的旧文本');
});
test('browser process restart retains offline shell and draft',async({},info)=>{
 const profile=info.outputPath('temporary-profile');
 const options={channel:'chromium',viewport:info.project.use.viewport,baseURL:`http://127.0.0.1:${probePort}`};
 let persistent=await chromium.launchPersistentContext(profile,options);
 try {
  let tab=await persistent.newPage();await tab.goto(url);await expect(tab.locator('#offline')).toContainText('离线页面已准备');
  await tab.locator('#draft').fill('进程重启前的合成草稿');await expect(tab.locator('#status')).toHaveText('草稿已保存');
  await persistent.close();persistent=await chromium.launchPersistentContext(profile,options);await persistent.setOffline(true);
  tab=await persistent.newPage();await tab.goto(url);await expect(tab.locator('#draft')).toHaveValue('进程重启前的合成草稿');
  await tab.locator('#draft').fill('重启后离线继续写');await expect(tab.locator('#status')).toHaveText('草稿已保存');
  const cached=await tab.evaluate(async()=>{const keys=await caches.keys();return Promise.all(keys.map(async key=>(await (await caches.open(key)).keys()).map(request=>new URL(request.url).pathname)));});
  expect(cached.flat().sort()).toEqual(['app.mjs','index.html','manifest.webmanifest','store.mjs','style.css'].map(file=>'/offline-check/'+file).sort());
 } finally {await persistent.close();}
});
test('live server refuses writes and hostile origin',async({request})=>{
 expect((await request.post(url,{data:'synthetic'})).status()).toBe(405);
 expect((await request.get(url,{headers:{Origin:'https://evil.test'}})).status()).toBe(403);
 expect((await request.get('/api/sync')).status()).toBe(404);
});
test('loopback TLS verifies certificate; unknown trust is rejected',async({},info)=>{
 const dir=info.outputPath('temporary-tls');mkdirSync(dir,{recursive:true});
 const config=dir+'/openssl.cnf',key=dir+'/key.pem',cert=dir+'/cert.pem';
 writeFileSync(config,'[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=127.0.0.1\n[ext]\nsubjectAltName=IP:127.0.0.1\nbasicConstraints=critical,CA:TRUE\n');
 execFileSync('/usr/bin/openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-config',config,'-keyout',key,'-out',cert],{stdio:'pipe'});
 const origin=`https://127.0.0.1:${probePort+1}`;
 const server=spawn(process.execPath,['scripts/offline-probe-server.mjs','--port',String(probePort+1),'--cert',cert,'--key',key],{stdio:['ignore','pipe','pipe']});
 function get(ca?:Buffer){return new Promise<number|undefined>((resolve,reject)=>{https.get(origin+url,{ca},response=>{response.resume();response.on('end',()=>resolve(response.statusCode));}).on('error',reject);});}
 try {
  await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('TLS server startup timeout')),5000);server.stdout.once('data',()=>{clearTimeout(timer);resolve();});server.once('error',error=>{clearTimeout(timer);reject(error);});server.once('exit',()=>{clearTimeout(timer);reject(Error('TLS server exited'));});});
  await expect(get()).rejects.toThrow();expect(await get(readFileSync(cert))).toBe(200);
 } finally {if(server.exitCode===null){await new Promise<void>(resolve=>{server.once('exit',()=>resolve());server.kill();});}}
});
