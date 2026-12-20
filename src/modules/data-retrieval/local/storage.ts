import {LibrarySchema,emptyLibrary,validateGraph,validateView,type Library,type SavedView} from './model';
const DB_NAME='pcgs-local-library',STORE='workspace';
// IDB open requests cannot be cancelled. A blocked request at the queue head
// must reject every local waiter, otherwise later callers never see onblocked.
let blockedOpen:Error|null=null;
const openWaiters=new Set<(error:Error)=>void>();
export class StorageConflict extends Error{constructor(){super('另一个标签页已更新知识库。请重新载入后再操作，当前更改未覆盖原库。');}}
export function openLibrary():Promise<IDBDatabase>{return new Promise((resolve,reject)=>{
 if(typeof indexedDB==='undefined'){reject(Error('浏览器不支持本地存储；请使用支持IndexedDB的浏览器'));return;}
 if(blockedOpen){reject(blockedOpen);return;}
 let failed=false;const fail=(error:Error)=>{failed=true;openWaiters.delete(fail);reject(error);};
 let request:IDBOpenDBRequest;try{request=indexedDB.open(DB_NAME,2);}catch(error){reject(error);return;}openWaiters.add(fail);
 request.onupgradeneeded=()=>{for(const name of [STORE,'journalEntries','journalVersions','journalDrafts'])if(!request.result.objectStoreNames.contains(name))request.result.createObjectStore(name);};
 request.onsuccess=()=>{const db=request.result;openWaiters.delete(fail);blockedOpen=null;if(failed){db.close();return;}db.onversionchange=()=>db.close();resolve(db);};request.onerror=()=>fail(request.error??Error('无法打开本地知识库'));request.onblocked=()=>{blockedOpen=Error('数据库升级被旧标签页占用，请关闭其他标签页重试');for(const waiter of [...openWaiters])waiter(blockedOpen);};
});}
export async function loadLibrary():Promise<Library>{
 const db=await openLibrary();try{const raw=await new Promise<{library:unknown;view:unknown}>((resolve,reject)=>{const tx=db.transaction(STORE,'readonly'),store=tx.objectStore(STORE),lib=store.get('library'),view=store.get('view');tx.oncomplete=()=>resolve({library:lib.result,view:view.result});tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
 if(raw.library===undefined)return emptyLibrary();
 const parsed=LibrarySchema.parse(raw.library);await validateGraph(parsed.graph);
 if(raw.view&&typeof raw.view==='object'&&'revision' in raw.view&&raw.view.revision===parsed.revision&&'view' in raw.view)parsed.view=LibrarySchema.shape.view.parse(raw.view.view);
 validateView(parsed.view,parsed.graph);return parsed;
 }finally{db.close();}
}
export async function saveLibrary(candidate:Library,expectedRevision:number):Promise<void>{
 const next=LibrarySchema.parse(candidate);await validateGraph(next.graph);validateView(next.view,next.graph);if(next.revision!==expectedRevision+1)throw Error('写入版本不连续');
 const db=await openLibrary();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),read=store.get('library');let reason:Error|null=null;
 read.onsuccess=()=>{const actual=read.result as Library|undefined;if((actual?.revision??0)!==expectedRevision){reason=new StorageConflict();tx.abort();return;}try{store.put(next,'library');store.delete('view');}catch(e){reason=e instanceof Error?e:Error(String(e));tx.abort();}};
 tx.oncomplete=()=>resolve();tx.onabort=()=>reject(reason??tx.error??Error('写入未完成；旧数据已保留'));tx.onerror=()=>{reason=tx.error??Error('存储写入失败');};});
 }catch(error){if(error instanceof DOMException&&error.name==='QuotaExceededError')throw Error('本地存储空间不足；原库未改变。请先导出备份并释放空间。');throw error;}finally{db.close();}
}
export async function saveView(view:SavedView,revision:number):Promise<void>{const db=await openLibrary();try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite'),store=tx.objectStore(STORE),read=store.get('library');read.onsuccess=()=>{if(read.result&&read.result.revision===revision){try{store.put({revision,view:validateView(view,read.result.graph)},'view');}catch{tx.abort();}}};tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error??Error('视图保存失败'));});}finally{db.close();}}
