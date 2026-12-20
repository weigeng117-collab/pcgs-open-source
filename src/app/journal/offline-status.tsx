'use client';
import {useEffect,useState} from 'react';
import s from './journal.module.css';
export default function OfflineStatus(){
 const [status,setStatus]=useState('尚未准备离线启动'),[busy,setBusy]=useState(false),[usage,setUsage]=useState('');
 async function inspect(worker:ServiceWorker){return new Promise<boolean>((resolve)=>{const channel=new MessageChannel(),timer=setTimeout(()=>resolve(false),10000);channel.port1.onmessage=e=>{clearTimeout(timer);channel.port1.close();resolve(e.data?.ready===true);};worker.postMessage({type:'status'},[channel.port2]);});}
 useEffect(()=>{let alive=true;void navigator.serviceWorker?.getRegistration('/journal').then(async r=>{if(r?.active&&await inspect(r.active)&&alive)setStatus('离线记录已准备好 · 仅限此入口');}).catch(()=>{});void navigator.storage?.estimate().then(e=>{if(alive)setUsage(`本地占用约 ${((e.usage??0)/1048576).toFixed(1)} MiB`);});return()=>{alive=false;};},[]);
 async function prepare(){setBusy(true);try{if(!window.isSecureContext||!navigator.serviceWorker)throw Error('离线启动需要可信 HTTPS 或本机 localhost');const r=await navigator.serviceWorker.register('/journal-sw.js',{scope:'/journal',updateViaCache:'none'});if(r.waiting){setStatus('新版已下载；先保存并关闭记录页面，再重新打开');return;}const ready=await Promise.race([navigator.serviceWorker.ready,new Promise<never>((_,reject)=>setTimeout(()=>reject(Error('离线准备超时，请保持连接后重试')),30000))]);if(!ready.active||!await inspect(ready.active))throw Error('离线资源尚未完整，请保持连接后重试');setStatus('离线记录已准备好 · 仅限此入口');}catch(e){setStatus(String(e));}finally{setBusy(false);}}
 return <section className={s.backup} aria-label="离线准备"><h2>随身记录</h2><p aria-live="polite">{status}</p><button disabled={busy} onClick={()=>void prepare()}>{busy?'正在准备…':'准备离线记录'}</button><button onClick={async()=>{try{const granted=await navigator.storage?.persist();setUsage(granted?'浏览器已授予持久存储；仍请保留独立备份':'浏览器未授予持久存储；请保留独立备份');}catch{setUsage('无法申请持久存储');}}}>申请保留本机数据</button><p>{usage}</p><p>主屏幕与 Safari 请分别打开此页面准备。离线时可记录、回看和备份；图谱与同步需重新连接 Mac。</p></section>;
}
