import {describe,it,expect} from 'vitest';
import {newDraft,versionFor,validateJournal,purgeJournalSource,DraftSchema,type JournalEntry} from './model';

it('concurrent edits have distinct stable version identities and preserve exact parents',async()=>{
 const original=await versionFor({...newDraft(),body:'原始中文 🌌'});
 const entry:JournalEntry={id:String(original.metadata.journalEntryId),dateKey:'2026-10-01',timezone:'Asia/Shanghai',createdAt:original.recordedAt,updatedAt:original.recordedAt,revision:1,latestEpisodeId:original.id};
 const left={...newDraft(entry,original),body:'左边修改'},right={...newDraft(entry,original),body:'右边修改'};
 const a=await versionFor(left),b=await versionFor(right);expect(a.id).not.toBe(b.id);expect((await versionFor(left)).id).toBe(a.id);expect(a.metadata.parentEpisodeIds).toEqual([original.id]);expect(b.metadata.parentEpisodeIds).toEqual([original.id]);
 await expect(validateJournal({entries:[{...entry,latestEpisodeId:a.id,status:'trash'}],versions:[original,a,b],drafts:[]})).resolves.toHaveProperty('versions.length',3);
});
import {emptyGraph,writeNode,validateGraph,addRelation} from '../local/model';
it('backup validation rejects missing, cyclic and cross-entry revision parents while accepting legacy revisions',async()=>{
 const a=await versionFor({...newDraft(),body:'版本 A'}),b=await versionFor({...newDraft(),body:'另一个记录 B'}),entry=(v:typeof a):JournalEntry=>({id:String(v.metadata.journalEntryId),dateKey:'2026-10-01',timezone:'Asia/Shanghai',createdAt:v.recordedAt,updatedAt:v.recordedAt,revision:1,latestEpisodeId:v.id});
 const data={entries:[entry(a),entry(b)],versions:[a,b],drafts:[]};
 await expect(validateJournal({...data,versions:[{...a,metadata:{...a.metadata,parentEpisodeIds:['missing']}},b]})).rejects.toThrow('父版本');
 await expect(validateJournal({...data,versions:[{...a,metadata:{...a.metadata,parentEpisodeIds:[b.id]}},b]})).rejects.toThrow('父版本');
 await expect(validateJournal({...data,versions:[{...a,metadata:{...a.metadata,parentEpisodeIds:[a.id]}},b]})).rejects.toThrow('循环');
 const legacy={...a,metadata:{...a.metadata}};delete legacy.metadata.parentEpisodeIds;await expect(validateJournal({...data,versions:[legacy,b]})).resolves.toBeDefined();
});
describe('journal provenance and identity',()=>{
 it('keeps authorship time distinct from the time described by the text',async()=>{
  const draft={...newDraft(),body:'昨天回想起十年前的事情。',dateKey:'2024-02-29',updatedAt:'2026-09-30T02:00:00.000Z'};
  const version=await versionFor(draft);expect(version.occurredAt).toBe(draft.updatedAt);expect(version.metadata.describedEventTime).toBeNull();expect(version.metadata.occurredAtMeaning).toBe('authored-at');
  const entry:JournalEntry={id:String(version.metadata.journalEntryId),dateKey:draft.dateKey,timezone:draft.timezone,revision:1,latestEpisodeId:version.id,createdAt:draft.updatedAt,updatedAt:draft.updatedAt};
  await expect(validateJournal({entries:[entry],versions:[version],drafts:[]})).resolves.toBeDefined();
  await expect(validateJournal({entries:[entry],versions:[{...version,rawContent:'篡改'}],drafts:[]})).rejects.toThrow('摘要');
  await expect(validateJournal({entries:[entry],versions:[],drafts:[]})).rejects.toThrow('引用');
  await expect(validateJournal({entries:[],versions:[version],drafts:[]})).rejects.toThrow('版本');
  expect(()=>DraftSchema.parse({...draft,dateKey:'2025-02-29'})).toThrow();
  expect(()=>DraftSchema.parse({...draft,dateKey:'2024-13-01'})).toThrow();expect(()=>DraftSchema.parse({...draft,timezone:'not/a-timezone'})).toThrow();
 });
 it('removes all journal quotes from graph relationships without deleting unrelated knowledge',async()=>{
  const d={...newDraft(),body:'必须永久清除的合成私密句子'},v=await versionFor(d),id=String(v.metadata.journalEntryId);
  let graph=await writeNode(emptyGraph(),{title:'独立知识',body:'无关原文应保留',type:'knowledge',community:'',source:''});
  graph=await writeNode(graph,{title:'另一个节点',body:'',type:'knowledge',community:'',source:''});
  graph=await addRelation(graph,{sourceId:graph.nodes[0]!.id,targetId:graph.nodes[1]!.id,relation:'相关',evidence:'独立关系记录',weight:.5,confidence:.5});
  graph.episodes.push(v);graph.evidence.push({id:'journal-evidence',nodeId:null,edgeId:graph.edges[0]!.id,episodeId:v.id,evidenceText:d.body,offsets:{start:0,end:d.body.length},metadata:{}});
  graph.edges[0]!.evidenceIds.push('journal-evidence');
  const purged=purgeJournalSource(graph,id);expect(JSON.stringify(purged)).not.toContain(d.body);expect(purged.nodes).toEqual(graph.nodes);expect(purged.edges[0]!.evidenceIds).not.toContain('journal-evidence');expect(purged.episodes[0]!.rawContent).toBe('无关原文应保留');await expect(validateGraph(purged)).resolves.toBeDefined();
 });
 it('removes a relation whose entire provenance was permanently deleted',async()=>{
  const draft={...newDraft(),body:'合成原文：这条关系只有这一份依据。'},version=await versionFor(draft),entryId=String(version.metadata.journalEntryId);
  let graph=await writeNode(emptyGraph(),{title:'A',body:'',type:'concept',community:'',source:''});
  graph=await writeNode(graph,{title:'B',body:'',type:'concept',community:'',source:''});
  graph=await addRelation(graph,{sourceId:graph.nodes[0]!.id,targetId:graph.nodes[1]!.id,relation:'相关',weight:.5,confidence:.5,evidence:draft.body});
  graph.episodes=[version];graph.evidence=graph.evidence.map(e=>({...e,episodeId:version.id,offsets:{start:0,end:draft.body.length}}));
  await expect(validateGraph(graph)).resolves.toBeDefined();
  const purged=purgeJournalSource(graph,entryId);
  expect(purged.nodes).toEqual(graph.nodes);expect(purged.edges).toEqual([]);expect(purged.evidence).toEqual([]);expect(purged.episodes).toEqual([]);
  expect(purged.graphVersion).toBe(graph.graphVersion+1);await expect(validateGraph(purged)).resolves.toBeDefined();
  expect(graph.edges).toHaveLength(1);expect(graph.episodes[0]!.rawContent).toBe(draft.body);
 });
});
