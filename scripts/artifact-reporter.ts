import type {Reporter,TestCase,TestResult,FullResult,FullConfig} from '@playwright/test/reporter';
import {mkdirSync,writeFileSync,existsSync,readFileSync,unlinkSync} from 'node:fs';
import path from 'node:path';
// @ts-expect-error Runtime-only Node helper; no application dependency.
import {root,enforceBudget,bytes,budget} from './test-artifacts.cjs';
export default class ArtifactReporter implements Reporter{
 private results:unknown[]=[];
 private effective:unknown;
 private monitor?:ReturnType<typeof setInterval>;
 private overflow=false;
 private ownsLock=false;
 constructor(private options:{name:string}){}
 onBegin(config:FullConfig){
  this.effective=config.projects.map(p=>({name:p.name,outputDir:p.outputDir,video:p.use.video,screenshot:p.use.screenshot,trace:p.use.trace}));
  mkdirSync(root,{recursive:true});const lock=path.join(root,'.active');
  if(existsSync(lock)){const pid=Number(readFileSync(lock,'utf8'));let alive=false;try{process.kill(pid,0);alive=true;}catch{}if(alive)throw Error('Another evidence-managed run is active');unlinkSync(lock);}
  enforceBudget(this.options.name);writeFileSync(lock,String(process.pid),{flag:'wx'});this.ownsLock=true;
  this.monitor=setInterval(()=>{if(bytes(root)>budget&&!this.overflow){this.overflow=true;console.error('Artifact budget exceeded; interrupting this test run.');process.kill(process.pid,'SIGINT');}},2000);this.monitor.unref();
 }
 onTestEnd(test:TestCase,result:TestResult){
  const failed=result.status!==test.expectedStatus&&result.status!=='skipped';
  this.results.push({title:test.titlePath(),status:result.status,expectedStatus:test.expectedStatus,durationMs:result.duration,retry:result.retry,errors:result.errors.map(e=>e.message),attachments:result.attachments.flatMap<{name:string;data?:unknown;path?:string}>(a=>{
   // Successful binary media is never embedded or copied. Keep small factual JSON.
   if(a.contentType==='application/json'&&a.body&&a.body.length<=128*1024){try{return [{name:a.name,data:JSON.parse(a.body.toString())}];}catch{}}
   return failed&&a.path?[{name:a.name,path:a.path}]:[];
  })});
  enforceBudget(this.options.name);
 }
 onEnd(result:FullResult){
  if(!this.ownsLock)return;
  if(this.monitor)clearInterval(this.monitor);
  const out=path.join(root,this.options.name);mkdirSync(out,{recursive:true});writeFileSync(path.join(out,'summary.json'),JSON.stringify({status:result.status,startedAt:result.startTime,durationMs:result.duration,effective:this.effective,results:this.results},null,2));
  const lock=path.join(root,'.active');if(existsSync(lock)&&readFileSync(lock,'utf8')===String(process.pid))unlinkSync(lock);
  enforceBudget();
 }
}
