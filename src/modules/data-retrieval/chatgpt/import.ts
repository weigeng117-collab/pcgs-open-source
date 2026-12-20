import type {GraphData} from '@/contracts';
import {canonicalJson,sha256} from '@/modules/graph-core/m3/json';

type RecordValue=Record<string,unknown>;
export type ImportFailure={conversationIndex:number;nodeIndex?:number;code:string};
export type ChatGPTImportReport={
 format:'pcgs-chatgpt-import-report-v1';sourceDigest:string;coverage:'provided-export-only';
 conversations:number;mappingNodes:number;messages:number;textMessages:number;emptyMessages:number;
 nonTextParts:number;branchPoints:number;roles:Record<string,number>;redactions:number;
 failures:ImportFailure[];timestampUnknown:number;
 outcome:'validated-preview'|'failed'|'saved';storage?:{newMessages:number;alreadyStoredMessages:number;identityConflicts:number};
};
export class ChatGPTImportError extends Error{
 constructor(public readonly report:ChatGPTImportReport){super(`ChatGPT 导入校验失败：${report.failures.length} 项；未改变原库`);report.outcome='failed';this.name='ChatGPTImportError';}
}
const object=(value:unknown):value is RecordValue=>Boolean(value)&&typeof value==='object'&&!Array.isArray(value);
// Original input is never rewritten. Known credentials are excluded from the
// local projection and from downloadable reports; no source text is logged.
function redact(text:string):{text:string;count:number}{
 let count=0;
 const cleaned=text.replace(/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z]+ )?PRIVATE KEY-----|\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{16,}|\bBearer\s+[A-Za-z0-9._~+\/-]{16,}=*/g,()=>{count++;return '[凭据已排除]';});
 return {text:cleaned,count};
}
function identifier(value:unknown):value is string{return typeof value==='string'&&value.length>0&&value.length<=200&&redact(value).count===0;}
function timestamp(value:unknown):string|null{
 if(typeof value!=='number'||!Number.isFinite(value))return null;
 const date=new Date(value*1000);return Number.isFinite(date.getTime())?date.toISOString():null;
}
export function isChatGPTExport(value:unknown):boolean{
 return Array.isArray(value)||(object(value)&&Array.isArray(value.conversations));
}
/** Compatible with the mapping-based conversations.json form. The official
 * export guide does not guarantee a JSON schema. Unsupported shapes fail
 * explicitly; HTML, attachments and missing/deleted account chats are not
 * reconstructed. All mapping nodes (including inactive branches) are visited. */
export async function parseChatGPTExport(value:unknown,sourceDigest:string):Promise<{graph:GraphData;report:ChatGPTImportReport}>{
 const report:ChatGPTImportReport={format:'pcgs-chatgpt-import-report-v1',sourceDigest,coverage:'provided-export-only',conversations:0,mappingNodes:0,messages:0,textMessages:0,emptyMessages:0,nonTextParts:0,branchPoints:0,roles:Object.create(null) as Record<string,number>,redactions:0,failures:[],timestampUnknown:0,outcome:'validated-preview'};
 const graph:GraphData={graphVersion:1,communityVersion:1,nodes:[],edges:[],episodes:[],evidence:[],communities:[],memberships:[]};
 const conversations=Array.isArray(value)?value:object(value)?value.conversations:null;
 if(!Array.isArray(conversations)){report.failures.push({conversationIndex:0,code:'unsupported-export-shape'});throw new ChatGPTImportError(report);}
 const seenConversations=new Set<string>();
 for(let ci=0;ci<conversations.length;ci++){
  report.conversations++;
  const conversation=conversations[ci];
  if(!object(conversation)||!identifier(conversation.id??conversation.conversation_id)||!object(conversation.mapping)){
   report.failures.push({conversationIndex:ci,code:'invalid-conversation'});continue;
  }
  const cid=String(conversation.id??conversation.conversation_id),mapping=conversation.mapping;
  if(seenConversations.has(cid)){report.failures.push({conversationIndex:ci,code:'duplicate-conversation-id'});continue;}
  seenConversations.add(cid);
  const sourceId=`chatgpt-conversation-${await sha256(cid)}`;
  const title=redact(typeof conversation.title==='string'?conversation.title:'ChatGPT 对话');report.redactions+=title.count;
  const structure:RecordValue[]=[];const parentByNode=new Map<string,string|null>();
  const keys=Object.keys(mapping).sort();report.mappingNodes+=keys.length;
  for(let ni=0;ni<keys.length;ni++){
   const key=keys[ni]!,node=mapping[key];
   const fail=(code:string)=>report.failures.push({conversationIndex:ci,nodeIndex:ni,code});
   if(!identifier(key)||!object(node)){fail('invalid-mapping-node');continue;}
   const parent=node.parent??null,children=node.children??[];
   if((parent!==null&&(!identifier(parent)||!Object.hasOwn(mapping,parent)))||!Array.isArray(children)||children.some(child=>!identifier(child)||!Object.hasOwn(mapping,child))){fail('invalid-branch-reference');continue;}
   if(new Set(children).size!==children.length){fail('duplicate-child-reference');continue;}
   parentByNode.set(key,parent as string|null);if(children.length>1)report.branchPoints++;
   const message=node.message;
   if(message===null||message===undefined){structure.push({nodeId:key,parent,children,messageId:null});continue;}
   if(!object(message)||!identifier(message.id)||!object(message.author)||!object(message.content)||(message.content.parts!==undefined&&!Array.isArray(message.content.parts))){
    fail('unsupported-message-shape');continue;
   }
   const role=typeof message.author.role==='string'&&/^[a-z_-]{1,40}$/.test(message.author.role)?message.author.role:'unknown';
   report.roles[role]=(report.roles[role]??0)+1;report.messages++;
   const parts:string[]=[];const partTypes:string[]=[];
   const contentParts=Array.isArray(message.content.parts)?message.content.parts:typeof message.content.text==='string'?[message.content.text]:[message.content];
   for(const part of contentParts){
    if(typeof part==='string'){parts.push(part);partTypes.push('text');}
    else if(object(part)&&typeof part.text==='string'){parts.push(part.text);partTypes.push('text');}
    else {report.nonTextParts++;partTypes.push('non-text-not-imported');}
   }
   structure.push({nodeId:key,parent,children,messageId:message.id,role,partTypes});
   const raw=parts.join('\n');if(raw.length===0){report.emptyMessages++;continue;}
   const body=redact(raw);report.redactions+=body.count;report.textMessages++;
   const sentAt=timestamp(message.create_time),recordedAt=sentAt??'1970-01-01T00:00:00.000Z';if(!sentAt)report.timestampUnknown++;
   const episodeId=`chatgpt-message-${await sha256(canonicalJson([cid,key,message.id]))}`;
   const metadata={origin:'chatgpt-export',conversationId:cid,mappingNodeId:key,messageId:message.id,parent,role,originalTextHash:await sha256(canonicalJson(parts)),textPartLengths:body.count?null:parts.map(p=>p.length),
    epistemicStatus:role==='user'?'user-expression':'external-message',personalExperience:false,
    timeMeaning:'message-sent-time-not-event-time',timestampKnown:Boolean(sentAt),redactions:body.count,partTypes};
   graph.episodes.push({id:episodeId,sourceType:'import',sourceRef:`chatgpt-export://${encodeURIComponent(cid)}/${encodeURIComponent(key)}`,rawContent:body.text,contentHash:await sha256(body.text),occurredAt:recordedAt,recordedAt,metadata});
   graph.evidence.push({id:`${episodeId}-source`,episodeId,nodeId:sourceId,edgeId:null,evidenceText:body.text,offsets:{start:0,end:body.text.length},metadata:{origin:'chatgpt-export',role,personalExperience:false}});
  }
  // Each link must agree in both directions, and every chain must terminate.
  for(const [key,parent] of parentByNode){
   const node=mapping[key] as RecordValue;
   const parentChildren=parent===null?null:(mapping[parent] as RecordValue)?.children;
   if(parent!==null&&(!Array.isArray(parentChildren)||!parentChildren.includes(key)))report.failures.push({conversationIndex:ci,code:'inconsistent-parent-child'});
   if((node.children as string[]|undefined)?.some(child=>parentByNode.get(child)!==key))report.failures.push({conversationIndex:ci,code:'inconsistent-child-parent'});
  }
  // Linear-time colour walk avoids quadratic work on long conversations.
  const done=new Set<string>();
  for(const key of parentByNode.keys()){
   let at:string|null=key;const chain=new Set<string>();
   while(at!==null&&!done.has(at)){
    if(chain.has(at)){report.failures.push({conversationIndex:ci,code:'branch-cycle'});break;}
    chain.add(at);at=parentByNode.get(at)??null;
   }
   for(const visited of chain)done.add(visited);
  }
  const currentNode=conversation.current_node??null;
  if(currentNode!==null&&(!identifier(currentNode)||!Object.hasOwn(mapping,currentNode)))report.failures.push({conversationIndex:ci,code:'invalid-current-node'});
  const snapshot={sourceDigest,title:title.text,currentNode,createTime:timestamp(conversation.create_time),updateTime:timestamp(conversation.update_time),mapping:structure};
  graph.nodes.push({id:sourceId,canonicalKey:`chatgpt-export:${cid}`,type:'knowledge',title:(title.text.trim()||'ChatGPT 对话').slice(0,200),summary:'ChatGPT 对话原文档案。用户表达、助手建议和工具/系统消息分别保留；未进行事实或经历提取。',importance:.3,confidence:0,pinned:false,metadata:{origin:'chatgpt-export',conversationId:cid,sourceArchive:true,snapshots:[{id:await sha256(canonicalJson(snapshot)),...snapshot}]}});
 }
 if(report.failures.length)throw new ChatGPTImportError(report);
 return {graph,report};
}

export function inspectChatGPTMessages(current:GraphData,incoming:GraphData):NonNullable<ChatGPTImportReport['storage']>{
 const existing=new Map(current.episodes.map(e=>[e.id,e]));const count={newMessages:0,alreadyStoredMessages:0,identityConflicts:0};
 for(const episode of incoming.episodes){const old=existing.get(episode.id);if(!old)count.newMessages++;else if(canonicalJson(old)===canonicalJson(episode))count.alreadyStoredMessages++;else count.identityConflicts++;}
 return count;
}

/** Adds new messages and archive snapshots while preserving existing source
 * text and user edits. Same message identity with changed content/role is a
 * conflict, never an overwrite. Validation and persistence remain with the
 * normal graph/IndexedDB transaction boundary. */
export function prepareChatGPTMerge(current:GraphData,incoming:GraphData):{base:GraphData;incoming:GraphData;duplicates:number}{
 const base=structuredClone(current),addition=structuredClone(incoming);
 const oldEpisodes=new Map(current.episodes.map(e=>[e.id,e]));let duplicates=0;
 for(const episode of incoming.episodes){const old=oldEpisodes.get(episode.id);if(old){if(canonicalJson(old)!==canonicalJson(episode))throw Error('ChatGPT 消息身份冲突；已保留原库，请检查导出版本');duplicates++;}}
 const nodes=new Map(base.nodes.map(n=>[n.id,n]));
 addition.nodes=addition.nodes.filter(node=>{
  const old=nodes.get(node.id);if(!old)return true;
  if(old.metadata.origin!=='chatgpt-export'||old.canonicalKey!==node.canonicalKey)throw Error('ChatGPT 来源身份冲突；已保留原库');
  if(!Array.isArray(old.metadata.snapshots)||!Array.isArray(node.metadata.snapshots))throw Error('ChatGPT 来源档案结构无效；已保留原库');
  const snapshots=new Map((old.metadata.snapshots as RecordValue[]).map(s=>[s.id,s]));
  for(const snapshot of node.metadata.snapshots as RecordValue[])snapshots.set(snapshot.id,snapshot);
  old.metadata.snapshots=[...snapshots.values()];return false;
 });
 return {base,incoming:addition,duplicates};
}
