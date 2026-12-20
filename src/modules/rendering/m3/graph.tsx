"use client";
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef} from "react";
import {Canvas,useFrame,useThree,type ThreeEvent} from "@react-three/fiber";
import {Color,InstancedMesh,Matrix4,PerspectiveCamera,Vector3} from "three";
import type {CameraState,M3DisplayRef} from "@/contracts";
import type {Frame} from "@/modules/interaction/m3";
import {ResourceLedger} from "../basic/basic-graph";
import {contains,measureArea,overlaps,type Rect} from "../basic/viewport";
import {Measurement} from "../basic/measurement";
import {entities,key} from "./model";
import styles from "./web.module.css";
export type Screen={generation:number;area:ReturnType<typeof measureArea>;camera:CameraState;points:Array<{key:string;ref:M3DisplayRef;x:number;y:number;radius:number;readable:boolean}>;labels:Array<{key:string;rect:Rect;readable:boolean}>;edges:number;nodes:number;drawCalls:number;dpr:number};
export class RenderRuntime{camera:CameraState={position:{x:0,y:0,z:60},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}};screen:Screen|null=null;measurement=new Measurement();record(s:Screen|null){this.screen=s;}move(c:CameraState){this.camera=c;}}
type Props={frame:Frame|null;runtime:RenderRuntime;ledger:ResourceLedger;host:React.RefObject<HTMLDivElement|null>;occluders:()=>HTMLElement[];onPick:(ref:M3DisplayRef)=>void};
function Scene({frame,runtime,ledger,host,occluders,onPick}:Props){
  const meshes=useRef<Array<InstancedMesh|null>>([]),last=useRef(0),press=useRef<{x:number;y:number;id:string;dragged:boolean}|null>(null);
  const {gl}=useThree();
  const items=useMemo(()=>frame?entities(frame.projection,frame.context.committedLayout):[],[frame]);
  const focus=useMemo(()=>new Set(frame?[frame.context.intent.selectedNodeId,frame.context.intent.focusNodeId,...frame.context.intent.contextLandmarkIds,...frame.projection.graph.bridges.flatMap(b=>{const e=frame.projection.graph.edges.find(e=>e.id===b.edgeId);return e?[e.sourceId,e.targetId]:[];})]:[]),[frame]);
  const group=useCallback((kind:string)=>items.filter(n=>kind==="supernode"?n.ref.kind==="supernode":n.ref.kind==="node"&&(kind==="focus"?focus.has(n.ref.id):!focus.has(n.ref.id))),[items,focus]);
  const lines=useMemo(()=>{
    if(!frame)return new Float32Array();const point=(r:M3DisplayRef)=>items.find(n=>key(n.ref)===key(r))!.point;
    const pairs=[...frame.projection.graph.edges.map(e=>[point({kind:"node",id:e.sourceId}),point({kind:"node",id:e.targetId})]),...frame.projection.summaries.map(e=>[point(e.source),point(e.target)])];
    return new Float32Array(pairs.flatMap(([a,b])=>[a!.x,a!.y,a!.z,b!.x,b!.y,b!.z]));
  },[frame,items]);
  useEffect(()=>{const release=ledger.mount();return()=>{release();runtime.record(null);};},[ledger,runtime]);
  useLayoutEffect(()=>{runtime.record(null);press.current=null;["node","supernode","focus"].forEach((kind,index)=>{const mesh=meshes.current[index];if(!mesh)return;const m=new Matrix4();group(kind).forEach((n,i)=>{m.makeScale(n.radius,n.radius,n.radius).setPosition(n.point.x,n.point.y,n.point.z);mesh.setMatrixAt(i,m);mesh.setColorAt(i,new Color(kind==="supernode"?"#a9b8da":n.ref.id===frame?.context.intent.selectedNodeId?"#efca95":"#89b8b0"));});mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingSphere();});},[items,frame,runtime,group]);
  useFrame(({camera,size},delta)=>{
    const c=runtime.camera;camera.position.set(c.position.x,c.position.y,c.position.z);camera.up.set(c.up.x,c.up.y,c.up.z);camera.lookAt(c.target.x,c.target.y,c.target.z);camera.updateMatrixWorld();runtime.measurement.sample(delta,gl.info.render.calls);
    if(!frame||!host.current||!(camera instanceof PerspectiveCamera)||performance.now()-last.current<60)return;last.current=performance.now();
    const area=measureArea(host.current,occluders()),points=items.map(n=>{const outer=n.radius*(n.ref.kind==="supernode"?1.14:1),v=new Vector3(n.point.x,n.point.y,n.point.z),depth=-v.clone().applyMatrix4(camera.matrixWorldInverse).z;v.project(camera);const x=area.host.x+(v.x+1)*size.width/2,y=area.host.y+(1-v.y)*size.height/2,radius=outer*size.height/(2*Math.tan(camera.fov*Math.PI/360)*Math.max(.001,depth-outer));const r={x:x-radius,y:y-radius,width:radius*2,height:radius*2};return {key:key(n.ref),ref:n.ref,x,y,radius,readable:v.z>-1&&v.z<1&&contains(r,area.safe)&&!area.occluders.some(o=>overlaps(r,o))};});
    const used:Rect[]=[],labels:Screen["labels"]=[];
    for(const el of host.current.querySelectorAll<HTMLElement>("[data-m3-label]")){
      const p=points.find(n=>n.key===el.dataset.m3Label);if(!p){el.style.display="none";continue;}
      const width=Math.min(108,Math.max(36,(el.textContent?.length??0)*12+12)),height=24,positions=[{x:p.x-width/2,y:p.y-p.radius-height-5},{x:p.x+10,y:p.y-height/2},{x:p.x-width/2,y:p.y+p.radius+5},{x:p.x-width-10,y:p.y-height/2}];
      const rect=positions.map(v=>({...v,width,height})).find(r=>p.readable&&contains(r,area.safe)&&!area.occluders.some(o=>overlaps(r,o))&&!used.some(o=>overlaps(r,o)));
      el.style.display=rect?"block":"none";if(rect){el.style.width=`${rect.width}px`;el.style.left=`${rect.x-area.host.x}px`;el.style.top=`${rect.y-area.host.y}px`;used.push(rect);labels.push({key:p.key,rect,readable:true});}
    }
    runtime.record({generation:frame.generation,area,camera:structuredClone(c),points,labels,nodes:items.length,edges:lines.length/6,drawCalls:gl.info.render.calls,dpr:gl.domElement.width/area.host.width});
  });
  function hit(e:ThreeEvent<PointerEvent>){const hits=e.intersections.map(h=>{const i=meshes.current.findIndex(m=>m===h.object);return {item:i<0?undefined:group(["node","supernode","focus"][i]!)[h.instanceId??-1],priority:i===2?1:0};}).filter(h=>h.item);return hits.find(h=>h.priority)?.item??hits[0]?.item;}
  function down(e:ThreeEvent<PointerEvent>){e.stopPropagation();const n=hit(e);press.current=n?{x:e.clientX,y:e.clientY,id:key(n.ref),dragged:false}:null;}
  function move(e:ThreeEvent<PointerEvent>){if(press.current&&Math.hypot(e.clientX-press.current.x,e.clientY-press.current.y)>8)press.current.dragged=true;}
  function up(e:ThreeEvent<PointerEvent>){e.stopPropagation();const start=press.current;press.current=null;const n=hit(e);if(start&&n&&!start.dragged&&key(n.ref)===start.id&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<=8)onPick(n.ref);}
  return <><ambientLight intensity={1.7}/><directionalLight position={[8,12,25]} intensity={1.1}/><lineSegments><bufferGeometry key={frame?.generation??0} ref={v=>ledger.observe(v)}><bufferAttribute attach="attributes-position" args={[lines,3]}/></bufferGeometry><lineBasicMaterial ref={v=>ledger.observe(v)} color="#91aaa9" transparent opacity={.23}/></lineSegments>{(["node","supernode","focus"] as const).map((kind,index)=><instancedMesh key={`${kind}-${group(kind).length}`} ref={v=>{meshes.current[index]=v;ledger.observe(v);}} args={[undefined,undefined,Math.max(1,group(kind).length)]} count={group(kind).length} renderOrder={kind==="focus"?2:0} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={()=>{press.current=null;}}>{kind!=="supernode"?<sphereGeometry ref={v=>ledger.observe(v)} args={[1,12,8]}/>:<torusGeometry ref={v=>ledger.observe(v)} args={[1,.14,6,24]}/>}<meshStandardMaterial ref={v=>ledger.observe(v)} roughness={.85} depthTest={kind!=="focus"}/></instancedMesh>)}</>;
}
export function M3Graph(props:Props){const items=props.frame?entities(props.frame.projection,props.frame.context.committedLayout):[];const f=props.frame;const priority=new Set(f?[f.context.intent.selectedNodeId,f.context.intent.focusNodeId,...f.context.intent.contextLandmarkIds,...f.projection.graph.bridges.flatMap(b=>{const e=f.projection.graph.edges.find(e=>e.id===b.edgeId);return e?[e.sourceId,e.targetId]:[];})]:[]);const targets=[...(f?.projection.labelTargets??[])].sort((a,b)=>Number(priority.has(b.kind==="node"?b.id:null))-Number(priority.has(a.kind==="node"?a.id:null)));return <><Canvas camera={{fov:46,near:.1,far:10000}} dpr={[1,1.5]} gl={{antialias:true,powerPreference:"high-performance"}} fallback={<p role="alert">此设备无法建立三维场景。</p>}><color attach="background" args={["#10191f"]}/><Scene {...props}/></Canvas><div className={styles.labels} aria-hidden="true">{targets.map(r=><span key={key(r)} data-m3-label={key(r)}>{items.find(n=>key(n.ref)===key(r))?.title}</span>)}</div></>;}
