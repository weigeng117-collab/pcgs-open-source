// Private synthetic database only; never open pcgs-local-library.
export const DATABASES = ['pcgs-offline-probe-v1', 'pcgs-offline-probe-restore-v1'];
export const empty = () => ({revision: 0, draft: '', saved: ''});
export function parseBackup(raw) {
  if (typeof raw !== 'string' || raw.length > 300000) throw Error('测试备份过大');
  const value = JSON.parse(raw);
  if (value?.kind !== 'pcgs-synthetic-offline' || value.schema !== 1 ||
      ![value.draft, value.saved].every(v => typeof v === 'string' && v.length <= 65536)) {
    throw Error('不是兼容的合成测试备份');
  }
  return {draft: value.draft, saved: value.saved};
}
export function openStore(name) {
  if (!DATABASES.includes(name)) return Promise.reject(Error('禁止访问非测试库'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('text');
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error('存储被其他页面占用'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}
export function read(db) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('text', 'readonly');
    const request = tx.objectStore('text').get('current');
    tx.oncomplete = () => resolve(request.result || empty());
    tx.onabort = () => reject(tx.error || Error('读取失败'));
  });
}
export function write(db, expectedRevision, patch) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('text', 'readwrite');
    const store = tx.objectStore('text');
    const request = store.get('current');
    let result, conflict;
    request.onsuccess = () => {
      const current = request.result || empty();
      if (current.revision !== expectedRevision) {
        conflict = Error('另一页面已修改。请先导出当前文本，再重新读取本机版本。');
        tx.abort(); return;
      }
      result = {...current, ...patch, revision: current.revision + 1};
      try {store.put(result, 'current');} catch (error) {conflict = error; tx.abort();}
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(conflict || tx.error || Error('保存失败'));
  });
}
