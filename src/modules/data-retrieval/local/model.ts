import {z} from 'zod';
import {GraphDataSchema,CameraStateSchema,NodeTypeSchema,type GraphData,type NodeType} from '@/contracts';
import {prepareProjectionSource} from '@/modules/graph-core/m3';
import {canonicalJson,sha256} from '@/modules/graph-core/m3/json';
import {ChatGPTImportError,isChatGPTExport,parseChatGPTExport,prepareChatGPTMerge,type ChatGPTImportReport} from '@/modules/data-retrieval/chatgpt/import';
export const MAX_GRAPH_BYTES=20*1024*1024;
// File budget includes the envelope and legacy pretty-printed backups. Decoded
// graph capacity is checked independently; accepting a file never raises it.
export const MAX_IMPORT_BYTES=64*1024*1024;
export const SavedViewSchema=z.object({selectedId:z.string().nullable(),camera:CameraStateSchema,communityId:z.string().nullable(),budget:z.number().int().min(120).max(10000)}).strict();
export function validateView(view:z.infer<typeof SavedViewSchema>|null,graph:GraphData){
 if(!view)return null;
 const parsed=SavedViewSchema.parse(view),{position:p,target:t,up:u}=parsed.camera;
 if((parsed.selectedId&&!graph.nodes.some(n=>n.id===parsed.selectedId))||(parsed.communityId&&!graph.communities.some(c=>c.id===parsed.communityId)))throw Error('保存视图引用了不存在的节点或领域');
 const d={x:t.x-p.x,y:t.y-p.y,z:t.z-p.z};
 if(Object.values(parsed.camera).some(v=>Object.values(v).some(n=>Math.abs(n)>1e7))||Math.hypot(d.x,d.y,d.z)<.001||Math.hypot(d.y*u.z-d.z*u.y,d.z*u.x-d.x*u.z,d.x*u.y-d.y*u.x)<.001)throw Error('保存视图的相机状态无效');
 return parsed;
}
export type SavedView=z.infer<typeof SavedViewSchema>;
export function rebaseView(view:SavedView|null,graph:GraphData):SavedView|null{
 if(!view)return null;
 return validateView({...view,selectedId:graph.nodes.some(n=>n.id===view.selectedId)?view.selectedId:null,communityId:graph.communities.some(c=>c.id===view.communityId)?view.communityId:null},graph);
}

const Snapshot=z.object({graph:GraphDataSchema,label:z.string(),at:z.string()}).strict();
export const LibrarySchema=z.object({format:z.literal('pcgs-library-v1'),revision:z.number().int().nonnegative(),graph:GraphDataSchema,undo:z.array(Snapshot).max(20),redo:z.array(Snapshot).max(20),view:SavedViewSchema.nullable(),updatedAt:z.string()}).strict();
export type Library=z.infer<typeof LibrarySchema>;
export const emptyGraph=():GraphData=>({graphVersion:1,communityVersion:1,nodes:[],edges:[],episodes:[],evidence:[],communities:[],memberships:[]});
export const emptyLibrary=():Library=>({format:'pcgs-library-v1',revision:0,graph:emptyGraph(),undo:[],redo:[],view:null,updatedAt:new Date().toISOString()});
export async function validateGraph(raw:unknown):Promise<GraphData>{
 const graph=GraphDataSchema.parse(raw);
 if(graph.nodes.length>10000||graph.edges.length>50000||graph.communities.length>200||graph.evidence.length>100000||graph.episodes.length>50000||graph.memberships.length>100000)throw Error('超出本地知识库容量限制（1万节点、5万关系、200领域）');
 if(graph.nodes.some(n=>n.id==='__proto__'||n.title.length>200||n.summary.length>200000)||graph.communities.some(c=>c.id==='__proto__')||graph.episodes.some(e=>e.rawContent.length>1000000))throw Error('节点/原文过长或包含不支持的ID');
 if(new TextEncoder().encode(JSON.stringify(graph)).length>MAX_GRAPH_BYTES)throw Error('知识库超过20MB限制，请拆分导入');
 await prepareProjectionSource(graph);return structuredClone(graph);
}
export function safeSourceUrl(raw:string):string|null{try{const u=new URL(raw);return ['https:','http:'].includes(u.protocol)?u.href:null;}catch{return null;}}
export const NodeDraftSchema=z.object({id:z.string().optional(),title:z.string().trim().min(1).max(200),type:NodeTypeSchema,body:z.string().max(200000),community:z.string().trim().max(80),source:z.string().trim().max(2000)});
export type NodeDraft=z.infer<typeof NodeDraftSchema>;
export async function writeNode(graph:GraphData,raw:NodeDraft):Promise<GraphData>{
 const draft=NodeDraftSchema.parse(raw),next=structuredClone(graph),now=new Date().toISOString(),id=draft.id??`node-${crypto.randomUUID()}`;
 const existing=next.nodes.find(n=>n.id===id);if(draft.id&&!existing)throw Error('节点已不存在');
 if(draft.source&&!safeSourceUrl(draft.source))throw Error('来源链接必须为 http:// 或 https://');
 if(existing){existing.title=draft.title;existing.type=draft.type;existing.summary=draft.body;}
 else next.nodes.push({id,canonicalKey:`local:${id}`,title:draft.title,type:draft.type,summary:draft.body,importance:.6,confidence:1,pinned:false,metadata:{origin:'user'}});
 if(draft.source&&!draft.body.trim())throw Error('填写来源链接时，请同时填写原始记录；不能把链接假装成原文');
 if(draft.body.trim()){
  const epId=`episode-${crypto.randomUUID()}`,evId=`evidence-${crypto.randomUUID()}`;
  next.episodes.push({id:epId,sourceType:'manual',sourceRef:draft.source||'manual://local-note',rawContent:draft.body,occurredAt:now,recordedAt:now,contentHash:await sha256(draft.body),metadata:{revisionOfNode:id}});
  next.evidence.push({id:evId,episodeId:epId,nodeId:id,edgeId:null,evidenceText:draft.body,offsets:null,metadata:{origin:'user',revision:next.graphVersion+1}});
 }
 if(draft.community){let community=next.communities.find(c=>c.name===draft.community);if(!community){community={id:`community-${crypto.randomUUID()}`,name:draft.community,level:0,parentId:null,algorithm:'manual',snapshotVersion:next.communityVersion,metadata:{}};next.communities.push(community);}if(!next.memberships.some(m=>m.nodeId===id&&m.communityId===community.id))next.memberships.push({nodeId:id,communityId:community.id,score:1,snapshotVersion:next.communityVersion});}
 next.graphVersion++;return validateGraph(next);
}
export async function addRelation(graph:GraphData,input:{sourceId:string;targetId:string;relation:string;evidence:string;weight:number;confidence:number}):Promise<GraphData>{
 const schema=z.object({sourceId:z.string(),targetId:z.string(),relation:z.string().trim().min(1).max(80),evidence:z.string().trim().min(1).max(100000),weight:z.number().positive().max(1),confidence:z.number().min(0).max(1)});const d=schema.parse(input);
 if(d.sourceId===d.targetId)throw Error('请选择不同节点');
 if(!graph.nodes.some(n=>n.id===d.sourceId)||!graph.nodes.some(n=>n.id===d.targetId))throw Error('关系端点不存在');
 const next=structuredClone(graph),id=`edge-${crypto.randomUUID()}`,ep=`episode-${crypto.randomUUID()}`,ev=`evidence-${crypto.randomUUID()}`,now=new Date().toISOString();
 next.edges.push({id,sourceId:d.sourceId,targetId:d.targetId,relationType:d.relation,weight:d.weight,confidence:d.confidence,validFrom:now,validTo:null,txFrom:now,txTo:null,evidenceIds:[ev],metadata:{provenance:'user-confirmed'}});
 next.episodes.push({id:ep,sourceType:'manual',sourceRef:'manual://relation-evidence',rawContent:d.evidence,occurredAt:now,recordedAt:now,contentHash:await sha256(d.evidence),metadata:{}});
 next.evidence.push({id:ev,episodeId:ep,nodeId:null,edgeId:id,evidenceText:d.evidence,offsets:null,metadata:{}});next.graphVersion++;return validateGraph(next);
}
export function removeNode(graph:GraphData,id:string):GraphData{
 const next=structuredClone(graph);const edges=new Set(next.edges.filter(e=>e.sourceId===id||e.targetId===id).map(e=>e.id));
 next.nodes=next.nodes.filter(n=>n.id!==id);next.edges=next.edges.filter(e=>!edges.has(e.id));next.memberships=next.memberships.filter(m=>m.nodeId!==id);next.evidence=next.evidence.filter(e=>e.nodeId!==id&&(!e.edgeId||!edges.has(e.edgeId)));next.graphVersion++;
 // Original episodes remain available in backup and undo; never rewrite original text.
 return next;
}
export function changeLibrary(library:Library,graph:GraphData,label:string):Library{
 const undo=[...library.undo,{graph:library.graph,label,at:new Date().toISOString()}].slice(-20);
 while(undo.length>1&&JSON.stringify(undo).length>8*1024*1024)undo.shift();
 return {...library,graph,undo,redo:[],revision:library.revision+1,view:null,updatedAt:new Date().toISOString()};
}
export function undoLibrary(library:Library,redo=false):Library{
 const from=redo?library.redo:library.undo;if(!from.length)throw Error(redo?'没有可重做的操作':'没有可撤销的操作');const last=from[from.length-1]!;
 const saved={graph:library.graph,label:last.label,at:new Date().toISOString()};const graph=structuredClone(last.graph);graph.graphVersion=library.graph.graphVersion+1;
 return {...library,graph,revision:library.revision+1,view:null,updatedAt:new Date().toISOString(),undo:redo?[...library.undo,saved].slice(-20):library.undo.slice(0,-1),redo:redo?library.redo.slice(0,-1):[...library.redo,saved].slice(-20)};
}
const BackupSchema=z.object({format:z.literal('pcgs-backup-v1'),exportedAt:z.string(),graph:GraphDataSchema,view:SavedViewSchema.nullable(),digest:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export async function exportBackup(library:Library):Promise<string>{await validateGraph(library.graph);const payload={format:'pcgs-backup-v1' as const,exportedAt:new Date().toISOString(),graph:library.graph,view:validateView(library.view,library.graph)};return JSON.stringify({...payload,digest:await sha256(canonicalJson(payload))});}
export async function importDocument(text:string,name:string):Promise<{graph:GraphData;view:SavedView|null;kind:'backup'|'graph'|'text'|'chatgpt';report?:ChatGPTImportReport}>{
 if(new TextEncoder().encode(text).length>MAX_IMPORT_BYTES)throw Error('文件超过64MiB限制');
 if(/\.(txt|md)$/i.test(name))return {graph:await writeNode(emptyGraph(),{title:name.replace(/\.[^.]+$/,''),type:'knowledge' as NodeType,body:text,community:'导入笔记',source:''}),view:null,kind:'text'};
 if(!/\.json$/i.test(name))throw Error('支持 .json、.txt、.md 文件');
 let raw:unknown;try{raw=JSON.parse(text);}catch{throw Error('JSON解析失败；原库未改变');}
 if(raw&&typeof raw==='object'&&'format' in raw){const backup=BackupSchema.parse(raw),{digest,...payload}=backup;if(await sha256(canonicalJson(payload))!==digest)throw Error('备份校验摘要不匹配；原库未改变');return {graph:await validateGraph(backup.graph),view:validateView(backup.view,backup.graph),kind:'backup'};}
 if(isChatGPTExport(raw)){
  const parsed=await parseChatGPTExport(raw,await sha256(text));
  try{return {graph:await validateGraph(parsed.graph),view:null,kind:'chatgpt',report:parsed.report};}
  catch(e){parsed.report.failures.push({conversationIndex:0,code:'graph-capacity-or-validation'});const failure=new ChatGPTImportError(parsed.report);failure.message=`${e instanceof Error?e.message:'知识库校验失败'}；未导入，可下载失败报告`;throw failure;}
 }
 return {graph:await validateGraph(raw),view:null,kind:'graph'};
}
export async function mergeChatGPTGraphs(current:GraphData,incoming:GraphData):Promise<GraphData>{const prepared=prepareChatGPTMerge(current,incoming);return mergeGraphs(prepared.base,prepared.incoming);}
export async function mergeGraphs(current:GraphData,incoming:GraphData):Promise<GraphData>{
 const next=structuredClone(current);
 for(const field of ['nodes','edges','episodes','evidence','communities'] as const){const old=new Map(current[field].map(x=>[x.id,x]));for(const item of incoming[field]){const existing=old.get(item.id);if(existing&&canonicalJson(existing)!==canonicalJson(item))throw Error(`ID冲突：${item.id}；请使用备份恢复或先调整输入`);if(!existing)(next[field] as Array<typeof item>).push(structuredClone(item));}}
 const memberships=new Set(next.memberships.map(m=>JSON.stringify([m.nodeId,m.communityId])));for(const m of incoming.memberships){const key=JSON.stringify([m.nodeId,m.communityId]);if(!memberships.has(key)){next.memberships.push({...m,snapshotVersion:next.communityVersion});memberships.add(key);}}
 next.communities=next.communities.map(c=>({...c,snapshotVersion:next.communityVersion}));next.graphVersion++;return validateGraph(next);
}
