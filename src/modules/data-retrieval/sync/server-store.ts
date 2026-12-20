import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,chmodSync} from 'node:fs';
import path from 'node:path';
import {randomBytes,createHash} from 'node:crypto';
import type {Episode} from '@/contracts';
import {canonicalJson,sha256} from '@/modules/graph-core/m3/json';
import {JOURNAL_LIMIT,type JournalEntry} from '../journal/model';
import {readMacGraph,graphWire} from './graph';
import {purgeJournalSource} from '../journal/model';
import {stateFor,validateOperation,type SyncSnapshot,type RecordState} from './protocol';
import type {CompactOperation} from './order';
type Row={id:string;data:string};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
export class DeviceStore {
 readonly db:DatabaseSync;
 constructor(directory:string){mkdirSync(directory,{recursive:true,mode:0o700});chmodSync(directory,0o700);const file=path.join(directory,'pcgs-devices.sqlite');this.db=new DatabaseSync(file);chmodSync(file,0o600);this.db.exec(`PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS entries(id TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY,entryId TEXT NOT NULL,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS operations(id TEXT PRIMARY KEY,entryId TEXT NOT NULL,kind TEXT NOT NULL,data TEXT NOT NULL,digest TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,entryId TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS deleted(id TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,label TEXT NOT NULL,tokenHash TEXT NOT NULL UNIQUE,owner INTEGER NOT NULL,revoked INTEGER NOT NULL DEFAULT 0);
 CREATE TABLE IF NOT EXISTS pairing(hash TEXT PRIMARY KEY,expires INTEGER NOT NULL,owner INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS metadata(id TEXT PRIMARY KEY,data TEXT NOT NULL);`);}
 close(){this.db.close();}
 createPairing(owner=false){const code=randomBytes(12).toString('hex');this.db.prepare('DELETE FROM pairing WHERE expires < ?').run(Date.now());this.db.prepare('INSERT INTO pairing VALUES(?,?,?)').run(hash(code),Date.now()+10*60000,owner?1:0);return {code,expiresAt:new Date(Date.now()+10*60000).toISOString()};}
 pair(code:string,id:string,label:string){const row=this.db.prepare('SELECT expires,owner FROM pairing WHERE hash=?').get(hash(code)) as {expires:number;owner:number}|undefined;if(!row||row.expires<Date.now())throw Error('配对码无效或过期');if(this.db.prepare('SELECT id FROM devices WHERE id=?').get(id))throw Error('设备身份已经使用；请在原设备保留凭据或建立新身份');const token=randomBytes(32).toString('base64url');this.db.exec('BEGIN IMMEDIATE');try{this.db.prepare('INSERT INTO devices(id,label,tokenHash,owner) VALUES(?,?,?,?)').run(id,label,hash(token),row.owner);this.db.prepare('DELETE FROM pairing WHERE hash=?').run(hash(code));this.db.exec('COMMIT');return {deviceId:id,token,owner:Boolean(row.owner)};}catch(e){this.db.exec('ROLLBACK');throw e;}}
 authenticate(token:string){const d=this.db.prepare('SELECT id,label,owner FROM devices WHERE tokenHash=? AND revoked=0').get(hash(token)) as {id:string;label:string;owner:number}|undefined;if(!d)throw Error('设备未配对或已撤销');return {...d,owner:Boolean(d.owner)};}
 listDevices(){return this.db.prepare('SELECT id,label,owner,revoked FROM devices ORDER BY id').all();}
 revoke(id:string){this.db.prepare('UPDATE devices SET revoked=1 WHERE id=?').run(id);}
 cursor(){return Number((this.db.prepare('SELECT COALESCE(MAX(seq),0) AS n FROM events').get() as {n:number}).n);}
 deletedIds(){return (this.db.prepare('SELECT id FROM deleted ORDER BY id').all() as {id:string}[]).map(r=>r.id);}
 record(entryId:string):RecordState|undefined{
  const row=this.db.prepare('SELECT id,data FROM entries WHERE id=?').get(entryId) as Row|undefined;if(!row)return;
  const versions=(this.db.prepare('SELECT id,data FROM versions WHERE entryId=? ORDER BY id').all(entryId) as Row[]).map(r=>JSON.parse(r.data) as Episode);
  const ops=(this.db.prepare("SELECT id,data FROM operations WHERE entryId=? AND kind IN ('revision','status','permission') ORDER BY id").all(entryId) as Row[]).map(r=>JSON.parse(r.data) as CompactOperation);
  const state=stateFor(JSON.parse(row.data) as JournalEntry,versions,ops.filter(o=>o.kind==='status') as RecordState['statusOps'],ops.filter(o=>o.kind==='permission') as RecordState['permissionOps']);
  // The compact log already holds the header for each version, without another body copy.
  // Project the selected head's date, including records cached by the older implementation.
  const header=ops.find(o=>o.kind==='revision'&&o.episode===state.entry.latestEpisodeId);
  if(header?.kind==='revision')state.entry={...state.entry,dateKey:header.entry.dateKey,timezone:header.entry.timezone};
  return state;
 }
 snapshot(after=0,ack:string[]=[]):SyncSnapshot{if(after>this.cursor())throw Error('同步游标超出服务历史，请重新配对恢复');const ids=after===0?(this.db.prepare('SELECT id FROM entries ORDER BY id').all() as {id:string}[]).map(r=>r.id):(this.db.prepare('SELECT DISTINCT entryId AS id FROM events WHERE seq>? ORDER BY entryId').all(after) as {id:string}[]).map(r=>r.id);return {cursor:this.cursor(),records:ids.flatMap(id=>{const r=this.record(id);return r?[r]:[];}),deletedEntryIds:this.deletedIds(),ack};}
 async exchange(raw:unknown[],deviceId:string,after:number){if(raw.length>50)throw Error('每批最多50项操作');const ops=await Promise.all(raw.map(validateOperation));if(ops.some(o=>o.deviceId!==deviceId))throw Error('操作设备与鉴权身份不一致');const digests=await Promise.all(ops.map(o=>sha256(canonicalJson(o))));const ack:string[]=[];this.db.exec('BEGIN IMMEDIATE');try{
  let pending=ops.map((op,i)=>({op,digest:digests[i]!}));let progress=true;
  while(progress&&pending.length){progress=false;const next:typeof pending=[];for(const {op,digest} of pending){const previous=this.db.prepare('SELECT digest FROM operations WHERE id=?').get(op.opId) as {digest:string}|undefined;if(previous){if(previous.digest!==digest)throw Error('操作身份重用，内容冲突');ack.push(op.opId);progress=true;continue;}
   const dead=Boolean(this.db.prepare('SELECT id FROM deleted WHERE id=?').get(op.entryId));
   if(!dead&&op.kind==='revision'&&op.parents.some(id=>!(this.db.prepare('SELECT id FROM versions WHERE id=? AND entryId=?').get(id,op.entryId)))){next.push({op,digest});continue;}
   if(!dead&&(op.kind==='status'||op.kind==='permission')&&(!this.db.prepare('SELECT id FROM entries WHERE id=?').get(op.entryId)||op.parents.some(id=>!this.db.prepare('SELECT id FROM operations WHERE id=? AND entryId=? AND kind=?').get(id,op.entryId,op.kind)))){next.push({op,digest});continue;}
   if(op.kind==='delete'){const canonical=readMacGraph(this);if(canonical){const cleaned=purgeJournalSource(canonical.graph,op.entryId);this.db.prepare("UPDATE metadata SET data=? WHERE id='canonical-graph'").run(JSON.stringify(graphWire(cleaned)));}this.db.prepare('INSERT OR IGNORE INTO deleted VALUES(?)').run(op.entryId);this.db.prepare('DELETE FROM versions WHERE entryId=?').run(op.entryId);this.db.prepare('DELETE FROM entries WHERE id=?').run(op.entryId);for(const row of this.db.prepare("SELECT id,data FROM metadata WHERE id LIKE 'ai-job:%'").all() as Row[]){const job=JSON.parse(row.data);if(job.entryIds?.includes(op.entryId))this.db.prepare('UPDATE metadata SET data=? WHERE id=?').run(JSON.stringify({status:'source-removed',entryIds:job.entryIds,reservedRmb:job.reservedRmb,month:job.month}),row.id);}this.db.prepare('UPDATE operations SET data=? WHERE entryId=?').run('{}',op.entryId);}
   else if(!dead&&op.kind==='revision'){const old=this.db.prepare('SELECT data FROM versions WHERE id=?').get(op.episode.id) as {data:string}|undefined;if(old&&canonicalJson(JSON.parse(old.data))!==canonicalJson(op.episode))throw Error('不可变正文ID冲突');if(!old)this.db.prepare('INSERT INTO versions VALUES(?,?,?)').run(op.episode.id,op.entryId,canonicalJson(op.episode));const entry=this.record(op.entryId)?.entry;this.db.prepare('INSERT OR REPLACE INTO entries VALUES(?,?)').run(op.entryId,canonicalJson(entry?{...entry,revision:Math.max(entry.revision,op.entry.revision),updatedAt:op.entry.updatedAt}:op.entry));}
   // Operations carry only a version reference; removed source text never remains here.
   const compact=dead||op.kind==='delete'?{}:op.kind==='revision'?{...op,episode:op.episode.id}:op;
   this.db.prepare('INSERT INTO operations VALUES(?,?,?,?,?)').run(op.opId,op.entryId,op.kind,canonicalJson(compact),digest);this.db.prepare('INSERT INTO events(entryId) VALUES(?)').run(op.entryId);ack.push(op.opId);progress=true;
  }pending=next;}
  const bytes=Number((this.db.prepare('SELECT COALESCE(SUM(length(CAST(data AS BLOB))),0) AS n FROM versions').get() as {n:number}).n);if(bytes>JOURNAL_LIMIT-256*1024)throw Error('Mac 日记容量达到20MiB，请先备份');const result=this.snapshot(after,ack);this.db.exec('COMMIT');return result;
 }catch(e){this.db.exec('ROLLBACK');throw e;}}
}
