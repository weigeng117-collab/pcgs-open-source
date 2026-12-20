import {describe,it,expect} from 'vitest';
import {ChatGPTImportError,parseChatGPTExport,prepareChatGPTMerge,inspectChatGPTMessages} from './import';
import {syntheticConversation} from './synthetic.fixture';
import {emptyGraph,importDocument,mergeChatGPTGraphs,exportBackup,emptyLibrary} from '../local/model';

describe('local ChatGPT source archive',()=>{
 it('imports all branches and roles as original source records, reports omitted media, never infers facts',async()=>{
  const input=JSON.stringify([syntheticConversation()]),result=await importDocument(input,'conversations.json');
  expect(result.kind).toBe('chatgpt');expect(result.report).toMatchObject({conversations:1,mappingNodes:7,messages:6,textMessages:6,nonTextParts:1,branchPoints:1,roles:{user:2,assistant:2,system:1,tool:1},coverage:'provided-export-only'});
  expect(result.graph.nodes).toHaveLength(1);expect(result.graph.edges).toHaveLength(0);expect(result.graph.episodes).toHaveLength(6);
  expect(result.graph.nodes[0]!.type).toBe('knowledge');expect(result.graph.nodes[0]!.confidence).toBe(0);
  for(const ep of result.graph.episodes){expect(ep.metadata.personalExperience).toBe(false);expect(ep.metadata.timeMeaning).toBe('message-sent-time-not-event-time');}
  expect(result.graph.episodes.find(e=>e.metadata.mappingNodeId==='a1')?.rawContent).toContain('助手建议');
  expect(result.graph.evidence.every(e=>e.evidenceText===result.graph.episodes.find(p=>p.id===e.episodeId)?.rawContent)).toBe(true);
  expect(input).toBe(JSON.stringify([syntheticConversation()]));
 });
 it('deduplicates repeated and incremental exports, preserves old original messages and edited conversation title',async()=>{
  const first=await importDocument(JSON.stringify([syntheticConversation()]),'conversations.json');let current=await mergeChatGPTGraphs(emptyGraph(),first.graph);
  expect(prepareChatGPTMerge(current,first.graph).duplicates).toBe(6);expect(inspectChatGPTMessages(current,first.graph)).toEqual({newMessages:0,alreadyStoredMessages:6,identityConflicts:0});current=await mergeChatGPTGraphs(current,first.graph);expect(current.episodes).toHaveLength(6);expect(current.nodes[0]!.metadata.snapshots).toHaveLength(1);
  current.nodes[0]!.title='用户自己改的标题';const changed=syntheticConversation();changed.title='导出后的标题';changed.mapping.image.message.content.parts.push('新增同身份正文');
  const conflicting=await importDocument(JSON.stringify([changed]),'conversations.json');await expect(mergeChatGPTGraphs(current,conflicting.graph)).rejects.toThrow('身份冲突');expect(current.episodes).toHaveLength(6);
  const next=syntheticConversation();next.title='导出后的标题';next.mapping.image.children.push('new');Reflect.set(next.mapping,'new',{id:'new',parent:'image',children:[],message:{id:'m-new',author:{role:'user'},create_time:1700000020,content:{parts:['合成新消息']}}});next.current_node='new';
  const imported=await importDocument(JSON.stringify({conversations:[next]}),'conversations.json');const merged=await mergeChatGPTGraphs(current,imported.graph);
  expect(merged.nodes).toHaveLength(1);expect(merged.nodes[0]!.title).toBe('用户自己改的标题');expect(merged.episodes).toHaveLength(7);expect(merged.nodes[0]!.metadata.snapshots).toHaveLength(2);expect(merged.episodes.slice(0,6)).toEqual(current.episodes);
  const backup=await exportBackup({...emptyLibrary(),graph:merged});expect((await importDocument(backup,'backup.json')).graph).toEqual(merged);
 });
 it('keeps source input intact but excludes recognisable credentials from imported text and reports',async()=>{
  const sample=syntheticConversation(),credential='sk-proj-'+ 'SYNTHETIC_ONLY_'.repeat(3);sample.mapping.user.message.content.parts=[credential];sample.title=credential;
  const original=JSON.stringify([sample]),result=await importDocument(original,'conversations.json');expect(result.report?.redactions).toBe(2);expect(JSON.stringify(result)).not.toContain(credential);expect(original).toContain(credential);expect(result.graph.episodes.find(e=>e.metadata.mappingNodeId==='user')?.rawContent).toContain('凭据已排除');
 });
 it('rejects malformed, dangling, cyclic and duplicate identities atomically with text-free failure reports',async()=>{
  const broken=syntheticConversation();broken.mapping.user.parent='missing';
  try{await parseChatGPTExport([broken], 'synthetic-digest');throw Error('should reject');}catch(e){expect(e).toBeInstanceOf(ChatGPTImportError);expect(JSON.stringify((e as ChatGPTImportError).report)).not.toContain('我在学习');expect((e as ChatGPTImportError).report.failures.length).toBeGreaterThan(0);}
  await expect(importDocument(JSON.stringify([syntheticConversation(),syntheticConversation()]),'conversations.json')).rejects.toThrow('校验失败');
  const cycle=syntheticConversation();cycle.mapping.root.parent='image';cycle.mapping.image.children.push('root');await expect(importDocument(JSON.stringify([cycle]),'conversations.json')).rejects.toThrow('校验失败');
  await expect(importDocument(JSON.stringify([{title:'summary-only'}]),'conversations.json')).rejects.toThrow('校验失败');
 });
 it('does not invent text, media transcripts or event dates for empty and unknown-time messages',async()=>{
  const sample=syntheticConversation();Reflect.set(sample.mapping.tool.message,'create_time',null);sample.mapping.a1.message.content.parts=[];
  const result=await importDocument(JSON.stringify([sample]),'conversations.json');expect(result.report).toMatchObject({emptyMessages:1,textMessages:5,timestampUnknown:1});expect(result.graph.episodes.find(e=>e.metadata.mappingNodeId==='tool')).toMatchObject({recordedAt:'1970-01-01T00:00:00.000Z',metadata:{timestampKnown:false}});
 });
 it('reports capacity failure without silently truncating a large source',async()=>{
  const sample=syntheticConversation();sample.mapping.a1.message.content.parts=['合'.repeat(1000001)];
  try{await importDocument(JSON.stringify([sample]),'conversations.json');throw Error('should reject');}catch(e){expect(e).toBeInstanceOf(ChatGPTImportError);expect((e as ChatGPTImportError).report.failures).toContainEqual({conversationIndex:0,code:'graph-capacity-or-validation'});}
 });
 it('preserves direct-text tool outputs and unknown roles without prototype collisions',async()=>{
  const sample=syntheticConversation();Reflect.set(sample.mapping.tool.message,'content',{content_type:'execution_output',text:'合成工具的直接输出'});sample.mapping.a1.message.author.role='__proto__';
  const imported=await importDocument(JSON.stringify([sample]),'conversations.json');expect(imported.report?.roles['__proto__']).toBe(1);expect(imported.graph.episodes.find(e=>e.metadata.mappingNodeId==='tool')?.rawContent).toBe('合成工具的直接输出');expect(imported.graph.episodes.find(e=>e.metadata.mappingNodeId==='a1')?.metadata.personalExperience).toBe(false);
 });
});
