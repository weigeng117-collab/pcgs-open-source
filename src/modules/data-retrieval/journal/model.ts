import {z} from 'zod';
import {EpisodeSchema,IsoDateTimeSchema,type Episode,type GraphData} from '@/contracts';
import {canonicalJson,sha256} from '@/modules/graph-core/m3/json';
export const JOURNAL_LIMIT=20*1024*1024;
const dateKey=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s=>{const d=new Date(`${s}T12:00:00Z`);return Number.isFinite(d.valueOf())&&d.toISOString().startsWith(s);},'日期无效');
const timezone=z.string().min(1).max(100).refine(value=>{try{new Intl.DateTimeFormat('zh-CN',{timeZone:value});return true;}catch{return false;}},'时区无效');
export const EntrySchema=z.object({id:z.string().min(1),dateKey,timezone,createdAt:IsoDateTimeSchema,updatedAt:IsoDateTimeSchema,revision:z.number().int().positive(),latestEpisodeId:z.string().min(1),status:z.enum(['active','archive','trash']).optional()}).strict();
export const DraftSchema=z.object({id:z.string().min(1),entryId:z.string().nullable(),baseRevision:z.number().int().nonnegative(),sequence:z.number().int().nonnegative(),body:z.string().max(200000),dateKey,timezone,updatedAt:IsoDateTimeSchema,done:z.boolean(),baseEpisodeId:z.string().min(1).optional(),mergeParents:z.array(z.string().min(1)).max(20).optional()}).strict();
export type JournalEntry=z.infer<typeof EntrySchema>;
export type JournalDraft=z.infer<typeof DraftSchema>;
export type JournalData={entries:JournalEntry[];versions:Episode[];drafts:JournalDraft[]};
export const JournalSchema=z.object({entries:z.array(EntrySchema),versions:z.array(EpisodeSchema),drafts:z.array(DraftSchema)}).strict();
export function localDate(date=new Date()){return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;}
export function newDraft(entry?:JournalEntry,episode?:Episode):JournalDraft{return {id:crypto.randomUUID(),entryId:entry?.id??null,baseRevision:entry?.revision??0,sequence:0,body:episode?.rawContent??'',dateKey:entry?.dateKey??localDate(),timezone:entry?.timezone??Intl.DateTimeFormat().resolvedOptions().timeZone,updatedAt:new Date().toISOString(),done:false,...(episode?{baseEpisodeId:episode.id}:{})};}
export function byteSize(value:unknown){return new TextEncoder().encode(JSON.stringify(value)).length;}
export async function versionFor(draft:JournalDraft):Promise<Episode>{
 const d=DraftSchema.parse(draft);if(!d.body.trim())throw Error('请先写下一段文字');
 const entryId=d.entryId??`journal-${d.id}`,revision=d.baseRevision+1;
 return {id:`${entryId}:v${revision}${d.baseEpisodeId?`:${d.id}`:''}`,sourceType:'manual',sourceRef:`journal://${encodeURIComponent(entryId)}/v${revision}`,rawContent:d.body,contentHash:await sha256(d.body),occurredAt:d.updatedAt,recordedAt:new Date().toISOString(),metadata:{journalEntryId:entryId,revision,occurredAtMeaning:'authored-at',describedEventTime:null,parentEpisodeIds:d.mergeParents??(d.baseEpisodeId?[d.baseEpisodeId]:[])}};
}
export async function validateJournal(raw:unknown):Promise<JournalData>{
 const data=JournalSchema.parse(raw);if(byteSize(data)>JOURNAL_LIMIT)throw Error('记录和版本超过20MiB容量');
 const entries=new Map(data.entries.map(e=>[e.id,e])),versions=new Map(data.versions.map(e=>[e.id,e]));
 if(entries.size!==data.entries.length||versions.size!==data.versions.length||new Set(data.drafts.map(d=>d.id)).size!==data.drafts.length)throw Error('记录身份重复');
 for(const entry of data.entries){const v=versions.get(entry.latestEpisodeId);if(!v||v.metadata.journalEntryId!==entry.id)throw Error('当前正文版本引用无效');}
 for(const version of data.versions){if(typeof version.metadata.journalEntryId!=='string'||!entries.has(version.metadata.journalEntryId)||version.rawContent.length>200000||version.contentHash!==await sha256(version.rawContent))throw Error('原文版本或摘要无效');}
 const counts=new Map<string,number>(),children=new Map<string,string[]>();
 for(const version of data.versions){
  const parents=version.metadata.parentEpisodeIds??[];
  if(!Array.isArray(parents)||parents.length>20||new Set(parents).size!==parents.length||parents.some(p=>typeof p!=='string'||versions.get(p)?.metadata.journalEntryId!==version.metadata.journalEntryId))throw Error('原文父版本缺失、重复或归属错误');
  counts.set(version.id,parents.length);for(const parent of parents){const list=children.get(parent)??[];list.push(version.id);children.set(parent,list);}
 }
 const ready=data.versions.filter(v=>counts.get(v.id)===0).map(v=>v.id);
 for(let i=0;i<ready.length;i++)for(const child of children.get(ready[i]!)??[]){const n=counts.get(child)!-1;counts.set(child,n);if(n===0)ready.push(child);}
 if(ready.length!==data.versions.length)throw Error('原文父版本存在循环');
 for(const draft of data.drafts){if(draft.entryId&&!entries.has(draft.entryId))throw Error('草稿引用不存在的记录');const parents=[...(draft.baseEpisodeId?[draft.baseEpisodeId]:[]),...(draft.mergeParents??[])];if(parents.some(p=>versions.get(p)?.metadata.journalEntryId!==draft.entryId))throw Error('草稿父版本缺失或归属错误');}
 return data;
}
export function purgeJournalSource(graph:GraphData,entryId:string):GraphData{
 const episodeIds=new Set(graph.episodes.filter(e=>e.metadata.journalEntryId===entryId).map(e=>e.id));
 if(!episodeIds.size)return graph;
 const derivedNodes=new Set(graph.nodes.filter(n=>n.metadata.origin==='confirmed-extraction'&&n.metadata.journalEntryId===entryId).map(n=>n.id));
 const removedEvidence=new Set(graph.evidence.filter(e=>episodeIds.has(e.episodeId)||derivedNodes.has(e.nodeId??'')).map(e=>e.id));
 const edges=graph.edges.flatMap(edge=>{
  if(derivedNodes.has(edge.sourceId)||derivedNodes.has(edge.targetId))return [];
  const evidenceIds=edge.evidenceIds.filter(id=>!removedEvidence.has(id));
  if(evidenceIds.length===edge.evidenceIds.length)return [edge];
  // An edge without provenance cannot remain a valid canonical relation.
  if(!evidenceIds.length)return [];
  return [{...edge,evidenceIds,metadata:{...edge.metadata,sourceDeleted:true}}];
 });
 const retainedEdges=new Set(edges.map(e=>e.id));
 return {...graph,graphVersion:graph.graphVersion+1,nodes:graph.nodes.filter(n=>!derivedNodes.has(n.id)),memberships:graph.memberships.filter(m=>!derivedNodes.has(m.nodeId)),episodes:graph.episodes.filter(e=>!episodeIds.has(e.id)),evidence:graph.evidence.filter(e=>!removedEvidence.has(e.id)&&(e.edgeId===null||retainedEdges.has(e.edgeId))),edges};
}
export function journalSignature(data:JournalData){return sha256(canonicalJson(data));}
