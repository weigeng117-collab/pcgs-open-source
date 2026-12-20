"use client";
import {useEffect,useMemo,useRef,useState} from "react";
import type {CameraState,M3DisplayRef,M3Intent} from "@/contracts";
import {createContextSession,type ContextSession,type SessionState} from "@/modules/interaction/m3";
import {M3Graph,RenderRuntime} from "@/modules/rendering/m3/graph";
import {fit,title} from "@/modules/rendering/m3/model";
import {Witness} from "@/modules/rendering/m3/witness";
import {ResourceLedger} from "@/modules/rendering/basic/basic-graph";
import {measureArea} from "@/modules/rendering/basic/viewport";
import {fixture,viewportBudget,type Sample} from "./fixture";
import styles from "@/modules/rendering/m3/web.module.css";
const initialCamera:CameraState={position:{x:0,y:0,z:60},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}};
const errors={"invalid-input":"输入无效，上一画面已保留。请选择重新取景恢复。","invalid-projection":"当前可见集合超出预算或包含冲突，请收起社区后重试。","layout-failed":"布局未完成，上一画面已保留，请重试。","expired-context":"上下文已过期，请重新取景。","camera-failed":"取景未完成，请确认可见区域后重新取景。",capacity:"返回历史已满，请先清理历史再继续。"};
export default function Lab(){
  const [sample,setSample]=useState<Sample>("F2"),[mounted,setMounted]=useState(true),[state,setState]=useState<SessionState|null>(null),[notice,setNotice]=useState("准备同一认知空间…"),[details,setDetails]=useState(false),[perf,setPerf]=useState<unknown>(null);
  const host=useRef<HTMLDivElement>(null),panel=useRef<HTMLDivElement>(null),session=useRef<ContextSession|null>(null),live=useRef<SessionState|null>(null),draft=useRef<M3Intent|null>(null),pendingSignature=useRef("");
  const runtime=useMemo(()=>new RenderRuntime(),[]),ledger=useMemo(()=>new ResourceLedger(),[]),signatures=useRef(new Map<string,string>()),sessions=useRef(0),animations=useRef(0);
  const [mobile,setMobile]=useState(false),historyDevices=useRef<M3Intent["budget"]["device"][]>([]);
  const occluders=()=>panel.current?[panel.current]:[];
  const area=()=>{if(!host.current)throw Error("场景未挂载");return measureArea(host.current,occluders());};
  const signature=()=>JSON.stringify(area());
  useEffect(()=>{
    let alive=true,owned:ContextSession|null=null,unsubscribe=()=>{};
    if(!mounted)return;
    const mobile=innerWidth<700,data=fixture(sample,mobile);draft.current=structuredClone(data.intent);signatures.current.clear();historyDevices.current=[];let previous:SessionState|null=null;
    const resize=()=>{if(!alive)return;setMobile(innerWidth<700);if(!owned)return;const next=signature();if(pendingSignature.current&&pendingSignature.current!==next){owned.cancel();setNotice("视口或面板已变化；已停止旧取景。请重新取景，返回仅恢复数值相机。");}pendingSignature.current=next;};
    const observer=new ResizeObserver(resize);if(host.current)observer.observe(host.current);window.addEventListener("resize",resize);visualViewport?.addEventListener("resize",resize);
    void createContextSession({graph:data.graph,policyKey:"web",policies:[{key:"web",layoutVersion:1,config:{coordinate:{sourceId:sample,seed:"m3-web-v1",context:"m3",spawnRadius:.8,anchorRadius:12},local:{backendRevision:"m2-c02-7c8ec53",maxTicks:600,maxMs:10000,sliceMs:8,alphaDecay:.06},anchorRevision:"membership-v1"}}],historyLimit:64,receiptLimit:66,
      resolveCamera:async input=>{if(input.signal.aborted||!alive)throw Error("已取消");const a=area();pendingSignature.current=JSON.stringify(a);return fit(input.projection,input.layout,a);},
      camera:input=>new Promise((resolve,reject)=>{
        if(!alive||input.signal.aborted){reject(Error("已取消"));return;}
        const stamp=signature();if(pendingSignature.current&&stamp!==pendingSignature.current){owned?.cancel();setNotice("有效视口已变化，请重新取景。");reject(Error("视口变化"));return;}const from=structuredClone(runtime.camera),start=performance.now(),duration=matchMedia("(prefers-reduced-motion: reduce)").matches?0:360;let done=false,raf=0;animations.current++;
        const finish=()=>{if(done)return;done=true;cancelAnimationFrame(raf);animations.current--;input.signal.removeEventListener("abort",abort);};
        const abort=()=>{finish();reject(Error("已取消"));};input.signal.addEventListener("abort",abort,{once:true});
        const step=()=>{if(done)return;if(!alive||input.signal.aborted){abort();return;}if(stamp!==signature()){finish();owned?.cancel();setNotice("视口或遮挡已变化，旧取景已停止。请重新取景。");reject(Error("视口变化"));return;}
          const t=duration===0?1:Math.min(1,(performance.now()-start)/duration),k=t*t*(3-2*t),c=structuredClone(input.camera);
          for(const part of ["position","target","up"] as const)for(const axis of ["x","y","z"] as const)c[part][axis]=from[part][axis]+(input.camera[part][axis]-from[part][axis])*k;
          if(!input.progress(input.identity,c)||input.signal.aborted||!alive){abort();return;}runtime.move(c);
          if(t===1){finish();resolve({identity:input.identity,camera:structuredClone(input.camera)});}else raf=requestAnimationFrame(step);
        };raf=requestAnimationFrame(step);
      }),
    }).then(async s=>{
      owned=s;sessions.current++;if(!alive){await s.dispose();sessions.current--;return;}session.current=s;
      unsubscribe=s.subscribe(next=>{
        if(!alive||next.generation!==s.read().generation)return;
        // Mirror only history budget classes, never restore/mutate a saved context here.
        if(next.committed?.generation!==previous?.committed?.generation){
          if(previous?.committed&&next.backDepth>previous.backDepth)historyDevices.current.push(previous.committed.context.intent.budget.device);
          else if(previous&&next.backDepth<previous.backDepth)historyDevices.current.length=next.backDepth;
        }else if(previous&&next.backDepth<previous.backDepth)historyDevices.current.splice(0,previous.backDepth-next.backDepth);
        previous=next;live.current=next;setState(next);
        // Only the current idle generation reconciles the actual render camera. Old abort
        // handlers stop their own RAF; they cannot overwrite a replacement transaction.
        if(!next.pending)runtime.move(structuredClone(next.committed?.context.camera??initialCamera));
        if(next.error)setNotice(errors[next.error]);if(next.committed&&!next.pending){draft.current=structuredClone(next.committed.context.intent);const id=JSON.stringify(next.committed.context);const known=signatures.current.get(id);if(known&&known!==signature()&&!next.error)setNotice("返回已恢复数值相机；视口已变化，不是原像素位置。可选择重新取景。");else{if(!known)signatures.current.set(id,signature());if(!next.error)setNotice("已提交；展开、收起与返回都在同一空间。");}}
      });
      await s.navigate({...data.intent,budget:viewportBudget(innerWidth<700)},initialCamera);
    }).catch(()=>{if(alive)setNotice("无法建立会话，请切换样本或重新挂载。");});
    // This ref is a lifetime counter shared by successive mounts, not a DOM reference.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return()=>{alive=false;observer.disconnect();window.removeEventListener("resize",resize);visualViewport?.removeEventListener("resize",resize);unsubscribe();session.current=null;live.current=null;if(owned)void owned.dispose().then(()=>{sessions.current--;});};
    // Session lifetime is dataset/mount scoped, never render scoped.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[sample,mounted,runtime]);
  useEffect(()=>{if(!session.current||!host.current)return;session.current.cancel();runtime.move(structuredClone(session.current.read().committed?.context.camera??initialCamera));pendingSignature.current=signature();setNotice("面板可见区域已变化；请重新取景后继续。返回不会自动改写相机。");},[details]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{window.__M3_WEB__={read:()=>structuredClone({state:live.current,screen:runtime.screen,resources:{...ledger.counts,sessions:sessions.current,animations:animations.current},performance:perf})};return()=>{delete window.__M3_WEB__;};},[runtime,ledger,perf]);
  function navigate(i:M3Intent){const next={...structuredClone(i),budget:viewportBudget(innerWidth<700)};draft.current=next;void session.current?.navigate(next,runtime.camera);}
  function back(){const s=session.current;if(!s)return;const device=historyDevices.current.at(-1);if(device&&device!==viewportBudget(innerWidth<700).device){s.cancel();setNotice("返回未执行：历史预算与当前视口不匹配。上下文和历史已保留，请重新取景或恢复原宽度再返回。");return;}void s.back();}
  function toggle(id:string){if(!draft.current)return;const i=structuredClone(draft.current);i.expandedCommunityIds=i.expandedCommunityIds.includes(id)?i.expandedCommunityIds.filter(x=>x!==id):[...i.expandedCommunityIds,id];navigate(i);}
  function pick(ref:M3DisplayRef){if(!draft.current)return;if(ref.kind==="supernode"){const n=live.current?.committed?.projection.graph.supernodes.find(n=>n.id===ref.id);if(n)toggle(n.communityId);}else navigate({...structuredClone(draft.current),selectedNodeId:ref.id,focusNodeId:ref.id,contextLandmarkIds:[...new Set([...draft.current.contextLandmarkIds,...(draft.current.focusNodeId?[draft.current.focusNodeId]:[])])]});}
  const frame=state?.committed??null,communityIds=sample==="1k"?["community-english","community-sea-career"]:sample==="typed"?["a","B"]:["A","B"];
  const budgetStale=Boolean(frame&&frame.context.intent.budget.device!==viewportBudget(mobile).device);
  function trimHistory(){const s=session.current;if(!s)return;const current=s.read().committed,id=current?JSON.stringify(current.context):null,origin=id?signatures.current.get(id):undefined;signatures.current.clear();if(id&&origin)signatures.current.set(id,origin);void s.discardOldest(s.read().backDepth);}
  function unmount(){setMounted(v=>!v);setState(null);}
  return <main className={styles.shell}><header className={styles.header}><div><span className={styles.eyebrow}>个人认知图谱 · 实验</span><h1>展开，仍在原处。</h1></div><label>验证样本 <select aria-label="验证样本" value={sample} onChange={e=>{setState(null);setSample(e.target.value as Sample);}}><option value="F2">共享节点 F2</option><option value="F3">纯社区 F3</option><option value="typed">同名类型</option><option value="1k">一千节点 · 英语与航海职业</option></select></label></header>
    <div className={styles.stage} ref={host} data-testid="m3-scene">{mounted?<M3Graph frame={budgetStale?null:frame} runtime={runtime} ledger={ledger} host={host} occluders={occluders} onPick={pick}/>:<p>场景已卸载，资源正在释放。</p>}{details&&<div className={styles.witness} ref={panel}>{frame&&<Witness projection={frame.projection}/>}</div>}</div>
    <section className={styles.controls}><div className={styles.actions}>{communityIds.map(id=><button key={id} disabled={!mounted} onClick={()=>toggle(id)}>{frame?.context.intent.expandedCommunityIds.includes(id)?"收起":"展开"} {title(id==="community-english"?"English":id==="community-sea-career"?"Sea Career":id)}</button>)}<button disabled={!mounted} onClick={back}>返回</button><button disabled={!mounted} onClick={()=>draft.current&&navigate(draft.current)}>重新取景</button><button onClick={()=>setDetails(v=>!v)}>{details?"关闭依据":"查看依据"}</button></div><p role="status" data-testid="m3-status">{budgetStale?"视口预算已变化；旧画面暂停，请重新取景。":state?.pending?`正在${state.pending.stage==="camera"?"取景":"更新"}，仍可返回。`:notice}</p><div className={styles.meta}><span>焦点 {title(frame?.projection.graph.nodes.find(n=>n.id===frame.context.intent.focusNodeId)?.title??"未指定")} · 历史 {state?.backDepth??0} · 可见 {frame?frame.projection.graph.nodes.length+frame.projection.graph.supernodes.length:0} · {state?.pending?"处理中":"空闲"}</span><button onClick={trimHistory}>清理历史</button><button onClick={unmount}>{mounted?"卸载场景":"挂载场景"}</button><button onClick={()=>{if(draft.current)void session.current?.navigate(draft.current,{...initialCamera,up:{x:0,y:0,z:0}});}}>验证输入错误</button><button onClick={()=>{runtime.measurement.begin();setPerf(null);}}>开始采样</button><button onClick={()=>{try{setPerf(runtime.measurement.end());}catch{setNotice("请先开始采样。");}}}>结束采样</button></div></section>
  </main>;
}
declare global{interface Window{__M3_WEB__?:{read():{state:SessionState|null;screen:RenderRuntime["screen"];resources:ResourceLedger["counts"]&{sessions:number;animations:number};performance:unknown}}}}
