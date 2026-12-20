// Test-only entry. Bundled in memory; never part of the production App.
export * as journal from '../src/modules/data-retrieval/journal/storage';
export * as journalModel from '../src/modules/data-retrieval/journal/model';
export * as library from '../src/modules/data-retrieval/local/storage';
export * as graphModel from '../src/modules/data-retrieval/local/model';
export {sha256, canonicalJson} from '../src/modules/graph-core/m3/json';
import {commitJournal} from '../src/modules/data-retrieval/journal/storage';
import {newDraft, type JournalDraft} from '../src/modules/data-retrieval/journal/model';
import {openLibrary} from '../src/modules/data-retrieval/local/storage';
import {emptyGraph} from '../src/modules/data-retrieval/local/model';
import {sha256} from '../src/modules/graph-core/m3/json';

export function draft(index:number):JournalDraft {
 return {...newDraft(),id:`load-${index}`,dateKey:'2026-10-01',timezone:'Asia/Shanghai',body:`合成压力记录 ${index}：中文 English 🌱\n保留否定：没有做 A。下一步计划读书。`};
}
export async function populate(count:number,width=50) {
 const durations:number[]=[];const started=performance.now();
 for(let offset=0;offset<count;offset+=width) {
  await Promise.all(Array.from({length:Math.min(width,count-offset)},async(_,i)=>{
   const begin=performance.now();await commitJournal(draft(offset+i));durations.push(Math.round((performance.now()-begin)*1000)/1000);
  }));
 }
 const ordered=durations.toSorted((a,b)=>a-b);
 return {count,width,totalMs:performance.now()-started,p50:ordered[Math.floor(ordered.length*.5)],p95:ordered[Math.min(ordered.length-1,Math.floor(ordered.length*.95))],max:ordered.at(-1),durations};
}
export async function denseGraph(nodes:number,edges:number) {
 const graph=emptyGraph(),now='2026-10-01T00:00:00Z',body='synthetic';
 graph.nodes=Array.from({length:nodes},(_,i)=>({id:`n${i}`,canonicalKey:`k${i}`,type:'concept',title:`N${i}`,summary:'',importance:.5,confidence:.5,pinned:false,metadata:{}}));
 graph.episodes=[{id:'p',sourceType:'system',sourceRef:'mock://backend-load',rawContent:body,contentHash:await sha256(body),occurredAt:now,recordedAt:now,metadata:{synthetic:true}}];
 graph.edges=Array.from({length:edges},(_,i)=>({id:`e${i}`,sourceId:`n${i%nodes}`,targetId:`n${(i+1+Math.floor(i/nodes))%nodes}`,relationType:'related',weight:.5,confidence:.5,validFrom:now,validTo:null,txFrom:now,txTo:null,evidenceIds:[`v${i}`],metadata:{}}));
 graph.evidence=Array.from({length:edges},(_,i)=>({id:`v${i}`,episodeId:'p',nodeId:null,edgeId:`e${i}`,evidenceText:body,offsets:{start:0,end:body.length},metadata:{}}));
 return graph;
}
export async function audit() {
 const db=await openLibrary();
 try{return await new Promise<{entries:number;versions:number;drafts:number;completedDrafts:number;logicalBytes:number;persistedBytes:number;epoch:number;tombstones:number}>((resolve,reject)=>{
  const tx=db.transaction(['workspace','journalEntries','journalVersions','journalDrafts'],'readonly');
  const w=tx.objectStore('workspace'),keys=w.getAllKeys(),usage=w.get('journal-bytes'),epoch=w.get('journal-epoch');
  const e=tx.objectStore('journalEntries').getAll(),v=tx.objectStore('journalVersions').getAll(),d=tx.objectStore('journalDrafts').getAll();
  tx.oncomplete=()=>resolve({entries:e.result.length,versions:v.result.length,drafts:d.result.filter(x=>!x.done).length,completedDrafts:d.result.filter(x=>x.done).length,logicalBytes:Number(usage.result??0),persistedBytes:[...e.result,...v.result,...d.result].reduce((n,x)=>n+new TextEncoder().encode(JSON.stringify(x)).length,0),epoch:Number(epoch.result??0),tombstones:keys.result.filter(k=>String(k).startsWith('journal-deleted:')).length});
  tx.onabort=()=>reject(tx.error);
 });}finally{db.close();}
}
