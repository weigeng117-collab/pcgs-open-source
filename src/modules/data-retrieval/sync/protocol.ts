import {z} from 'zod';
import {EpisodeSchema,type Episode} from '@/contracts';
import {canonicalJson,sha256} from '@/modules/graph-core/m3/json';
import {EntrySchema,type JournalEntry} from '../journal/model';
const id=z.string().min(1).max(240);
const base={opId:id,deviceId:id,entryId:id};
export const OperationSchema=z.discriminatedUnion('kind',[
 z.object({...base,kind:z.literal('revision'),entry:EntrySchema,episode:EpisodeSchema,parents:z.array(id).max(20)}).strict(),
 z.object({...base,kind:z.literal('status'),value:z.enum(['active','archive','trash']),parents:z.array(id).max(20)}).strict(),
 z.object({...base,kind:z.literal('permission'),value:z.boolean(),parents:z.array(id).max(20)}).strict(),
 z.object({...base,kind:z.literal('delete')}).strict(),
]);
export type Operation=z.infer<typeof OperationSchema>;
export type RecordState={entry:JournalEntry;versions:Episode[];heads:string[];statusOps:Extract<Operation,{kind:'status'}>[];permissionOps:Extract<Operation,{kind:'permission'}>[];allowAI:boolean};
export type SyncSnapshot={cursor:number;records:RecordState[];deletedEntryIds:string[];ack:string[]};
export const SnapshotSchema=z.object({cursor:z.number().int().nonnegative(),records:z.array(z.object({entry:EntrySchema,versions:z.array(EpisodeSchema),heads:z.array(id),statusOps:z.array(OperationSchema),permissionOps:z.array(OperationSchema),allowAI:z.boolean()}).strict()),deletedEntryIds:z.array(id),ack:z.array(id)}).strict();
function assertDag(items:{id:string;parents:string[]}[]){const keys=new Set(items.map(i=>i.id));if(keys.size!==items.length)throw Error('同步依赖身份重复');const counts=new Map<string,number>(),children=new Map<string,string[]>();for(const i of items){if(new Set(i.parents).size!==i.parents.length||i.parents.some(p=>!keys.has(p)))throw Error('同步父版本缺失或重复');counts.set(i.id,i.parents.length);for(const p of i.parents)children.set(p,[...(children.get(p)??[]),i.id]);}const ready=items.filter(i=>!i.parents.length).map(i=>i.id);for(let n=0;n<ready.length;n++)for(const id of children.get(ready[n]!)??[]){const c=counts.get(id)!-1;counts.set(id,c);if(c===0)ready.push(id);}if(ready.length!==items.length)throw Error('同步依赖循环');}
export function heads<T extends {parents:string[];opId:string}>(ops:T[]){const parents=new Set(ops.flatMap(o=>o.parents));return ops.filter(o=>!parents.has(o.opId)).sort((a,b)=>a.opId.localeCompare(b.opId));}
export function effectiveParents(v:Episode,versions:Episode[]){if(Array.isArray(v.metadata.parentEpisodeIds))return v.metadata.parentEpisodeIds as string[];const prior=versions.filter(p=>p.metadata.journalEntryId===v.metadata.journalEntryId&&Number(p.metadata.revision)<Number(v.metadata.revision)).sort((a,b)=>Number(b.metadata.revision)-Number(a.metadata.revision));return prior[0]?[prior[0].id]:[];}
export function versionHeads(versions:Episode[]){const parents=new Set(versions.flatMap(v=>effectiveParents(v,versions)));return versions.map(v=>v.id).filter(id=>!parents.has(id)).sort();}
export function stateFor(entry:JournalEntry,versions:Episode[],statusOps:RecordState['statusOps']=[],permissionOps:RecordState['permissionOps']=[]):RecordState{
 const hs=versionHeads(versions);if(!hs.length)throw Error('记录没有合法的正文头版本');
 const statuses=heads(statusOps).map(o=>o.value),permissions=heads(permissionOps).map(o=>o.value);
 return {entry:{...entry,latestEpisodeId:hs.includes(entry.latestEpisodeId)?entry.latestEpisodeId:hs[0]!,status:statuses.includes('trash')?'trash':statuses.includes('archive')?'archive':statuses.includes('active')?'active':entry.status??'active'},versions,heads:hs,statusOps,permissionOps,allowAI:permissions.every(Boolean)};
}
export async function validateOperation(raw:unknown){const op=OperationSchema.parse(raw);if(new Set(op.kind==='delete'?[]:op.parents).size!==(op.kind==='delete'?0:op.parents.length))throw Error('父版本重复');
 if(op.kind==='revision'){
  if(op.entry.id!==op.entryId||op.episode.metadata.journalEntryId!==op.entryId||op.entry.latestEpisodeId!==op.episode.id||op.episode.rawContent.length>200000||op.episode.contentHash!==await sha256(op.episode.rawContent))throw Error('正文身份或摘要校验失败');
  if(op.parents.includes(op.episode.id))throw Error('正文不能引用自己为父版本');
  if(op.episode.metadata.parentEpisodeIds!==undefined&&canonicalJson(op.parents)!==canonicalJson(op.episode.metadata.parentEpisodeIds))throw Error('正文父版本不一致');
 }
 return op;
}
export async function validateSnapshot(raw:unknown):Promise<SyncSnapshot>{const data=SnapshotSchema.parse(raw),ids=new Set<string>();
 for(const record of data.records){if(ids.has(record.entry.id)||data.deletedEntryIds.includes(record.entry.id))throw Error('同步记录身份冲突');ids.add(record.entry.id);const versions=new Map(record.versions.map(v=>[v.id,v]));if(versions.size!==record.versions.length)throw Error('正文ID重复');
  for(const v of record.versions){if(v.metadata.journalEntryId!==record.entry.id||v.rawContent.length>200000||v.contentHash!==await sha256(v.rawContent))throw Error('同步原文无效');const ps=v.metadata.parentEpisodeIds??[];if(!Array.isArray(ps)||ps.some(p=>typeof p!=='string'||!versions.has(p)))throw Error('同步父版本缺失');}
  assertDag(record.versions.map(v=>({id:v.id,parents:effectiveParents(v,record.versions)})));assertDag(record.statusOps.filter(o=>o.kind!=='delete').map(o=>({id:o.opId,parents:o.parents})));assertDag(record.permissionOps.filter(o=>o.kind!=='delete').map(o=>({id:o.opId,parents:o.parents})));
  if(!versions.has(record.entry.latestEpisodeId)||canonicalJson(versionHeads(record.versions))!==canonicalJson([...record.heads].sort()))throw Error('同步头版本无效');
  for(const op of record.statusOps)if(op.kind!=='status'||op.entryId!==record.entry.id)throw Error('状态归属无效');for(const op of record.permissionOps)if(op.kind!=='permission'||op.entryId!==record.entry.id)throw Error('权限归属无效');
  const state=stateFor(record.entry,record.versions,record.statusOps as RecordState['statusOps'],record.permissionOps as RecordState['permissionOps']);if(state.allowAI!==record.allowAI||state.entry.status!==record.entry.status)throw Error('同步关注状态无效');
 }
 return data as SyncSnapshot;
}
