"use client";

import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { BufferGeometry, Color, InstancedMesh, Material, Matrix4, PerspectiveCamera, Vector3, type NormalOrGLBufferAttributes } from "three";
import { BasicRendererAdapter, labelOrder, pickedId, type BasicFrame } from "./input";
import { contains, measureArea, overlaps, type Rect } from "./viewport";
import { Measurement } from "./measurement";
import { isSelectionGesture } from "@/modules/interaction/basic/pointer";
import styles from "./basic.module.css";

export class ResourceLedger {
  private observed=new WeakSet<object>();
  readonly counts={geometry:0,material:0,instances:0,canvas:0,subscriptions:0};
  mount(){this.counts.canvas++;this.counts.subscriptions++;return()=>{this.counts.canvas--;this.counts.subscriptions--;};}
  observe(object:BufferGeometry<NormalOrGLBufferAttributes>|Material|InstancedMesh|null) {
    if(!object||this.observed.has(object))return;
    this.observed.add(object);
    const key=object instanceof InstancedMesh?"instances":object instanceof BufferGeometry?"geometry":"material";
    this.counts[key]++;
    const release=()=>{this.counts[key]--;};
    if(object instanceof InstancedMesh)object.addEventListener("dispose",release);
    else if(object instanceof Material)object.addEventListener("dispose",release);
    else object.addEventListener("dispose",release);
  }
}
type PointEvidence={id:string;x:number;y:number;radius:number;inViewport:boolean};
export type BasicEvidence={camera:BasicFrame["view"]["camera"];cameraDirection:{x:number;y:number;z:number};area:ReturnType<typeof measureArea>;points:PointEvidence[];labels:Array<{id:string;rect:Rect;readable:boolean}>;drawCalls:number;nodes:number;edges:number;dpr:number};
export type BasicGraphHandle={evidence():BasicEvidence|null;beginMeasurement():void;endMeasurement():ReturnType<Measurement["end"]> & {screen:BasicEvidence|null}};
type Props={input:BasicFrame;onSelect:(id:string)=>void;occluders?:()=>HTMLElement[];ledger?:ResourceLedger};
class Runtime { current:BasicEvidence|null=null; record(evidence:BasicEvidence|null){this.current=evidence;} }

function Scene({frame,onSelect,host,ledger,measurement,runtime,occluders}: {frame:BasicFrame;onSelect:Props["onSelect"];host:React.RefObject<HTMLDivElement|null>;ledger:ResourceLedger;measurement:Measurement;runtime:Runtime;occluders?:Props["occluders"]}) {
  const {gl,get}=useThree();
  const mesh=useRef<InstancedMesh>(null);
  const press=useRef<{x:number;y:number;id:string;pointerId:number;dragged:boolean}|null>(null);
  const last=useRef(0);
  const lines=useMemo(()=>new Float32Array(frame.graph.edges.flatMap(e=>{const a=frame.layout.positions[e.sourceId]!,b=frame.layout.positions[e.targetId]!;return [a.x,a.y,a.z,b.x,b.y,b.z];})),[frame]);
  useEffect(()=>{const release=ledger.mount();return()=>{release();runtime.record(null);};},[ledger,runtime]);
  useLayoutEffect(()=>{
    runtime.record(null);
    press.current=null;
    if(!mesh.current)return;
    const matrix=new Matrix4();
    frame.graph.nodes.forEach((node,i)=>{const p=frame.layout.positions[node.id]!;matrix.makeScale(.3,.3,.3).setPosition(p.x,p.y,p.z);mesh.current!.setMatrixAt(i,matrix);mesh.current!.setColorAt(i,new Color(node.id===frame.view.selectedNodeId?"#ffd699":"#86cbd0"));});
    mesh.current.instanceMatrix.needsUpdate=true;
    if(mesh.current.instanceColor)mesh.current.instanceColor.needsUpdate=true;
    mesh.current.computeBoundingSphere();
  },[frame,runtime]);
  useFrame(({camera,size},delta)=>{
    const c=frame.view.camera;
    camera.position.set(c.position.x,c.position.y,c.position.z);camera.up.set(c.up.x,c.up.y,c.up.z);camera.lookAt(c.target.x,c.target.y,c.target.z);camera.updateMatrixWorld();
    measurement.sample(delta,gl.info.render.calls);
    if(!host.current||!(camera instanceof PerspectiveCamera)||performance.now()-last.current<80)return;
    last.current=performance.now();
    const area=measureArea(host.current,occluders?.()??[]);
    const points=frame.graph.nodes.map(node=>{
      const p=frame.layout.positions[node.id]!,v=new Vector3(p.x,p.y,p.z),depth=v.clone().applyMatrix4(camera.matrixWorldInverse).z;
      v.project(camera);const x=area.host.x+(v.x+1)*size.width/2,y=area.host.y+(1-v.y)*size.height/2;
      const radius=.3*size.height/(2*Math.tan(camera.fov*Math.PI/360)*Math.max(.001,-depth-.3));
      const rect={x:x-radius,y:y-radius,width:radius*2,height:radius*2};
      return {id:node.id,x,y,radius,inViewport:v.z>-1&&v.z<1&&contains(rect,area.safe)&&!area.occluders.some(o=>overlaps(rect,o))};
    });
    const accepted:Rect[]=[];const labels:BasicEvidence["labels"]=[];
    for(const element of host.current.querySelectorAll<HTMLElement>("[data-basic-label]")) {
      const id=element.dataset.basicLabel!,point=points.find(p=>p.id===id);
      // DOM and R3F have separate roots; a newer label can precede its scene commit.
      if(!point){element.style.display="none";continue;}
      const selected=id===frame.view.selectedNodeId;
      const width=104,height=24;
      const rect={x:Math.max(area.safe.x,Math.min(point.x-width/2,area.safe.x+area.safe.width-width)),y:Math.max(area.safe.y,Math.min(point.y-point.radius-height-6,area.safe.y+area.safe.height-height)),width,height};
      const clear=point.inViewport&&contains(rect,area.safe)&&!area.occluders.some(o=>overlaps(rect,o))&&!accepted.some(o=>overlaps(rect,o));
      element.style.display=selected||clear?"block":"none";
      element.style.left=`${rect.x-area.host.x}px`;element.style.top=`${rect.y-area.host.y}px`;
      if(selected||clear){accepted.push(rect);labels.push({id,rect,readable:clear});}
    }
    const direction=camera.getWorldDirection(new Vector3());
    runtime.record({camera:{position:{x:camera.position.x,y:camera.position.y,z:camera.position.z},up:{x:camera.up.x,y:camera.up.y,z:camera.up.z},target:structuredClone(c.target)},cameraDirection:{x:direction.x,y:direction.y,z:direction.z},area,points,labels,drawCalls:gl.info.render.calls,nodes:mesh.current?.count??0,edges:lines.length/6,dpr:gl.domElement.width/area.host.width});
    host.current.setAttribute("data-rendered-nodes",String(mesh.current?.count??0));host.current.setAttribute("data-rendered-edges",String(lines.length/6));host.current.setAttribute("data-rendered-labels",String(labels.length));
    host.current.setAttribute("data-subscriptions",String(get().internal.subscribers.length));
  });
  function down(event:ThreeEvent<PointerEvent>) {const id=pickedId(frame,event.instanceId??-1);press.current=id?{id,x:event.clientX,y:event.clientY,pointerId:event.pointerId,dragged:false}:null;if(id)(event.target as Element).setPointerCapture(event.pointerId);}
  function move(event:ThreeEvent<PointerEvent>){const start=press.current;if(start&&start.pointerId===event.pointerId&&!isSelectionGesture(start,{id:start.id,x:event.clientX,y:event.clientY}))start.dragged=true;}
  function up(event:ThreeEvent<PointerEvent>) {const start=press.current;press.current=null;(event.target as Element).releasePointerCapture(event.pointerId);const id=pickedId(frame,event.instanceId??-1);if(start&&!start.dragged&&start.pointerId===event.pointerId&&id&&isSelectionGesture(start,{id,x:event.clientX,y:event.clientY}))onSelect(id);}
  return <>
    <ambientLight intensity={1.6}/><directionalLight position={[8,12,25]} intensity={1.2}/>
    <lineSegments><bufferGeometry ref={v=>ledger.observe(v)}><bufferAttribute attach="attributes-position" args={[lines,3]}/></bufferGeometry><lineBasicMaterial ref={v=>ledger.observe(v)} color="#73909d" transparent opacity={.16}/></lineSegments>
    <instancedMesh ref={v=>{mesh.current=v;ledger.observe(v);}} args={[undefined,undefined,frame.graph.nodes.length]} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={()=>{press.current=null;}}>
      <sphereGeometry ref={v=>ledger.observe(v)} args={[1,12,8]}/><meshStandardMaterial ref={v=>ledger.observe(v)} roughness={.8}/>
    </instancedMesh>
  </>;
}

export const BasicGraph=forwardRef<BasicGraphHandle,Props>(function BasicGraph({input,onSelect,occluders,ledger:provided},ref){
  const host=useRef<HTMLDivElement>(null);
  const ledger=useMemo(()=>provided??new ResourceLedger(),[provided]);
  const runtime=useMemo(()=>new Runtime(),[]);
  const measurement=useMemo(()=>new Measurement(),[]);
  const admitted=useMemo(()=>{
    let frame:BasicFrame|null=null;
    const adapter=new BasicRendererAdapter(input.presentation,next=>{frame=next;});
    try{adapter.render(input.graph,input.layout,input.view);return {frame:frame as BasicFrame|null,error:null};}
    catch(error){return {frame:null,error:error instanceof Error?error.message:"无法读取图输入"};}
    finally{adapter.dispose();}
  },[input]);
  useImperativeHandle(ref,()=>({evidence:()=>runtime.current,beginMeasurement:()=>measurement.begin(),endMeasurement:()=>({...measurement.end(),screen:runtime.current})}),[runtime,measurement]);
  useEffect(()=>{if(!admitted.frame?.graph.nodes.length)runtime.record(null);},[admitted,runtime]);
  if(admitted.error)return <p role="alert" className={styles.message}>无法显示图谱：{admitted.error}。请选择有效样本恢复。</p>;
  const frame=admitted.frame as BasicFrame|null;
  if(!frame||!frame.graph.nodes.length)return <p role="status" className={styles.message}>当前工作集为空。请选择有效样本。</p>;
  const selected=frame.graph.nodes.find(n=>n.id===frame.view.selectedNodeId);
  return <div className={styles.root} ref={host} data-testid="basic-scene" aria-label="基础三维节点场景">
    <Canvas camera={{fov:46,near:.1,far:500}} dpr={[1,1.5]} gl={{antialias:true,powerPreference:"high-performance"}} fallback={<p role="alert">此设备无法建立三维场景。</p>}><color attach="background" args={["#0b141b"]}/><Scene frame={frame} onSelect={onSelect} host={host} ledger={ledger} runtime={runtime} measurement={measurement} occluders={occluders}/></Canvas>
    <div className={styles.labels} aria-hidden="true">{labelOrder(frame).map(id=><span key={id} data-basic-label={id} data-selected={id===frame.view.selectedNodeId}>{frame.graph.nodes.find(n=>n.id===id)!.title}</span>)}</div>
    <span className={styles.accessible} role="status">{selected?`已选中：${selected.title}`:"尚未选择节点"}</span>
  </div>;
});
