"use client";
import {useState} from "react";
import type {M3ProjectionSuccess} from "@/contracts";
export function Witness({projection:p}:{projection:M3ProjectionSuccess}){
  const [summary,setSummary]=useState(""),[witness,setWitness]=useState(0);
  const s=p.summaries.find(s=>s.id===summary)??p.summaries[0],w=s?.witnesses[witness]??s?.witnesses[0],e=p.witnessEdges.find(e=>e.id===w?.edgeId);
  return <><strong>真实关系依据</strong><p>摘要不等于连续路径或因果结论。</p>{s?<><label>摘要 <select aria-label="关系摘要" value={s.id} onChange={e=>{setSummary(e.target.value);setWitness(0);}}>{p.summaries.map((s,i)=><option value={s.id} key={s.id}>关系 {i+1} · {s.witnesses.length} 条原边</option>)}</select></label><label>原边 <select aria-label="依据原边" value={witness} onChange={e=>setWitness(Number(e.target.value))}>{s.witnesses.map((w,i)=><option value={i} key={w.edgeId}>{w.edgeId}</option>)}</select></label><p>{e?.sourceId} → {e?.targetId}<br/>证据：{e?.evidenceIds.join("、")}<br/>社区：{w?.sourceMembership?.communityId??"直接节点"} → {w?.targetMembership?.communityId??"直接节点"}</p></>:<p>此投影没有摘要边；当前连接均为直接原边。</p>}</>;
}
