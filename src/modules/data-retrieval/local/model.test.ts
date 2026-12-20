import {describe,it,expect} from 'vitest';
import {emptyLibrary,writeNode,addRelation,changeLibrary,undoLibrary,exportBackup,importDocument,mergeGraphs,removeNode,safeSourceUrl} from './model';
describe('local knowledge lifecycle',()=>{
 it('records original revisions, relation witness, undo, backup and restore without losing canonical ID',async()=>{
  const start=emptyLibrary(),a=await writeNode(start.graph,{title:'测试知识',type:'knowledge',body:'最初的事实',community:'学习',source:'https://example.com/first'}),id=a.nodes[0]!.id;
  const b=await writeNode(a,{title:'测试知识更新',id,type:'knowledge',body:'新的判断',community:'工作',source:''});expect(b.nodes[0]!.id).toBe(id);expect(b.memberships).toHaveLength(2);expect(b.episodes[0]!.rawContent).toBe('最初的事实');
  const c=await writeNode(b,{title:'第二知识',type:'concept',body:'',community:'',source:''}),related=await addRelation(c,{sourceId:id,targetId:c.nodes[1]!.id,relation:'支持',evidence:'我在实践中记录了此关联',weight:.5,confidence:.7});
  expect(related.edges[0]!.weight).toBe(.5);expect(related.edges[0]!.confidence).toBe(.7);expect(related.evidence.some(e=>e.edgeId===related.edges[0]!.id)).toBe(true);
  const lib=changeLibrary(changeLibrary(start,related,'记录'),removeNode(related,id),'删除');expect(undoLibrary(lib).graph.nodes).toHaveLength(2);expect(undoLibrary(undoLibrary(lib),true).graph.nodes).toHaveLength(1);
  const backup=await exportBackup(changeLibrary(start,related,'记录')),restored=await importDocument(backup,'backup.json');expect(restored.graph).toEqual(related);
  await expect(importDocument(backup.replace('新的判断','被篡改'),'backup.json')).rejects.toThrow('摘要');
 });
 it('rejects duplicate identity, dangling relation, unsafe sources and unsupported documents',async()=>{
  const g=await writeNode(emptyLibrary().graph,{title:'节点',type:'knowledge',body:'',community:'',source:''});const other=structuredClone(g);other.nodes[0]!.title='冲突';await expect(mergeGraphs(g,other)).rejects.toThrow('冲突');
  await expect(addRelation(g,{sourceId:g.nodes[0]!.id,targetId:'missing',relation:'有关',evidence:'来源',weight:.5,confidence:1})).rejects.toThrow('端点');
  expect(safeSourceUrl('javascript:alert(1)')).toBeNull();await expect(importDocument('hello','photo.png')).rejects.toThrow('支持');await expect(importDocument('{bad','x.json')).rejects.toThrow('解析');
 });
});

it('rejects corrupted saved-view references and source without original text',async()=>{
 const {validateView}=await import('./model');const graph=emptyLibrary().graph;
 expect(()=>validateView({selectedId:'missing',communityId:null,budget:1000,camera:{position:{x:0,y:0,z:70},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}}},graph)).toThrow('引用');
 await expect(writeNode(graph,{title:'只有链接',type:'knowledge',body:'',community:'',source:'https://example.org'})).rejects.toThrow('原始记录');
});
