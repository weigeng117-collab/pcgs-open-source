"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { LayoutSnapshot } from "@/contracts";
import { BasicGraph, ResourceLedger, type BasicGraphHandle } from "@/modules/rendering/basic/basic-graph";
import type { BasicFrame } from "@/modules/rendering/basic/input";
import { createSnapshot } from "@/modules/layout/basic/foundation";
import { measureLandmarkDrift } from "@/modules/layout/basic/mental-map";
import { LocalSolver, type RunReport, type Phase } from "@/modules/layout/local/solver";
import { threeBackend, candidateResources } from "@/modules/layout/local/three-backend";
import { fixture } from "./fixture";
import { LayoutCache, cacheMessages, normalRunPolicy, type CacheState } from "./cache";
import styles from "./lab.module.css";

const phaseNames:Record<Phase,string>={idle:"待求解",loading:"初始化中",running:"局部求解中",settled:"已收敛并释放",budget:"预算耗尽，未收敛",stopped:"已停止",error:"求解失败",empty:"无需求解"};
const subscribe=(notify:()=>void)=>{const q=matchMedia("(max-width:700px)");q.addEventListener("change",notify);return()=>q.removeEventListener("change",notify);};
class Owners {
  engines:LocalSolver[]=[];
  add(engine:LocalSolver){this.engines=this.engines.filter(e=>Object.values(e.resources).some(Boolean));this.engines.push(engine);}
}

function Session({sample,mobile,ledger,pool,onToggle,attached,restore}:{sample:number;mobile:boolean;ledger:ResourceLedger;pool:Owners;onToggle:()=>void;attached:boolean;restore:boolean}) {
  const data=useMemo(()=>fixture(sample,mobile),[sample,mobile]);
  const [added,setAdded]=useState(false),[committed,setCommitted]=useState(data.baseline),[preview,setPreview]=useState<LayoutSnapshot|null>(null);
  const [report,setReport]=useState<RunReport|null>(null),[selected,setSelected]=useState<string|null>(null);
  const cache=useMemo(()=>new LayoutCache(data,()=>window.localStorage),[data]);
  const [cacheState,setCacheState]=useState<CacheState>("reading");
  const latest=useRef({added:false,snapshot:data.baseline,ready:false});
  const engine=useRef<LocalSolver|null>(null),token=useRef(0),renderer=useRef<BasicGraphHandle>(null),panel=useRef<HTMLElement>(null);
  const graph=added?data.full:data.initial;
  const frame:BasicFrame=useMemo(()=>({graph,layout:preview??committed,view:{selectedNodeId:selected,focusNodeId:null,lod:1,expandedCommunityIds:[],searchQuery:"",history:[],camera:{position:{x:0,y:0,z:mobile?85:55},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}}},presentation:{mobile,nodeLimit:data.cap,labelLimit:4,labelIds:[data.boundaryIds[0]!]} }),[graph,preview,committed,selected,mobile,data]);
  function stop(){token.current++;engine.current?.stop();setReport(engine.current?.diagnostics().report??null);setPreview(null);}
  function publish(snapshot:LayoutSnapshot,isAdded:boolean,persist=true){
    latest.current={added:isAdded,snapshot,ready:true};
    const state=persist?cache.save(snapshot,isAdded):"benchmark";
    if(state==="write-failed"){latest.current={added:false,snapshot:data.baseline,ready:true};setSelected(null);}
    setCommitted(latest.current.snapshot);setAdded(latest.current.added);setPreview(null);setCacheState(state);
  }
  function reset(){if(!latest.current.ready)return;stop();latest.current={added:false,snapshot:data.baseline,ready:true};setAdded(false);setCommitted(data.baseline);setSelected(null);setReport(null);setCacheState(cache.clear());}
  function add(){if(!latest.current.ready||latest.current.added)return;stop();publish(createSnapshot(data.full,latest.current.snapshot,data.policy,new Date().toISOString()),true);}
  function start(mode:"normal"|"continuous"|"budget"="normal") {
    if(!latest.current.ready||!attached)return;
    stop();
    const current=++token.current;
    const initial=latest.current,runGraph=initial.added?data.full:data.initial;
    // Retain still-initializing owners; never hide pending cleanup by swapping counters.
    const solver=new LocalSolver({...normalRunPolicy,policy:data.policy,activeIds:data.activeIds.filter(id=>runGraph.nodes.some(n=>n.id===id)),boundaryIds:data.boundaryIds,maxTicks:mode==="budget"?2:mode==="continuous"?10000:normalRunPolicy.maxTicks,maxMs:mode==="continuous"?60000:normalRunPolicy.maxMs,alphaDecay:mode==="continuous"?0.001:normalRunPolicy.alphaDecay},threeBackend,(r,p)=>{if(token.current===current){setReport(r);setPreview(p);}});
    engine.current=solver;pool.add(solver);
    const promise=solver.layout(runGraph,initial.snapshot);setReport(solver.diagnostics().report);
    void promise.then(next=>{if(token.current===current){publish(next,initial.added,mode==="normal");setReport(solver.diagnostics().report);}},()=>{if(token.current===current){setPreview(null);setReport(solver.diagnostics().report);}});
  }
  useEffect(()=>{
    let live=true;
    void Promise.resolve().then(()=>{
      if(!live)return;
      const result=cache.load(),useSaved=restore&&result.state==="restored";
      const snapshot=useSaved?result.snapshot:data.baseline,isAdded=useSaved&&result.added;
      latest.current={added:isAdded,snapshot,ready:true};setCommitted(snapshot);setAdded(isAdded);setCacheState(!restore&&result.state==="restored"?"available":result.state);
    });
    return()=>{live=false;};
  },[cache,data,restore]);
  useEffect(()=>()=>{token.current++;engine.current?.stop();},[]);
  useEffect(()=>{
    const api={
      start,stop,reset,add,
      read:()=>({sample,mobile,attached,added,selected,cache:{state:cacheState,key:cache.key,counters:{...cache.counters}},graph:structuredClone(graph),committed:structuredClone(committed),preview:preview?structuredClone(preview):null,baseline:structuredClone(data.baseline),activeIds:data.activeIds,boundaryIds:data.boundaryIds,addedId:data.addedId,report:engine.current?.diagnostics().report??report,owners:pool.engines.map(e=>e.diagnostics().resources),candidate:{...candidateResources},renderer:{...ledger.counts},screen:renderer.current?.evidence()??null,landmarks:measureLandmarkDrift(data.baseline,committed,data.initial.nodes.map(n=>n.id),data.landmarks)}),
      beginMeasurement:()=>renderer.current?.beginMeasurement(),endMeasurement:()=>renderer.current?.endMeasurement(),
    };
    window.__M2_LAB__=api;
    return()=>{if(window.__M2_LAB__===api)delete window.__M2_LAB__;};
  });
  return <><section className={styles.scene}>{attached&&cacheState!=="reading"?<BasicGraph ref={renderer} input={frame} ledger={ledger} onSelect={setSelected} occluders={()=>[...(panel.current?[panel.current]:[]),...document.querySelectorAll<HTMLElement>("[data-lab-overlay]")]}/>:<p className={styles.empty}>{cacheState==="reading"?"正在读取布局缓存…":"场景已卸载，求解已停止。"}</p>}</section><aside className={styles.panel} ref={panel} data-testid="lab-panel">
    <h1>局部布局验证</h1><p>样本{sample===0?"甲":"乙"} · 已存储 1000 · 当前 {graph.nodes.length}<br/>固定边界 1 · 可动 {added?12:11} · 标签上限 4</p>
    <output aria-live="polite">{phaseNames[report?.phase??"idle"]} · {report?.ticks??0} 次迭代</output>
    <div className={styles.controls}><button onClick={add} disabled={added||!attached||cacheState==="reading"}>加入局部测试节点</button><button onClick={()=>start()} disabled={!attached||cacheState==="reading"}>开始求解</button><button onClick={stop}>停止</button><button onClick={reset} disabled={cacheState==="reading"} aria-describedby="lab-explanation">恢复初始</button><button onClick={()=>{stop();onToggle();}}>{attached?"卸载场景":"挂载场景"}</button></div>
    <p data-testid="cache-status" role="status">{cacheMessages[cacheState]}</p>
    <p id="lab-explanation" data-testid="lab-explanation">{preview?"正在显示未提交预览。":"当前显示已验证坐标。"}仅缓存本机模拟布局；停止或失败不保存预览。恢复初始只清除当前样本/视口缓存。</p>
    {report?.error&&<p role="alert">{report.phase==="budget"?"求解预算耗尽，已保留上次提交。":"本次求解失败，已保留上次提交。"}</p>}
  </aside></>;
}

function ReadyLab({mobile}:{mobile:boolean}){
  const [sample,setSample]=useState(()=>new URLSearchParams(window.location.search).get("m2sample")==="1"?1:0),[attached,setAttached]=useState(true),[restore,setRestore]=useState(true);
  const ledger=useMemo(()=>new ResourceLedger(),[]);
  const pool=useMemo(()=>new Owners(),[]);
  function switchSample(){for(const e of pool.engines)e.stop();const next=1-sample;const url=new URL(window.location.href);url.searchParams.set("m2sample",String(next));window.history.replaceState(null,"",url);setRestore(false);setSample(next);}
  return <main className={styles.root}><Session key={`${sample}-${mobile}`} sample={sample} mobile={mobile} ledger={ledger} pool={pool} attached={attached} restore={restore} onToggle={()=>setAttached(v=>!v)}/><button data-lab-overlay style={{position:"fixed",left:12,top:12,zIndex:2,background:"#14212b",color:"#e5eef1",padding:8,border:"1px solid #9cb2bf",borderRadius:5}} onClick={switchSample}>切换样本</button></main>;
}
const hydrationSubscribe=()=>()=>{};
export default function Lab(){const mobile=useSyncExternalStore(subscribe,()=>matchMedia("(max-width:700px)").matches,()=>false);const hydrated=useSyncExternalStore(hydrationSubscribe,()=>true,()=>false);return hydrated?<ReadyLab mobile={mobile}/>:<main className={styles.root}><p>正在准备布局缓存…</p></main>;}

type LabApi={start(mode?:"normal"|"continuous"|"budget"):void;stop():void;reset():void;add():void;read():{sample:number;mobile:boolean;attached:boolean;added:boolean;selected:string|null;cache:{state:CacheState;key:string;counters:LayoutCache["counters"]};graph:BasicFrame["graph"];committed:LayoutSnapshot;preview:LayoutSnapshot|null;baseline:LayoutSnapshot;activeIds:string[];boundaryIds:string[];addedId:string;report:RunReport|null;owners:LocalSolver["resources"][];candidate:typeof candidateResources;renderer:ResourceLedger["counts"];screen:ReturnType<BasicGraphHandle["evidence"]>;landmarks:ReturnType<typeof measureLandmarkDrift>};beginMeasurement():void;endMeasurement():ReturnType<BasicGraphHandle["endMeasurement"]>|undefined};
declare global {interface Window{__M2_LAB__?:LabApi}}
