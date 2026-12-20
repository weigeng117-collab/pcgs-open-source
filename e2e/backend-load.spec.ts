import {test,expect,chromium,type BrowserContext,type Page} from '@playwright/test';
import {execFileSync} from 'node:child_process';
type Backend=typeof import('./backend-load.fixture');
declare global {interface Window {PCGSBackend:Backend}}
const origin='http://127.0.0.1:3127';let code='';
test.skip(process.env.PCGS_BACKEND_LOAD!=='1','Explicit opt-in only: PCGS_BACKEND_LOAD=1');
// Playwright transpiles .mjs to CommonJS; run the Vite helper in native Node instead.
test.beforeAll(()=>{code=execFileSync(process.execPath,['scripts/backend-load-bundle.mjs'],{encoding:'utf8',maxBuffer:4*1024*1024});});
async function harness(context:BrowserContext) {
 await context.route(origin+'/**',route=>{
  const url=new URL(route.request().url());
  if(url.pathname==='/backend.js')return route.fulfill({contentType:'text/javascript; charset=utf-8',body:code});
  if(url.pathname==='/check')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>Isolated backend test</title><script src="/backend.js"></script><body>Only synthetic backend data.</body></html>'});
  return route.fulfill({status:404,body:''});
 });
}
async function ready(page:Page){await page.goto(origin+'/check');await expect.poll(()=>page.evaluate(()=>Boolean(window.PCGSBackend))).toBe(true);}
test.beforeEach(async({context,page})=>{await harness(context);await ready(page);});

for(const count of [1000,5000,10000])test(`${count} journal records: real writes, immutable revisions, independent restore`,async({page,browser},info)=>{
 await page.evaluate(async()=>{const b=window.PCGSBackend;await b.library.saveLibrary({...b.graphModel.emptyLibrary(),revision:1,graph:await b.denseGraph(1000,1000)},0);});
 const seeded=await page.evaluate(count=>window.PCGSBackend.populate(count),count);
 const snapshot=await page.evaluate(async()=>{
  const b=window.PCGSBackend,initial=await b.journal.readJournal(),graphBefore=await b.library.loadLibrary();
  for(const entry of initial.entries.slice(0,100)) {
   const old=initial.versions.find(v=>v.id===entry.latestEpisodeId)!;
   const draft={...b.journalModel.newDraft(entry,old),body:old.rawContent+'\n明确修订，不覆盖历史。'};
   await b.journal.saveDraft(draft);await b.journal.commitJournal(draft,draft);
   await b.journal.commitJournal(draft,draft); // retry must not produce a third version
   await b.journal.saveDraft({...draft,sequence:99,body:'不能复活的延迟草稿'},draft);
  }
  const current=await b.journal.readJournal();
  const originalsIntact=initial.versions.every(old=>current.versions.find(v=>v.id===old.id)?.contentHash===old.contentHash&&current.versions.find(v=>v.id===old.id)?.rawContent===old.rawContent);
  const graphAfter=await b.library.loadLibrary(),begin=performance.now(),backup=await b.journal.exportJournalBackup(),exportMs=performance.now()-begin;
  return {entries:current.entries.length,versions:current.versions.length,drafts:current.drafts.length,originalsIntact,unicodeIntact:initial.versions.every(v=>v.rawContent.includes('中文 English 🌱')),graphUnchanged:b.canonicalJson(graphBefore)===b.canonicalJson(graphAfter),graphSignature:await b.sha256(b.canonicalJson(graphAfter.graph)),signature:await b.journalModel.journalSignature(current),backup,exportMs,audit:await b.audit()};
 });
 expect(snapshot.entries).toBe(count);expect(snapshot.versions).toBe(count+100);expect(snapshot.drafts).toBe(0);expect(snapshot.originalsIntact).toBe(true);expect(snapshot.unicodeIntact).toBe(true);expect(snapshot.graphUnchanged).toBe(true);expect(snapshot.audit.logicalBytes).toBe(snapshot.audit.persistedBytes);
 const separate=await browser.newContext();try {
  await harness(separate);const target=await separate.newPage();await ready(target);
  const restored=await target.evaluate(async text=>{const b=window.PCGSBackend;const before=await b.journal.readJournal();const start=performance.now();await b.journal.restoreJournalBackup(await b.journal.parseJournalBackup(text),await b.journal.readRestoreToken());const current=await b.journal.readJournal();return {emptyBefore:before.entries.length===0,entries:current.entries.length,versions:current.versions.length,graphSignature:await b.sha256(b.canonicalJson((await b.library.loadLibrary()).graph)),signature:await b.journalModel.journalSignature(current),restoreMs:performance.now()-start};},snapshot.backup);
  expect(restored.emptyBefore).toBe(true);expect(restored.entries).toBe(count);expect(restored.versions).toBe(count+100);expect(restored.signature).toBe(snapshot.signature);expect(restored.graphSignature).toBe(snapshot.graphSignature);
  await info.attach('journal-load',{body:JSON.stringify({seeded,entries:snapshot.entries,versions:snapshot.versions,backupBytes:Buffer.byteLength(snapshot.backup),exportMs:snapshot.exportMs,restoreMs:restored.restoreMs,audit:snapshot.audit}),contentType:'application/json'});
 } finally{await separate.close();}
 expect(await page.evaluate(async()=>window.PCGSBackend.journalModel.journalSignature(await window.PCGSBackend.journal.readJournal()))).toBe(snapshot.signature);
});

for(const count of [1000,5000,10000])test(`${count} nodes / ${count*5} evidenced relations: persist, export, validate`,async({page},info)=>{
 const result=await page.evaluate(async count=>{
  const b=window.PCGSBackend,start=performance.now(),graph=await b.denseGraph(count,count*5),graphBytes=b.journalModel.byteSize(graph);
  const candidate={...b.graphModel.emptyLibrary(),revision:1,graph};await b.library.saveLibrary(candidate,0);const saveMs=performance.now()-start;
  const readStart=performance.now(),loaded=await b.library.loadLibrary(),loadMs=performance.now()-readStart;
  const exportStart=performance.now(),backup=await b.graphModel.exportBackup(loaded),parsed=await b.graphModel.importDocument(backup,'graph.json'),roundtripMs=performance.now()-exportStart;
  const merged=await b.graphModel.mergeGraphs(loaded.graph,parsed.graph);
  const invalid=structuredClone(loaded);invalid.revision++;invalid.graph.edges[0]!.sourceId='missing-node';
  let refused=false;try{await b.library.saveLibrary(invalid,loaded.revision);}catch{refused=true;}
  const actual=await b.library.loadLibrary();
  return {graphBytes,saveMs,loadMs,roundtripMs,backupBytes:new TextEncoder().encode(backup).length,nodes:actual.graph.nodes.length,edges:actual.graph.edges.length,evidence:actual.graph.evidence.length,roundtripExact:b.canonicalJson(parsed.graph)===b.canonicalJson(graph),idempotentCounts:merged.nodes.length===count&&merged.edges.length===count*5,refused,unchangedAfterFailure:b.canonicalJson(loaded)===b.canonicalJson(actual)};
 },count);
 expect(result.graphBytes).toBeLessThanOrEqual(20*1024*1024);expect(result.nodes).toBe(count);expect(result.edges).toBe(count*5);expect(result.evidence).toBe(count*5);expect(result.roundtripExact).toBe(true);expect(result.idempotentCounts).toBe(true);expect(result.refused).toBe(true);expect(result.unchangedAfterFailure).toBe(true);
 await info.attach('graph-load',{body:JSON.stringify(result),contentType:'application/json'});
});

test('500 simultaneous unique commits are durable and do not advance graph revision',async({page},info)=>{
 await page.evaluate(async()=>{const b=window.PCGSBackend;await b.library.saveLibrary({...b.graphModel.emptyLibrary(),revision:1,graph:await b.denseGraph(1000,1000)},0);});
 const result=await page.evaluate(async()=>{const b=window.PCGSBackend,before=await b.library.loadLibrary(),start=performance.now();const settled=await Promise.allSettled(Array.from({length:500},(_,i)=>b.journal.commitJournal(b.draft(i))));const current=await b.journal.readJournal(),after=await b.library.loadLibrary();return {fulfilled:settled.filter(s=>s.status==='fulfilled').length,errors:settled.flatMap(s=>s.status==='rejected'?[String(s.reason)]:[]),entries:current.entries.length,versions:current.versions.length,graphUnchanged:b.canonicalJson(before)===b.canonicalJson(after),totalMs:performance.now()-start,audit:await b.audit()};});
 expect(result.errors).toEqual([]);expect(result.fulfilled).toBe(500);expect(result.entries).toBe(500);expect(result.versions).toBe(500);expect(result.graphUnchanged).toBe(true);
 await info.attach('concurrent-load',{body:JSON.stringify(result),contentType:'application/json'});
});

test('eight tabs racing the same revision retain losing drafts; library CAS has one winner',async({page,context},info)=>{
 await page.evaluate(async()=>{await window.PCGSBackend.journal.commitJournal(window.PCGSBackend.draft(0));});
 const tabs=[page];try{
  for(let i=1;i<8;i++){const tab=await context.newPage();tabs.push(tab);await ready(tab);}
  const drafts=await Promise.all(tabs.map((tab,i)=>tab.evaluate(async i=>{const b=window.PCGSBackend,data=await b.journal.readJournal(),entry=data.entries[0]!,old=data.versions[0]!;const draft={...b.journalModel.newDraft(entry,old),body:`并发版本 ${i}，失去竞争也保留此原文。`};await b.journal.saveDraft(draft);return draft;},i)));
  const results=await Promise.all(tabs.map((tab,i)=>tab.evaluate(async draft=>{try{await window.PCGSBackend.journal.commitJournal(draft,draft);return true;}catch{return false;}},drafts[i]!)));
  expect(results.filter(Boolean)).toHaveLength(1);
  const actual=await page.evaluate(()=>window.PCGSBackend.journal.readJournal());expect(actual.entries).toHaveLength(1);expect(actual.versions).toHaveLength(2);expect(actual.drafts.map(d=>d.body).sort()).toEqual(drafts.filter((_,i)=>!results[i]).map(d=>d.body).sort());
  const cas=await Promise.all(tabs.map((tab,i)=>tab.evaluate(async i=>{const b=window.PCGSBackend,library={...b.graphModel.emptyLibrary(),revision:1,updatedAt:new Date(1760000000000+i).toISOString()};try{await b.library.saveLibrary(library,0);return true;}catch{return false;}},i)));expect(cas.filter(Boolean)).toHaveLength(1);
  await info.attach('cross-tab',{body:JSON.stringify({tabs:8,journalWinners:1,retainedDrafts:7,libraryWinners:1}),contentType:'application/json'});
 }finally{for(const tab of tabs.slice(1))await tab.close();}
});

test('quota exception after partial transaction work rolls back content and counters',async({page})=>{
 const result=await page.evaluate(async()=>{
  const b=window.PCGSBackend;await b.journal.commitJournal(b.draft(0));const current=await b.journal.readJournal(),entry=current.entries[0]!,old=current.versions[0]!,draft={...b.journalModel.newDraft(entry,old),body:'失败事务内的新原文'};await b.journal.saveDraft(draft);
  const before=await b.audit(),oldPut=IDBObjectStore.prototype.put;let failure='';
  try{IDBObjectStore.prototype.put=function(...args:Parameters<IDBObjectStore['put']>){if(this.name==='journalVersions')throw new DOMException('synthetic quota after counter writes','QuotaExceededError');return oldPut.apply(this,args);};await b.journal.commitJournal(draft,draft);}catch(error){failure=String(error);}finally{IDBObjectStore.prototype.put=oldPut;}
  const after=await b.audit(),actual=await b.journal.readJournal();return {failure,before,after,entries:actual.entries.length,versions:actual.versions.length,oldBodyIntact:actual.versions[0]!.rawContent===old.rawContent,draftRetained:actual.drafts[0]!.body===draft.body};
 });
 expect(result.failure).toContain('quota');expect(result.before).toEqual(result.after);expect(result.entries).toBe(1);expect(result.versions).toBe(1);expect(result.oldBodyIntact).toBe(true);expect(result.draftRetained).toBe(true);
});

test('real 20MiB application budget refuses extra version without losing old data',async({page},info)=>{
 const result=await page.evaluate(async()=>{
  const b=window.PCGSBackend;let draft={...b.draft(0),body:'0 '+'x'.repeat(190000)},entry=await b.journal.commitJournal(draft),rejected=false,reason='',before=await b.audit();
  for(let i=1;i<120;i++){
   draft={...draft,id:`capacity-${i}`,entryId:entry.id,baseRevision:entry.revision,body:`${i} `+'x'.repeat(190000)};before=await b.audit();
   try{entry=await b.journal.commitJournal(draft);}catch(error){rejected=true;reason=String(error);break;}
  }
  const after=await b.audit(),data=await b.journal.readJournal(),backup=await b.journal.exportJournalBackup(),parsed=await b.journal.parseJournalBackup(backup);
  return {rejected,reason,before,after,entryRevision:data.entries[0]!.revision,latestBody:data.versions.find(v=>v.id===data.entries[0]!.latestEpisodeId)!.rawContent,expectedLatestRevision:entry.revision,backupBytes:new TextEncoder().encode(backup).length,roundtripSignature:await b.journalModel.journalSignature(parsed.journal),signature:await b.journalModel.journalSignature(data)};
 });
 expect(result.rejected).toBe(true);expect(result.reason).toContain('20MiB');expect(result.after).toEqual(result.before);expect(result.after.logicalBytes).toBeGreaterThan(19*1024*1024);expect(result.entryRevision).toBe(result.expectedLatestRevision);expect(result.latestBody.startsWith(`${result.entryRevision-1} `)).toBe(true);expect(result.roundtripSignature).toBe(result.signature);
 await info.attach('journal-capacity',{body:JSON.stringify({...result,latestBody:undefined,signature:undefined,roundtripSignature:undefined}),contentType:'application/json'});
});

test('permanent deletion purges sole-source relation, history and delayed drafts',async({page})=>{
 const result=await page.evaluate(async()=>{
  const b=window.PCGSBackend,secret='合成删除原文：所有版本与引用必须清除。',draft={...b.draft(0),body:secret},entry=await b.journal.commitJournal(draft),data=await b.journal.readJournal(),version=data.versions[0]!;
  let graph=await b.graphModel.writeNode(b.graphModel.emptyGraph(),{title:'A',body:'',type:'concept',community:'',source:''});graph=await b.graphModel.writeNode(graph,{title:'B',body:'',type:'concept',community:'',source:''});
  graph=await b.graphModel.addRelation(graph,{sourceId:graph.nodes[0]!.id,targetId:graph.nodes[1]!.id,relation:'related',weight:.5,confidence:.5,evidence:secret});
  const relation=graph.edges[0]!,evidence=graph.evidence[0]!;graph.episodes=[version];graph.evidence=[{...evidence,episodeId:version.id,evidenceText:secret,offsets:{start:0,end:secret.length},metadata:{journalEntryId:entry.id}}];
  const library={...b.graphModel.emptyLibrary(),graph,revision:1,undo:[{graph:structuredClone(graph),label:'historical source',at:new Date().toISOString()}]};await b.library.saveLibrary(library,0);
  const late={...b.journalModel.newDraft(entry,version),body:'不得复活的延迟写入'};await b.journal.saveDraft(late);await b.journal.permanentlyDelete(entry.id);
  const after=await b.library.loadLibrary(),journal=await b.journal.readJournal();let blocked=0;for(const write of [()=>b.journal.saveDraft(late,late),()=>b.journal.commitJournal(late,late)])try{await write();}catch{blocked++;}
  return {nodes:after.graph.nodes.length,remainingRelation:after.graph.edges.some(e=>e.id===relation.id),originalRemoved:!JSON.stringify(after).includes(secret),entries:journal.entries.length,versions:journal.versions.length,drafts:journal.drafts.length,blocked};
 });
 expect(result.nodes).toBe(2);expect(result.remainingRelation).toBe(false);expect(result.originalRemoved).toBe(true);expect(result.entries).toBe(0);expect(result.versions).toBe(0);expect(result.drafts).toBe(0);expect(result.blocked).toBe(2);
});

test('100 permanent deletions from 1k records keep other records and exact quota counter',async({page},info)=>{
 await page.evaluate(()=>window.PCGSBackend.populate(1000));
 const result=await page.evaluate(async()=>{const b=window.PCGSBackend,data=await b.journal.readJournal(),victims=data.entries.slice(0,100),victimIds=new Set(victims.map(v=>v.id)),start=performance.now();for(const entry of victims)await b.journal.permanentlyDelete(entry.id);const after=await b.journal.readJournal();return {totalMs:performance.now()-start,audit:await b.audit(),unrelatedIntact:data.versions.filter(v=>!victimIds.has(String(v.metadata.journalEntryId))).every(v=>after.versions.some(a=>a.id===v.id&&a.rawContent===v.rawContent&&a.contentHash===v.contentHash)),entries:after.entries.length,versions:after.versions.length};});
 expect(result.entries).toBe(900);expect(result.versions).toBe(900);expect(result.unrelatedIntact).toBe(true);expect(result.audit.tombstones).toBe(100);expect(result.audit.logicalBytes).toBe(result.audit.persistedBytes);
 await info.attach('bulk-delete',{body:JSON.stringify(result),contentType:'application/json'});
});

test('persistent browser restart retains 1k records, draft and deletion marker',async({},info)=>{
 const profile=info.outputPath('temporary-profile');let persistent=await chromium.launchPersistentContext(profile,{channel:'chromium'});
 try{
  await harness(persistent);let page=await persistent.newPage();await ready(page);await page.evaluate(()=>window.PCGSBackend.populate(1000));
  const before=await page.evaluate(async()=>{const b=window.PCGSBackend,data=await b.journal.readJournal();await b.journal.permanentlyDelete(data.entries[0]!.id);await b.journal.saveDraft({...b.draft(99999),body:'进程关闭前的未保存草稿 🌱'});return {signature:await b.journalModel.journalSignature(await b.journal.readJournal()),audit:await b.audit()};});
  await persistent.close();persistent=await chromium.launchPersistentContext(profile,{channel:'chromium'});await harness(persistent);page=await persistent.newPage();await ready(page);
  const after=await page.evaluate(async()=>{const b=window.PCGSBackend;return {signature:await b.journalModel.journalSignature(await b.journal.readJournal()),audit:await b.audit()};});expect(after).toEqual(before);expect(after.audit.entries).toBe(999);expect(after.audit.drafts).toBe(1);expect(after.audit.tombstones).toBe(1);
  await info.attach('process-restart',{body:JSON.stringify({entries:999,drafts:1,tombstones:1,mode:'graceful Chromium restart; not OS force-kill'}),contentType:'application/json'});
 }finally{await persistent.close();}
});
