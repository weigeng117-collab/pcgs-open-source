"use client";
import {Component,useEffect,useMemo,useRef,type ReactNode,type RefObject} from "react";
import {Canvas,useFrame,useThree} from "@react-three/fiber";
import {BufferGeometry,CatmullRomCurve3,Float32BufferAttribute,Vector3,Line as ThreeLine,LineBasicMaterial} from "three";
import type {Frame} from "@/modules/interaction/m3";
import {entities,key} from "../m3/model";
import {RenderRuntime} from "../m3/graph";
import {label} from "./data";
import s from "./atlas.module.css";

type Props={frame:Frame|null;runtime:RenderRuntime;host:RefObject<HTMLDivElement|null>;onPick:(id:string)=>void;onFailure:()=>void;onMiss?:()=>void};
function Scene({frame,runtime,host,onPick,onFailure,onMiss}:Props){
  const {gl,camera}=useThree(),tick=useRef(0);
  const items=useMemo(()=>frame?entities(frame.projection,frame.context.committedLayout):[],[frame]);
  const selected=frame?.context.intent.selectedNodeId;
  const curves=useMemo(()=>{
    if(!frame)return [];
    return frame.projection.graph.edges.flatMap(e=>{
      const a=items.find(n=>n.ref.id===e.sourceId)?.point,b=items.find(n=>n.ref.id===e.targetId)?.point;if(!a||!b)return [];
      const active=e.sourceId===selected||e.targetId===selected;
      const middle=new Vector3((a.x+b.x)/2,(a.y+b.y)/2+.4,(a.z+b.z)/2+.65);
      const points=new CatmullRomCurve3([new Vector3(a.x,a.y,a.z),middle,new Vector3(b.x,b.y,b.z)]).getPoints(16);
      const geometry=new BufferGeometry().setAttribute("position",new Float32BufferAttribute(points.flatMap(v=>[v.x,v.y,v.z]),3));
      const material=new LineBasicMaterial({color:active?"#e7c99c":"#819eac",transparent:true,opacity:active?.6:.055});
      return [{id:e.id,geometry,material,line:new ThreeLine(geometry,material),active}];
    });
  },[frame,items,selected]);
  useEffect(()=>()=>{for(const c of curves){c.geometry.dispose();c.material.dispose();}},[curves]);
  useEffect(()=>{const canvas=gl.domElement;const lost=(e:Event)=>{e.preventDefault();onFailure();};canvas.addEventListener("webglcontextlost",lost);return()=>canvas.removeEventListener("webglcontextlost",lost);},[gl,onFailure]);
  useEffect(()=>{
    const canvas=gl.domElement;let press:{x:number;y:number;dragged:boolean;cancelled:boolean}|null=null;const downPointers=new Set<number>();
    const down=(e:PointerEvent)=>{downPointers.add(e.pointerId);if(downPointers.size>1||e.button!==0){if(press)press.cancelled=true;else press=null;return;}press={x:e.clientX,y:e.clientY,dragged:false,cancelled:false};};
    const move=(e:PointerEvent)=>{if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>6)press.dragged=true;};
    const clear=()=>{press=null;downPointers.clear();};
    const up=(e:PointerEvent)=>{const wasDown=downPointers.has(e.pointerId);downPointers.delete(e.pointerId);const p=press;press=null;if(!p||p.dragged||p.cancelled||!wasDown||e.button!==0)return;const rect=canvas.getBoundingClientRect();const hasHit=items.some(n=>{const v=new Vector3(n.point.x,n.point.y,n.point.z).project(camera),x=(v.x+1)*rect.width/2+rect.left,y=(1-v.y)*rect.height/2+rect.top,d=Math.hypot(x-e.clientX,y-e.clientY);return v.z>-1&&v.z<1&&d<24;});if(!hasHit)onMiss?.();};
    canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',clear);canvas.addEventListener('pointerleave',clear);
    return()=>{canvas.removeEventListener('pointerdown',down);canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerup',up);canvas.removeEventListener('pointercancel',clear);canvas.removeEventListener('pointerleave',clear);};
  },[gl,camera,items,onMiss]);
  useFrame(({camera,size},delta)=>{
    const c=runtime.camera;camera.position.set(c.position.x,c.position.y,c.position.z);camera.up.set(c.up.x,c.up.y,c.up.z);camera.lookAt(c.target.x,c.target.y,c.target.z);camera.updateMatrixWorld();runtime.measurement.sample(delta,gl.info.render.calls);
    if(!host.current||performance.now()-tick.current<40)return;tick.current=performance.now();
    const occupied:Array<{x:number;y:number;width:number;height:number}>=[],hostRect=host.current.getBoundingClientRect();
    const obstacles=Array.from(host.current.querySelectorAll<HTMLElement>("[data-atlas-tools],[data-atlas-intro]")).map(el=>{const r=el.getBoundingClientRect();return {x:r.x-hostRect.x-6,y:r.y-hostRect.y-6,width:r.width+12,height:r.height+12};});
    const overlaps=(a:{x:number;y:number;width:number;height:number},b:{x:number;y:number;width:number;height:number})=>a.x<b.x+b.width+5&&a.x+a.width+5>b.x&&a.y<b.y+b.height+5&&a.y+a.height+5>b.y;
    for(const el of host.current.querySelectorAll<HTMLElement>("[data-atlas-node]")){
      const item=items.find(n=>n.ref.id===el.dataset.atlasNode);if(!item){el.style.display="none";continue;}
      const v=new Vector3(item.point.x,item.point.y,item.point.z).project(camera),x=(v.x+1)*size.width/2,y=(1-v.y)*size.height/2,w=Math.max(42,(el.textContent?.length??4)*(size.width<760?12:14)+20),h=30;
      const top=new Vector3(item.point.x,item.point.y+(item.ref.id===selected?.85:.45),item.point.z).project(camera),radius=Math.max(12,Math.abs(top.y-v.y)*size.height/2),gap=radius+6;
      const candidates=[{x:x-w/2,y:y+gap},{x:x-w/2,y:y-gap-h},{x:x+gap,y:y-h/2},{x:x-gap-w,y:y-h/2},{x:x+gap,y:y-gap-h},{x:x-gap-w,y:y+gap}].map(p=>({...p,width:w,height:h}));
      const rect=v.z>-1&&v.z<1?candidates.find(r=>r.x>=8&&r.y>=8&&r.x+r.width<=size.width-8&&r.y+r.height<=size.height-8&&![...occupied,...obstacles].some(o=>overlaps(r,o))):undefined;
      el.style.display=rect?"block":"none";if(rect){el.style.left=`${rect.x}px`;el.style.top=`${rect.y}px`;el.style.width=`${w}px`;el.style.transform="none";occupied.push(rect);}
    }
  });
  return <><ambientLight intensity={.85}/><directionalLight position={[4,10,18]} color="#d3e5e6" intensity={2.8}/><directionalLight position={[-12,-6,5]} color="#b1c9c3" intensity={1.2}/>
    {curves.map(c=><primitive key={c.id} object={c.line} dispose={null}/>)}
    {items.map(n=>{const focus=n.ref.id===selected,primary=!n.ref.id.includes("synthetic"),radius=focus?.48:primary?.24:.07;return <group key={key(n.ref)} position={[n.point.x,n.point.y,n.point.z]}>
      <mesh onClick={e=>{if(e.delta>7)return;e.stopPropagation();onPick(n.ref.id);}} rotation={[.2,.5,.15]} scale={[radius*.85,radius*1.4,radius]}><icosahedronGeometry args={[1,primary?0:1]}/><meshStandardMaterial color={focus?"#e7c99c":primary?"#a7c4c4":"#586f7e"} emissive={focus?"#97794a":"#263e48"} emissiveIntensity={focus?.6:.12} metalness={.45} roughness={.32}/></mesh>
      {primary&&<mesh scale={focus?.72:.38} rotation={[.4,.2,.3]}><icosahedronGeometry args={[1,0]}/><meshBasicMaterial color={focus?"#f1d6ac":"#779ba4"} wireframe transparent opacity={focus?.35:.13}/></mesh>}
    </group>;})}
  </>;
}
// Lines are actual canonical edges, never decorative connections or directional pulses.
class Boundary extends Component<{children:ReactNode;onFailure:()=>void},{failed:boolean}>{override state={failed:false};static getDerivedStateFromError(){return {failed:true};}override componentDidCatch(){this.props.onFailure();}override render(){return this.state.failed?null:this.props.children;}}
export function World(props:Props){const ids=props.frame?.projection.graph.nodes??[],selected=props.frame?.context.intent.selectedNodeId,priority=new Set(props.frame?[...props.frame.context.intent.contextLandmarkIds,...props.frame.projection.graph.bridges.flatMap(b=>{const e=props.frame!.projection.graph.edges.find(e=>e.id===b.edgeId);return e?[e.sourceId,e.targetId]:[];})]:[]);return <><Boundary onFailure={props.onFailure}><Canvas camera={{fov:46,near:.1,far:10000}} dpr={[1,1.5]} gl={{alpha:true,antialias:true}} fallback={<p>此设备未能建立三维画布，请使用文字节点浏览。</p>}><Scene {...props}/></Canvas></Boundary><div className={s.labels}>{[...ids].filter(n=>!n.id.includes("synthetic")).sort((a,b)=>(b.id===selected?3:priority.has(b.id)?2:0)-(a.id===selected?3:priority.has(a.id)?2:0)).map(n=><button className={s.nodeLabel} data-primary="true" data-selected={n.id===selected} data-atlas-node={n.id} key={n.id} onClick={()=>props.onPick(n.id)}>{label(n.title)}</button>)}</div></>;}
