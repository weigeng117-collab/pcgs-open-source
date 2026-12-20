import {afterEach,it,expect,vi} from 'vitest';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import path from 'node:path';
import {DeviceStore} from '@/modules/data-retrieval/sync/server-store';
import {versionFor,newDraft} from '@/modules/data-retrieval/journal/model';
import {previewExtraction,runExtraction} from './service';
import * as extraction from './extraction';
const dirs:string[]=[],stores:DeviceStore[]=[];const oldConfig=process.env.PCGS_DEEPSEEK_CONFIG,oldSynthetic=process.env.PCGS_SYNTHETIC;
afterEach(()=>{vi.restoreAllMocks();for(const s of stores.splice(0))s.close();for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true});if(oldConfig===undefined)delete process.env.PCGS_DEEPSEEK_CONFIG;else process.env.PCGS_DEEPSEEK_CONFIG=oldConfig;if(oldSynthetic===undefined)delete process.env.PCGS_SYNTHETIC;else process.env.PCGS_SYNTHETIC=oldSynthetic;});
async function setup(){const root=path.resolve('.artifacts/unit-ai');mkdirSync(root,{recursive:true});const dir=mkdtempSync(path.join(root,'case-'));dirs.push(dir);const s=new DeviceStore(dir);stores.push(s);const keyFile=path.join(dir,'key');writeFileSync(keyFile,'synthetic-only-key',{mode:0o600});const file=path.join(dir,'config.json');writeFileSync(file,JSON.stringify({keyFile,settings:{model:'synthetic',enabled:true,monthlyBudgetRmb:1,perRequestBudgetRmb:.5,inputRmbPerMillion:2,outputRmbPerMillion:8,maxOutputTokens:1000,priceCheckedAt:'2026-10-01'}}),{mode:0o600});process.env.PCGS_DEEPSEEK_CONFIG=file;process.env.PCGS_SYNTHETIC='1';const ep=await versionFor({...newDraft(),body:'我打算明天使用方法 M。'}),id=String(ep.metadata.journalEntryId),deviceId=crypto.randomUUID(),entry={id,dateKey:'2026-10-01',timezone:'Asia/Shanghai',createdAt:ep.recordedAt,updatedAt:ep.recordedAt,revision:1,latestEpisodeId:ep.id};await s.exchange([{kind:'revision',opId:crypto.randomUUID(),deviceId,entryId:id,entry,episode:ep,parents:[]}],deviceId,0);const preview=()=>previewExtraction(s,deviceId,[{sourceId:ep.id,start:0,end:ep.rawContent.length}]);return {s,ep,id,deviceId,preview};}
it('requires explicit preview, charges once, repeat result reuses receipt without another provider call',async()=>{const {s,ep,deviceId,preview}=await setup();let calls=0;const fake:typeof fetch=async()=>{calls++;return Response.json({model:'synthetic',choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:[{sourceId:ep.id,quote:ep.rawContent,statement:'计划使用方法 M',kind:'action',epistemic:'planned'}]})}}],usage:{prompt_tokens:20,completion_tokens:10,total_tokens:30}});};const first=await preview();const a=await runExtraction(s,deviceId,first.ticket,undefined,fake);const second=await preview();const b=await runExtraction(s,deviceId,second.ticket,undefined,fake);expect(a).toEqual(b);expect(calls).toBe(1);expect(JSON.stringify(s.db.prepare('SELECT data FROM metadata').all())).not.toContain('synthetic-only-key');});
it('revocation after preview prevents sending and revocation during request rejects late result',async()=>{const {s,id,deviceId,preview}=await setup(),p=await preview();await s.exchange([{kind:'permission',opId:crypto.randomUUID(),deviceId,entryId:id,value:false,parents:[]}],deviceId,0);let calls=0;await expect(runExtraction(s,deviceId,p.ticket,undefined,async()=>{calls++;return Response.json({});})).rejects.toThrow('撤销');expect(calls).toBe(0);});
it('unknown timeout cost is reserved and same task is never automatically retried',async()=>{const {s,deviceId,preview}=await setup();let calls=0;const fake:typeof fetch=async()=>{calls++;throw Error('synthetic network timeout');};const p=await preview();await expect(runExtraction(s,deviceId,p.ticket,undefined,fake)).rejects.toThrow('可能已计费');const q=await preview();await expect(runExtraction(s,deviceId,q.ticket,undefined,fake)).rejects.toThrow('未自动重试');expect(calls).toBe(1);});
it('permanent deletion purges saved extraction quotes while retaining content-free billing receipt',async()=>{const {s,ep,id,deviceId,preview}=await setup();const p=await preview();await runExtraction(s,deviceId,p.ticket,undefined,async()=>Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:[{sourceId:ep.id,quote:ep.rawContent,statement:'计划',kind:'action',epistemic:'planned'}]})}}],usage:{prompt_tokens:1,completion_tokens:1,total_tokens:2}}));await s.exchange([{kind:'delete',opId:crypto.randomUUID(),deviceId,entryId:id}],deviceId,0);expect(JSON.stringify(s.db.prepare('SELECT data FROM metadata').all())).not.toContain(ep.rawContent);expect(JSON.stringify(s.db.prepare('SELECT data FROM metadata').all())).toContain('source-removed');});

it('permission withdrawn while provider is running rejects its late candidate',async()=>{const {s,ep,id,deviceId,preview}=await setup(),p=await preview();let calls=0;await expect(runExtraction(s,deviceId,p.ticket,undefined,async()=>{calls++;await s.exchange([{kind:'permission',opId:crypto.randomUUID(),deviceId,entryId:id,value:false,parents:[]}],deviceId,0);return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify({items:[{sourceId:ep.id,quote:ep.rawContent,statement:'计划',kind:'action',epistemic:'planned'}]})}}],usage:{prompt_tokens:1,completion_tokens:1,total_tokens:2}});})).rejects.toThrow('未接纳');expect(calls).toBe(1);expect(JSON.stringify(s.db.prepare('SELECT data FROM metadata').all())).not.toContain('candidates');});
it('insufficient monthly budget prevents the provider call',async()=>{const {s,deviceId,preview}=await setup();s.db.prepare('INSERT INTO metadata VALUES(?,?)').run(`ai-budget:${new Date().toISOString().slice(0,7)}`,JSON.stringify({reservedRmb:1}));const p=await preview();let calls=0;await expect(runExtraction(s,deviceId,p.ticket,undefined,async()=>{calls++;return Response.json({});})).rejects.toThrow('本月费用');expect(calls).toBe(0);});

it.each(['permission','revision','deletion','expiry','configuration'] as const)('%s changed during async fingerprinting prevents sending and budget reservation',async change=>{
 const {s,ep,id,deviceId,preview}=await setup(),p=await preview();
 const fingerprint=extraction.inputFingerprint;
 let release!:()=>void,entered!:()=>void;
 const paused=new Promise<void>(resolve=>{release=resolve;}),started=new Promise<void>(resolve=>{entered=resolve;});
 vi.spyOn(extraction,'inputFingerprint').mockImplementation(async(...args)=>{const result=await fingerprint(...args);entered();await paused;return result;});
 let calls=0;
 const pending=runExtraction(s,deviceId,p.ticket,undefined,async()=>{calls++;return Response.json({});});
 await started;
 if(change==='permission')await s.exchange([{kind:'permission',opId:crypto.randomUUID(),deviceId,entryId:id,value:false,parents:[]}],deviceId,0);
 else if(change==='deletion')await s.exchange([{kind:'delete',opId:crypto.randomUUID(),deviceId,entryId:id}],deviceId,0);
 else if(change==='expiry')vi.spyOn(Date,'now').mockReturnValue(Date.now()+300001);
 else if(change==='configuration'){
  const file=process.env.PCGS_DEEPSEEK_CONFIG!,config=JSON.parse(readFileSync(file,'utf8'));
  writeFileSync(file,JSON.stringify({...config,settings:{...config.settings,model:'changed-synthetic-model'}}));
 }
 else {
  const entry=s.record(id)!.entry,updated=await versionFor({...newDraft(entry,ep),body:'新的合成正文'});
  await s.exchange([{kind:'revision',opId:crypto.randomUUID(),deviceId,entryId:id,entry:{...entry,revision:2,latestEpisodeId:updated.id},episode:updated,parents:[ep.id]}],deviceId,0);
 }
 release();
 const failure=await pending.catch(error=>error);
 expect(calls).toBe(0);
 expect(failure).toBeInstanceOf(Error);
 expect(failure.message).toContain(change==='expiry'?'过期':change==='configuration'?'模型':'来源');
 expect(s.db.prepare("SELECT id FROM metadata WHERE id LIKE 'ai-job:%' OR id LIKE 'ai-budget:%'").all()).toEqual([]);
});
