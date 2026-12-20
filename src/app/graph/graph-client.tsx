"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BasicGraph, ResourceLedger, type BasicGraphHandle } from "@/modules/rendering/basic/basic-graph";
import { createMockInput } from "./mock-input";
import styles from "./graph.module.css";

declare global {interface Window {__BASIC_GRAPH_TEST__?:{snapshot:()=>{input:ReturnType<typeof createMockInput>["frame"];screen:ReturnType<BasicGraphHandle["evidence"]>;resources:ResourceLedger["counts"]};begin:()=>void;end:()=>ReturnType<BasicGraphHandle["endMeasurement"]>};}}
export function GraphClient(){
  const [mobile,setMobile]=useState<boolean|null>(null);
  const [sample,setSample]=useState("a");
  const [selected,setSelected]=useState<string|null>(null);
  const [reverse,setReverse]=useState(false);
  const [mounted,setMounted]=useState(true);
  const [counts,setCounts]=useState({nodes:0,edges:0,labels:0});
  const scene=useRef<BasicGraphHandle>(null),panel=useRef<HTMLElement>(null);
  const ledger=useMemo(()=>new ResourceLedger(),[]);
  useEffect(()=>{const media=matchMedia("(max-width:700px)");const update=()=>{setMobile(media.matches);setSelected(null);};update();media.addEventListener("change",update);return()=>media.removeEventListener("change",update);},[]);
  const fixture=useMemo(()=>createMockInput(sample==="b"?"m1-basic-b":"m1-basic-a",mobile??false),[sample,mobile]);
  const input=useMemo(()=>{
    const next=structuredClone(fixture.frame);
    if(reverse)next.graph.nodes.reverse();
    if(sample==="empty"){next.graph.nodes=[];next.graph.edges=[];next.graph.bridges=[];next.layout.positions={};next.presentation.labelIds=[];}
    if(sample==="invalid")delete next.layout.positions[next.graph.nodes[0]!.id];
    next.view.selectedNodeId=selected;
    return next;
  },[fixture,reverse,sample,selected]);
  useEffect(()=>{
    const timer=window.setInterval(()=>{const s=scene.current?.evidence();setCounts({nodes:s?.nodes??0,edges:s?.edges??0,labels:s?.labels.length??0});},250);
    return()=>clearInterval(timer);
  },[]);
  useEffect(()=>{
    if(process.env.NODE_ENV==="production")return;
    window.__BASIC_GRAPH_TEST__={snapshot:()=>({input,screen:scene.current?.evidence()??null,resources:{...ledger.counts}}),begin:()=>scene.current!.beginMeasurement(),end:()=>scene.current!.endMeasurement()};
    return()=>{delete window.__BASIC_GRAPH_TEST__;};
  },[input,ledger]);
  const occluders=useCallback(()=>panel.current?[panel.current]:[],[]);
  const onSelect=useCallback((id:string)=>setSelected(id),[]);
  const enabled=sample!=="empty"&&sample!=="invalid"&&mounted&&mobile!==null;
  const node=enabled?input.graph.nodes.find(n=>n.id===selected):undefined;
  return <main className={styles.page}>
    <header className={styles.header}><div><p>个人认知系统 / 基础三维图</p><h1>从一个节点开始</h1></div><Link href="/">工程首页</Link></header>
    <section className={styles.workspace} aria-label="基础图谱验证">
      <div className={styles.scene}>{mobile===null?<p role="status">正在加载显示配置…</p>:mounted?<BasicGraph ref={scene} input={input} ledger={ledger} onSelect={onSelect} occluders={occluders}/>:<p role="status">场景已卸载，可重新挂载。</p>}</div>
      <aside className={styles.panel} ref={panel} aria-label="节点详情和样本控制">
        <p className={styles.caption}>静态测试网格，不代表语义布局。点按选择，拖动不选择；相机不自动移动。</p>
        <dl className={styles.counts}><div><dt>存储节点</dt><dd data-testid="stored-count">{fixture.stored}</dd></div><div><dt>实绘节点 / 边 / 标签</dt><dd data-testid="drawn-counts">{counts.nodes} / {counts.edges} / {counts.labels}</dd></div><div><dt>节点上限 / 标签上限</dt><dd>{mobile?120:180} / 4</dd></div></dl>
        <label>选择节点<select aria-label="选择节点" value={selected??""} disabled={!enabled} onChange={e=>setSelected(e.target.value||null)}><option value="">尚未选择</option>{input.graph.nodes.map(n=><option key={n.id} value={n.id}>{n.title}</option>)}</select></label>
        <div className={styles.detail} aria-live="polite"><h2 data-testid="selection-title">{node?.title??"尚未选择节点"}</h2><p data-testid="selection-id">{node?.id??"—"}</p><p>{node?.summary??"可点按场景中的球体，或使用上方键盘选择。"}</p></div>
        <label>验证样本<select aria-label="验证样本" value={sample} onChange={e=>{setSample(e.target.value);setSelected(null);}}><option value="a">一千节点 · 样本甲</option><option value="b">一千节点 · 样本乙</option><option value="empty">空工作集</option><option value="invalid">缺失坐标负例</option></select></label>
        <div className={styles.actions}><button onClick={()=>setReverse(v=>!v)} disabled={!enabled}>反转输入顺序</button><button onClick={()=>{setMounted(v=>!v);setSelected(null);}}>{mounted?"卸载场景":"挂载场景"}</button></div>
      </aside>
    </section>
  </main>;
}
