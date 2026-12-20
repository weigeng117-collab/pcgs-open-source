import {DATABASES, openStore, read, write, parseBackup} from './store.mjs';
const $ = id => document.getElementById(id);
const restore = new URL(location.href).searchParams.get('restore') === '1';
let db, state, timer, composing = false, blocked = false, queue = Promise.resolve();
$('origin').textContent = `${location.origin} · ${restore ? '独立恢复库' : '合成测试库'}。浏览器与主屏幕入口的存储须分别验证。`;
function failure(error) {
  blocked = true;
  $('status').textContent = `保存失败：${error.message} 当前输入仍在页面内，请导出备份。`;
}
function flush(commit = false) {
  clearTimeout(timer);
  if (!db || !state || blocked || (commit && composing)) return queue;
  const draft = $('draft').value;
  queue = queue.then(async () => {
    if (blocked) return;
    const patch = commit ? {draft, saved: draft} : {draft};
    if (Object.entries(patch).every(([key, value]) => state[key] === value)) return;
    state = await write(db, state.revision, patch);
    $('saved').textContent = state.saved || '尚无';
    if ($('draft').value === draft) $('status').textContent = commit ? '已保存到本机（合成测试）' : '草稿已保存';
  }).catch(failure);
  return queue;
}
async function storageStatus() {
  const estimate = await navigator.storage?.estimate?.();
  const persisted = await navigator.storage?.persisted?.();
  $('storage').textContent = `本机存储：${persisted ? '已获持久存储授权' : '可能被系统回收'}；当前 origin 使用约 ${Math.round((estimate?.usage || 0) / 1024)} KiB。`;
}
$('draft').addEventListener('input', () => {
  if (!blocked) $('status').textContent = '正在保存草稿…';
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), 250);
});
$('draft').addEventListener('compositionstart', () => {composing = true; $('save').disabled = true;});
$('draft').addEventListener('compositionend', () => {composing = false; $('save').disabled = false; void flush();});
$('save').addEventListener('click', () => void flush(true));
// Best effort only. Autosave does not depend on these lifecycle events firing.
window.addEventListener('pagehide', () => void flush());
document.addEventListener('visibilitychange', () => {if (document.hidden) void flush();});
$('reload').addEventListener('click', async () => {
  if (!db) return;
  if (!window.confirm('重新读取会替换当前未保存输入。请先导出备份。继续？')) return;
  await queue;
  try {state = await read(db); blocked = false; $('draft').value = state.draft; $('saved').textContent = state.saved || '尚无'; $('status').textContent = '已读取本机版本';} catch (error) {failure(error);}
});
$('persist').addEventListener('click', async () => {
  try {await navigator.storage?.persist?.(); await storageStatus();} catch { $('storage').textContent = '持久存储申请失败；请单独备份。'; }
});
$('export').addEventListener('click', async () => {
  await flush();
  if (!state) return;
  const blob = new Blob([JSON.stringify({kind: 'pcgs-synthetic-offline', schema: 1, draft: $('draft').value, saved: state.saved})], {type: 'application/json'});
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = 'pcgs-synthetic-offline.json'; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  $('backup').textContent = '已生成测试备份；请确认文件已保存。包含当前页面输入。';
});
$('import').addEventListener('change', async event => {
  let target;
  try {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 300000) throw Error('测试备份过大');
    const patch = parseBackup(await file.text());
    target = await openStore(DATABASES[1]);
    const current = await read(target);
    if (current.revision !== 0) throw Error('恢复库已有内容；不覆盖。请先导出并在浏览器中单独管理该测试库。');
    await write(target, 0, patch);
    const verified = await read(target);
    if (verified.draft !== patch.draft || verified.saved !== patch.saved) throw Error('恢复读回不一致');
    $('backup').textContent = '恢复读回一致。原测试库未改变，请打开独立恢复库检查。';
  } catch (error) {$('backup').textContent = `导入失败：${error.message}`;}
  finally {target?.close(); event.target.value = '';}
});
try {
  db = await openStore(DATABASES[restore ? 1 : 0]); state = await read(db);
  $('draft').value = state.draft; $('saved').textContent = state.saved || '尚无';
  $('draft').disabled = false; $('save').disabled = false; $('status').textContent = '已读取本机草稿';
} catch (error) {failure(error);}
try {await storageStatus();} catch {$('storage').textContent = '无法估算存储；请备份。';}
try {
  if (!isSecureContext || !('serviceWorker' in navigator)) throw Error('需要可信 HTTPS；本机 localhost 仅供开发');
  await navigator.serviceWorker.register('./sw.js', {scope: './'});
  await navigator.serviceWorker.ready;
  $('offline').textContent = '离线页面已准备 · 仍须实际断网重开验证';
} catch (error) {$('offline').textContent = `离线准备失败：${error.message}`;}
