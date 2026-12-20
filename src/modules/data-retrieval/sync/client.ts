import {orderOperations,type CompactOperation} from './order';
import {EpisodeSchema,type Episode} from '@/contracts';
import {canonicalJson} from '@/modules/graph-core/m3/json';
import {openLibrary} from '../local/storage';
import {LibrarySchema,rebaseView} from '../local/model';
import {EntrySchema,byteSize,JOURNAL_LIMIT,purgeJournalSource,type JournalEntry,type JournalDraft} from '../journal/model';
import {syncReq as req,deviceId,queueOperation,queueState} from './outbox';
import {effectiveParents,heads,versionHeads,stateFor,validateSnapshot,type Operation,type RecordState} from './protocol';
export type Credentials={deviceId:string;token:string;owner:boolean};
async function tx<T>(names:string[],mode:IDBTransactionMode,work:(t:IDBTransaction)=>Promise<T>){const db=await openLibrary();try{return await new Promise<T>((resolve,reject)=>{const t=db.transaction(names,mode);let result:T,reason:unknown;t.oncomplete=()=>resolve(result);t.onabort=()=>reject(reason??t.error);void work(t).then(v=>{result=v;},e=>{reason=e;t.abort();});});}finally{db.close();}}
export async function credentials(){return tx(['workspace'],'readonly',async t=>await req(t.objectStore('workspace').get('sync-credentials')) as Credentials|undefined);}
export async function deviceRequest(body:unknown,auth?:Credentials,signal?:AbortSignal){const c=auth??await credentials(),response=await fetch('/api/device',{method:'POST',headers:{'Content-Type':'application/json',...(c?{Authorization:`Bearer ${c.token}`}:{})},body:JSON.stringify(body),signal:signal??AbortSignal.timeout(30000),cache:'no-store'});const value=await response.json() as Record<string,unknown>;if(!response.ok)throw Error(typeof value.error==='string'?value.error:'Mac 连接失败');return value;}
export async function pairDevice(code:string,label:string){const id=await tx(['workspace'],'readwrite',deviceId);const result=await deviceRequest({action:'pair',code,deviceId:id,label},undefined);if(result.deviceId!==id||typeof result.token!=='string'||typeof result.owner!=='boolean')throw Error('配对响应无效');await tx(['workspace'],'readwrite',async t=>{await req(t.objectStore('workspace').put(result,'sync-credentials'));await req(t.objectStore('workspace').put(0,'sync-cursor'));});await enqueueExisting();return result as Credentials;}
export async function enqueueExisting(){await tx(['workspace','journalEntries','journalVersions'],'readwrite',async t=>{const s=t.objectStore('workspace'),id=await deviceId(t);if(await req(s.get('sync-initialized')))return;const entries=await req(t.objectStore('journalEntries').getAll()) as JournalEntry[],versions=await req(t.objectStore('journalVersions').getAll()) as Episode[];
 for(const e of entries){const all=versions.filter(v=>v.metadata.journalEntryId===e.id);for(const v of all)await queueOperation(t,{kind:'revision',opId:crypto.randomUUID(),deviceId:id,entryId:e.id,entry:{...e,latestEpisodeId:v.id},episode:v,parents:effectiveParents(v,all)});if(e.status&&e.status!=='active')await queueState(t,e.id,'status',e.status);if(await req(s.get(`sync-ai-allowed:${e.id}`))===false)await queueState(t,e.id,'permission',false);}
 for(const key of await req(s.getAllKeys()))if(typeof key==='string'&&key.startsWith('journal-deleted:'))await queueOperation(t,{kind:'delete',opId:crypto.randomUUID(),deviceId:id,entryId:key.slice(16)});await req(s.put(true,'sync-initialized'));});}
export async function syncDetails(){return tx(['workspace','journalVersions'],'readonly',async t=>{const s=t.objectStore('workspace'),keys=await req(s.getAllKeys()),versions=await req(t.objectStore('journalVersions').getAll()) as Episode[],pending=keys.filter(k=>typeof k==='string'&&k.startsWith('sync-outbox:')).length;return {pending,lastSuccess:await req(s.get('sync-last-success')) as string|undefined,error:await req(s.get('sync-error')) as string|undefined,states:(await Promise.all(keys.filter(k=>typeof k==='string'&&k.startsWith('sync-state:')).map(k=>req(s.get(k)))) as RecordState[]).map(r=>({...r,versions:versions.filter(v=>v.metadata.journalEntryId===r.entry.id)}))};});}
export async function allowExtraction(entryId:string,allow:boolean){await tx(['workspace','journalEntries'],'readwrite',async t=>{if(!await req(t.objectStore('journalEntries').get(entryId)))throw Error('记录已不存在');await queueState(t,entryId,'permission',allow);});}
async function compactOutbox(t:IDBTransaction){
 const s=t.objectStore('workspace');
 const compact=await req(s.getAll(IDBKeyRange.bound('sync-outbox:','sync-outbox:\uffff'))) as CompactOperation[];
 return {ops:orderOperations(compact),cursor:Number(await req(s.get('sync-cursor'))??0)};
}
async function hydrateOperation(t:IDBTransaction,raw:CompactOperation):Promise<Operation>{
 if(raw.kind!=='revision')return raw;
 const episode=await req(t.objectStore('journalVersions').get(raw.episode));
 if(!episode)throw Error('待同步正文缺失，未发送损坏操作');
 return {...raw,episode:EpisodeSchema.parse(episode)};
}
export async function outbox(){return tx(['workspace','journalVersions'],'readonly',async t=>{
 const pending=await compactOutbox(t),ops:Operation[]=[];for(const raw of pending.ops)ops.push(await hydrateOperation(t,raw));return {ops,cursor:pending.cursor};
});}
// Sort compact references first, then read only the bodies this HTTP batch can send.
// An N-record sync must not rehydrate N + (N-50) + ... bodies across rounds.
async function nextBatch(){return tx(['workspace','journalVersions'],'readonly',async t=>{
 const {ops,cursor}=await compactOutbox(t),batch:Operation[]=[];let bytes=0;
 for(const raw of ops){if(batch.length===50)break;const op=await hydrateOperation(t,raw),n=byteSize(op);if(batch.length&&bytes+n>1800000)break;batch.push(op);bytes+=n;}
 return {batch,cursor,total:ops.length};
});}
export async function applySnapshot(raw:unknown){const snapshot=await validateSnapshot(raw);await tx(['workspace','journalEntries','journalVersions','journalDrafts'],'readwrite',async t=>{const s=t.objectStore('workspace'),entries=t.objectStore('journalEntries'),versions=t.objectStore('journalVersions'),drafts=t.objectStore('journalDrafts'),localVersions=await req(versions.getAll()) as Episode[],deleted=new Set(snapshot.deletedEntryIds);if(snapshot.cursor<Number(await req(s.get('sync-cursor'))??0))throw Error('较旧的同步结果已丢弃，请重新同步');
 const keys=await req(s.getAllKeys()),values=await req(s.getAll()),workspace=new Map(keys.map((k,i)=>[k,values[i]])),allDrafts=await req(drafts.getAll()) as JournalDraft[],pendingByEntry=new Map<string,CompactOperation[]>(),versionsByEntry=new Map<string,Episode[]>();
 for(const v of localVersions){const id=String(v.metadata.journalEntryId);versionsByEntry.set(id,[...(versionsByEntry.get(id)??[]),v]);}
 for(const [k,value] of workspace){if(typeof k!=='string')continue;if(k.startsWith('journal-deleted:'))deleted.add(k.slice(16));if(k.startsWith('sync-outbox:')){const op=value as CompactOperation;if(!snapshot.ack.includes(op.opId))pendingByEntry.set(op.entryId,[...(pendingByEntry.get(op.entryId)??[]),op]);}}
 for(const id of deleted){await req(entries.delete(id));for(const v of versionsByEntry.get(id)??[])await req(versions.delete(v.id));for(const d of allDrafts)if((d.entryId??`journal-${d.id}`)===id)await req(drafts.delete(d.id));await req(s.put(true,`journal-deleted:${id}`));await req(s.delete(`sync-state:${id}`));await req(s.put(false,`sync-ai-allowed:${id}`));for(const op of pendingByEntry.get(id)??[])if(op.kind!=='delete')await req(s.delete(`sync-outbox:${op.opId}`));}
 for(const remote of snapshot.records){if(deleted.has(remote.entry.id))continue;const old=await req(entries.get(remote.entry.id)) as JournalEntry|undefined,all=new Map((versionsByEntry.get(remote.entry.id)??[]).map(v=>[v.id,v]));for(const v of remote.versions){const prior=all.get(v.id);if(prior&&canonicalJson(prior)!==canonicalJson(v))throw Error('同步不可变原文冲突，未覆盖本机');all.set(v.id,v);await req(versions.put(v,v.id));}
  const pending=pendingByEntry.get(remote.entry.id)??[];
  const statusOps=[...new Map([...remote.statusOps,...pending.filter(o=>o.kind==='status') as RecordState['statusOps']].map(o=>[o.opId,o])).values()],permissionOps=[...new Map([...remote.permissionOps,...pending.filter(o=>o.kind==='permission') as RecordState['permissionOps']].map(o=>[o.opId,o])).values()];
  const union=[...all.values()],hs=versionHeads(union),pendingHeaders=pending.filter(o=>o.kind==='revision').map(o=>o.entry);
  const localHeader=pendingHeaders.find(e=>e.latestEpisodeId===old?.latestEpisodeId)??old;
  // Keep the local concurrent head; when both devices select the same body, accept its
  // canonical header. Never attach the remote date to a different pending local body.
  const preferred=old&&old.latestEpisodeId!==remote.entry.latestEpisodeId?[localHeader,remote.entry,...pendingHeaders]:[remote.entry,localHeader,...pendingHeaders];
  const header=preferred.find(e=>e&&hs.includes(e.latestEpisodeId));if(!header)throw Error('同步正文头的日期来源缺失，原库保留');
  const entry={...remote.entry,latestEpisodeId:header.latestEpisodeId,dateKey:header.dateKey,timezone:header.timezone,revision:old?Math.max(old.revision,remote.entry.revision)+(old.latestEpisodeId!==remote.entry.latestEpisodeId?1:0):remote.entry.revision};
  const state=stateFor(entry,union,statusOps,permissionOps);await req(entries.put(EntrySchema.parse(state.entry),state.entry.id));await req(s.put({...state,versions:[]},`sync-state:${state.entry.id}`));await req(s.put(heads(state.statusOps).map(o=>o.opId),`sync-status-heads:${state.entry.id}`));await req(s.put(heads(state.permissionOps).map(o=>o.opId),`sync-permission-heads:${state.entry.id}`));await req(s.put(state.allowAI,`sync-ai-allowed:${state.entry.id}`));
 }
 if(deleted.size){for(const [k,value] of workspace)if(typeof k==='string'&&k.startsWith('ai-result:')&&(value as {entryIds?:string[]})?.entryIds?.some(id=>deleted.has(id)))await req(s.delete(k));const raw=await req(s.get('library'));if(raw){const lib=LibrarySchema.parse(raw);let graph=lib.graph;for(const id of deleted)graph=purgeJournalSource(graph,id);if(graph!==lib.graph){const saved=workspace.get('view');await req(s.put({...lib,graph,view:rebaseView(saved?.revision===lib.revision?saved.view:lib.view,graph),revision:lib.revision+1,undo:lib.undo.map(h=>({...h,graph:[...deleted].reduce((g,id)=>purgeJournalSource(g,id),h.graph)})),redo:lib.redo.map(h=>({...h,graph:[...deleted].reduce((g,id)=>purgeJournalSource(g,id),h.graph)}))},'library'));await req(s.delete('view'));}}}
 const bytes=[...await req(entries.getAll()),...await req(versions.getAll()),...await req(drafts.getAll())].reduce((sum:number,x)=>sum+byteSize(x),0);if(bytes>JOURNAL_LIMIT-256*1024)throw Error('本机容量不足，未确认本轮同步；原库保留');await req(s.put(bytes,'journal-bytes'));await req(s.put(Number(await req(s.get('journal-epoch'))??0)+1,'journal-epoch'));for(const id of snapshot.ack)await req(s.delete(`sync-outbox:${id}`));await req(s.put(snapshot.cursor,'sync-cursor'));await req(s.put(new Date().toISOString(),'sync-last-success'));await req(s.delete('sync-error'));
 });const c=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('pcgs-journal'):null;c?.postMessage({kind:'synchronized',deletedEntryIds:snapshot.deletedEntryIds});c?.close();return snapshot;}
let running=false;
export async function synchronize(signal?:AbortSignal){if(running)throw Error('当前页面正在同步');running=true;try{if(!await credentials())throw Error('请先配对自己的 Mac');await enqueueExisting();let rounds=0;for(;;){const {batch,cursor,total}=await nextBatch();const response=await deviceRequest({action:'exchange',cursor,operations:batch},undefined,signal);const result=await applySnapshot(response);if(!batch.length||batch.length===total&&result.ack.length===batch.length)break;if(!result.ack.length)throw Error('依赖版本尚未到达 Mac，待同步操作已保留');if(++rounds>=500)throw Error('本轮同步达到上限，请稍后继续');}return await syncDetails();}catch(e){await tx(['workspace'],'readwrite',async t=>{await req(t.objectStore('workspace').put(e instanceof Error?e.message:'同步失败','sync-error'));});throw e;}finally{running=false;}}
