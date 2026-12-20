"use client";
import {Component,useCallback,useEffect,useEffectEvent,useMemo,useLayoutEffect,useRef,useState,type ReactNode,type RefObject} from "react";
import {Canvas,useFrame,useThree} from "@react-three/fiber";
import {BufferGeometry,Color,Float32BufferAttribute,InstancedBufferAttribute,Vector3,ShaderMaterial,AdditiveBlending,DoubleSide,InstancedMesh,SphereGeometry,Matrix4,UniformsUtils,UniformsLib} from "three";
import type {Overview,GraphData} from "@/contracts";
import type {Frame} from "@/modules/interaction/m3";
import {entities} from "../m3/model";
import {AtlasRuntime} from "./navigation";
import {label} from "./data";
import s from "./atlas.module.css";
import {CelestialBloom} from "./bloom";
import {breathGLSL,lightSeed} from "./energy";
import {useLightMotion,useReducedLightMotion} from "./light-motion";
import {Cosmos} from "./cosmos";
import {buildOrbSparks} from "./orb-sparks";
import {buildNebula,selectNebulaEdges} from "./nebula";
import {World as LegacyWorld} from "./legacy-world";
import {dismissSettings} from './disclosure';

type Props={reading?:boolean;overview?:Overview|null;semanticLevel?:number;graph:GraphData;frame:Frame|null;runtime:AtlasRuntime;host:RefObject<HTMLDivElement|null>;onPick:(id:string)=>void;onFailure:()=>void;selectedEdgeId?:string|null;onMiss?:()=>void};
const palette=['#aaa9ff','#ffd4a0','#81c6ff','#9be0d8','#e9afd5','#afd6ff'];
function tint(id:string){let hash=0;for(const c of id)hash=(hash*31+c.charCodeAt(0))>>>0;return palette[hash%palette.length]!;}
const vertex=`attribute vec3 tint;attribute float core;attribute float phase;attribute float activity;uniform float dpr;uniform float viewportHeight;uniform float lightTime;uniform float lightMotion;uniform float ambientMotion;varying vec3 vTint;varying float vPhase;varying float vActivity;
void main(){vTint=tint;vPhase=phase;vActivity=activity;vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;
float projSize=core*3.5*dpr*viewportHeight*projectionMatrix[1][1]/max(.06,-p.z);
gl_PointSize=clamp(projSize,2.,mix(64.,112.,activity));}`;
const fragment=`uniform float lightTime;uniform float lightMotion;uniform float ambientMotion;varying vec3 vTint;varying float vPhase;varying float vActivity;
${breathGLSL}
void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;
// 共享呼吸：静止时约6%温和辐射呼吸，受关注或激活时叠加局部生命律动，尺寸恒定不变形
float wave=ambientBreath(lightTime,vPhase);
float pulse=1.+ambientMotion*wave*.06+lightMotion*vActivity*(.88+.12*breath(lightTime,vPhase)-1.);
// 集中能量的紧凑星核光芒，外层迅速收束归零
float starGlow=exp(-r*r*24.0)*.612*pulse;
float outerAura=exp(-r*5.5)*(1.-smoothstep(.25,.75,r))*.14*(0.4+0.6*vActivity)*pulse;
float sparkle=sin(r*20.-lightTime*3.8+vPhase*6.283)*.03*vActivity*lightMotion;
float alpha=(starGlow+outerAura+sparkle)*(1.-smoothstep(.5,1.,r));
vec3 coreColor=mix(vTint,vec3(1.,1.,.95),exp(-r*r*72.)*.85);
gl_FragColor=vec4(coreColor,alpha);}`;
const cloudVertex=`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const cloudFragment=`varying vec2 vUv;uniform vec3 tint;void main(){vec2 p=(vUv-.5)*2.;float r=dot(p,p);if(r>1.)discard;float folds=.72+.16*sin(p.x*7.+sin(p.y*5.))+.12*cos(p.y*9.-p.x*3.);float a=exp(-r*4.2)*(1.-smoothstep(.15,1.,r))*folds*.018;gl_FragColor=vec4(mix(tint,vec3(.18,.25,.36),.35),a);}`;
function dirtyInstances(mesh:InstancedMesh){mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;}
function finishInstances(mesh:InstancedMesh){dirtyInstances(mesh);mesh.computeBoundingSphere();}
function showInstances(mesh:InstancedMesh,count:number){mesh.count=count;}
function Scene({graph,overview,frame,runtime,host,onPick,onFailure,onCandidates,clouds,lowPower,motion,selectedEdgeId,onMiss}:Props&{onCandidates:(ids:string[])=>void;clouds:boolean;lowPower:boolean;motion:boolean}){
  const {gl,invalidate,camera,size}=useThree();
  const labelView=useRef('');
  const labelSizes=useRef(new WeakMap<HTMLElement,{width:number;height:number}>());
  useEffect(()=>{labelView.current='';labelSizes.current=new WeakMap();},[overview,frame,lowPower,size.width,size.height]);
  const pickLatest=useEffectEvent(onPick),candidatesLatest=useEffectEvent(onCandidates),missLatest=useEffectEvent(()=>onMiss?.());
  // One scene clock links deep-space breath, small nodes and real relations.
  const lightUniforms=useLightMotion(motion,Boolean(frame?.context.intent.selectedNodeId));
  // Renderer-owned values, not a cached Frame/receipt. A new validated session
  // generation can carry identical geometry; only its render inputs matter here.
  const itemKey=useMemo(()=>JSON.stringify(overview?overview.nodes.map(n=>({ref:{kind:'node' as const,id:n.id},point:n.point,radius:.2,title:n.id})):frame?entities(frame.projection,frame.context.committedLayout):[]),[overview,frame]);
  const items=useMemo(()=>JSON.parse(itemKey) as ReturnType<typeof entities>,[itemKey]);
  const index=useMemo(()=>new Map(items.map(n=>[n.ref.id,n])),[items]);
  const domains=useMemo(()=>{const map=new Map<string,{id:string;score:number}>();for(const m of graph.memberships){const old=map.get(m.nodeId);if(!old||m.score>old.score||(m.score===old.score&&m.communityId<old.id))map.set(m.nodeId,{id:m.communityId,score:m.score});}return map;},[graph]);
  const selected=frame?.context.intent.selectedNodeId;
  const attention=useMemo(()=>new Set(overview?.protectedIds??frame?.context.intent.contextLandmarkIds??[]),[overview,frame]);
  const nodeColor=useCallback((id:string)=>{
    const base=new Color(tint(domains.get(id)?.id??id));
    if(!selected)return base.multiplyScalar(0.72);
    if(id===selected)return base.multiplyScalar(1.2);
    if(attention.has(id))return base.multiplyScalar(0.85);
    return base.multiplyScalar(0.2);
  },[domains,selected,attention]);
  const ballRadius=overview?.mode==='benchmark'?.15:overview?.mode==='user'?.11:.075;
  const nodeCapacity=Math.max(1,graph.nodes.length+graph.communities.length);
  // Allocate for the drawing budget, not every canonical edge in a large graph.
  const edgeCapacity=Math.max(1,Math.min(graph.edges.length,Math.max(180,frame?.context.intent.budget.drawnEdges??180)));
  const balls=useMemo(()=>{
    runtime.recordResource('balls');
    const geometry=new SphereGeometry(1,lowPower?12:20,lowPower?8:14);
    geometry.setAttribute("phase",new InstancedBufferAttribute(new Float32Array(nodeCapacity),1));
    geometry.setAttribute("activity",new InstancedBufferAttribute(new Float32Array(nodeCapacity),1));
    // Owned sphere shader avoids the shared PBR DFG texture retaining disposed
    // renderer listeners in Three r185. Every resource belongs to this mesh.
    const material=new ShaderMaterial({fog:true,uniforms:{...UniformsUtils.clone(UniformsLib.fog),...lightUniforms},transparent:true,depthWrite:false,blending:AdditiveBlending,
      vertexShader:`attribute float phase;attribute float activity;varying float vActivity;varying float vPhase;varying vec3 vTint;varying vec3 vNormal;varying vec3 vSurface;
      #include <fog_pars_vertex>
      void main(){vPhase=phase;vActivity=activity;vTint=instanceColor;vSurface=position;vNormal=normalize(normalMatrix*mat3(instanceMatrix)*normal);
      vec4 mvPosition=modelViewMatrix*instanceMatrix*vec4(position,1.);
      gl_Position=projectionMatrix*mvPosition;
      #include <fog_vertex>
      }`,
      fragmentShader:`uniform float lightTime;uniform float lightMotion;uniform float ambientMotion;varying float vActivity;varying float vPhase;varying vec3 vTint;varying vec3 vNormal;varying vec3 vSurface;
      #include <fog_pars_fragment>
      ${breathGLSL}
      void main(){
        vec3 n=normalize(vNormal);
        float facing=max(0.,n.z);

        // 核心：小而锐利的通透星核，中心点发白亮起，但绝不把整体洗白
        float starCore=pow(facing,64.)*2.2;

        // 内层光晕：保持紧贴核心，微流动呼吸，随 activity 适度唤醒
        float shimmer=sin(facing*24.-lightTime*3.0+vPhase*6.283)*.05*vActivity*lightMotion;
        float innerHalo=pow(facing,12.)*(.75+shimmer);

        // 外层晕轮：快速衰减收束，在边缘平滑降至 0，绝不上浮铺满屏幕
        float outerGlow=pow(facing,3.6)*(.25+.20*vActivity);

        // 共享深空呼吸律动：闲置时全体紧凑节点共振 ~6% 辐射波动，激活/关注时局部生命律动叠加
        float wave=ambientBreath(lightTime,vPhase);
        float pulse=1.+ambientMotion*wave*.06+lightMotion*vActivity*(.88+.12*breath(lightTime,vPhase)-1.);

        // 核心微白提亮，外层完全保留节点纯净色相（vTint）
        vec3 starLight=mix(vTint,vec3(1.,.98,.94),starCore*.70);
        vec3 radiance=(starLight*starCore + vTint*(innerHalo + outerGlow))*pulse;

        // 严格衰减：向边缘极快归零，消除大片光团叠加，保留空隙暗部
        float alpha=smoothstep(0.08,.42,facing)*(starCore*.85 + innerHalo*.45 + outerGlow*.25);

        gl_FragColor=vec4(radiance,clamp(alpha,0.,1.));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`});
    const mesh=new InstancedMesh(geometry,material,nodeCapacity);
    mesh.instanceColor=new InstancedBufferAttribute(new Float32Array(nodeCapacity*3),3);
    mesh.count=0;
    finishInstances(mesh);
    runtime.observe(geometry,material,mesh);
    return mesh;
  },[nodeCapacity,lowPower,lightUniforms,runtime]);
  // Static layout effect for balls removed; replaced by smooth transition in useFrame
  useEffect(()=>()=>{balls.geometry.dispose();(balls.material as ShaderMaterial).dispose();balls.dispose();runtime.recordResource('balls',true);},[balls,runtime]);
  const sparks=useMemo(()=>{runtime.recordResource('sparks');const batch=buildOrbSparks(nodeCapacity,lightUniforms);runtime.observe(batch.geometry,batch.material);return batch;},[nodeCapacity,lightUniforms,runtime]);
  useEffect(()=>()=>{sparks.dispose();runtime.recordResource('sparks',true);},[sparks,runtime]);
  const particles=useMemo(()=>{
    runtime.recordResource('halos');
    const geometry=new BufferGeometry();
    geometry.setAttribute('position',new Float32BufferAttribute(new Float32Array(nodeCapacity*3),3));
    geometry.setAttribute('tint',new Float32BufferAttribute(new Float32Array(nodeCapacity*3),3));
    geometry.setAttribute('phase',new Float32BufferAttribute(new Float32Array(nodeCapacity),1));
    geometry.setAttribute('activity',new Float32BufferAttribute(new Float32Array(nodeCapacity),1));
    geometry.setAttribute('core',new Float32BufferAttribute(new Float32Array(nodeCapacity),1));
    geometry.setDrawRange(0,0);
    const material=new ShaderMaterial({uniforms:{...lightUniforms,dpr:{value:1},viewportHeight:{value:600}},vertexShader:vertex,fragmentShader:fragment,transparent:true,depthWrite:false,blending:AdditiveBlending});
    runtime.observe(geometry,material);
    return {geometry,material,setViewport:(dpr:number,height:number)=>{material.uniforms.dpr!.value=dpr;material.uniforms.viewportHeight!.value=height;}};
  },[nodeCapacity,lightUniforms,runtime]);
  const linkKey=useMemo(()=>{
    const protectedEdges=new Set(frame?.projection.graph.bridges.map(b=>b.edgeId));
    const excluded=new Set(frame?.context.intent.excludedEdgeIds);
    const available=graph.edges.filter(e=>!excluded.has(e.id)&&index.has(e.sourceId)&&index.has(e.targetId));
    const relevant=(e:typeof available[number])=>e.sourceId===selected||e.targetId===selected||protectedEdges.has(e.id);
    const required=new Set(frame?.projection.graph.edges.filter(relevant).map(e=>e.id));
    const cap=Math.min(frame?.context.intent.budget.drawnEdges??120,Math.max(lowPower?24:40,required.size));
    const visible=selectNebulaEdges(available,required,cap);
    const isDir=(t:string)=>['causes','leads-to','supports','requires','implements','produces'].includes(t.toLowerCase());
    return JSON.stringify(visible.map(e=>({id:e.id,a:index.get(e.sourceId)!.point,b:index.get(e.targetId)!.point,color:tint(domains.get(e.sourceId)?.id??e.sourceId),weight:e.weight,focused:false,directional:isDir(e.relationType)})));
  },[frame,index,selected,domains,graph,lowPower]);
  const edges=useMemo(()=>{
    runtime.recordResource('nebula');
    const batch=buildNebula(edgeCapacity,0,lightUniforms,lowPower);
    runtime.observe(batch.geometry,batch.material,batch.dustGeometry,batch.dustMaterial);return batch;
  },[edgeCapacity,lightUniforms,lowPower,runtime]);
  const visualState = useRef({
    targetsR: new Float32Array(0),
    targetsRgb: new Float32Array(0),
    animating: false,
    snapNext: true,
    lastMesh: null as InstancedMesh | null,
    lastItemKey: '',
  });
  const lastLinks=useRef<{batch:typeof edges|null;key:string;radius:number}>({batch:null,key:'',radius:0});

  useLayoutEffect(()=>{
    const haloPos=particles.geometry.getAttribute('position') as Float32BufferAttribute;
    const haloTint=particles.geometry.getAttribute('tint') as Float32BufferAttribute;
    const haloPhase=particles.geometry.getAttribute('phase') as Float32BufferAttribute;
    const core=particles.geometry.getAttribute('core') as Float32BufferAttribute;
    const sparkTint=sparks.geometry.getAttribute('tint') as Float32BufferAttribute;
    const sparkRadius=sparks.geometry.getAttribute('radius') as Float32BufferAttribute;
    const ballPhase=balls.geometry.getAttribute('phase') as InstancedBufferAttribute;
    const ballActivity=balls.geometry.getAttribute('activity'),haloActivity=particles.geometry.getAttribute('activity'),sparkActivity=sparks.geometry.getAttribute('activity');

    const meshChanged=visualState.current.lastMesh!==balls;
    const itemsChanged=visualState.current.lastItemKey!==itemKey;

    showInstances(balls,items.length);

    if (visualState.current.targetsR.length !== items.length || meshChanged || itemsChanged) {
       visualState.current.targetsR = new Float32Array(items.length);
       visualState.current.targetsRgb = new Float32Array(items.length * 3);
       visualState.current.snapNext = true;
       visualState.current.lastMesh = balls;
       visualState.current.lastItemKey = itemKey;

       for(let i=0;i<items.length;i++){
         const n=items[i]!;
         haloPos.setXYZ(i,n.point.x,n.point.y,n.point.z);
         haloPhase.setX(i,lightSeed(n.ref.id));
         ballPhase.setX(i,lightSeed(n.ref.id));
       }
       haloPos.needsUpdate=true;
       haloPhase.needsUpdate=true;
       ballPhase.needsUpdate=true;

       particles.geometry.setDrawRange(0,items.length);
       sparks.update(items.map(n=>({id:n.ref.id,point:n.point,radius:ballRadius,color:'#ffffff'})));
    }
    const { targetsR, targetsRgb } = visualState.current;
    items.forEach((n,i)=>{
      const isSel=n.ref.id===selected;
      const isFocus=attention.has(n.ref.id);
      const activity=selected?(isSel?1:isFocus?.35:0):0;
      ballActivity.setX(i,activity);haloActivity.setX(i,activity);
      for(let j=0;j<3;j++)sparkActivity.setX(i*3+j,activity);
      const c=nodeColor(n.ref.id);
      const r=ballRadius*(isSel?1.45:isFocus?1.15:1);
      targetsR[i] = r; targetsRgb[i*3] = c.r; targetsRgb[i*3+1] = c.g; targetsRgb[i*3+2] = c.b;
      if (visualState.current.snapNext || !motion) {
        haloTint.setXYZ(i,c.r,c.g,c.b); core.setX(i,r);
        const sparkGain=(isSel||isFocus)?1:0.08;
        for(let j=0;j<3;j++){sparkTint.setXYZ(i*3+j,c.r*sparkGain,c.g*sparkGain,c.b*sparkGain);sparkRadius.setX(i*3+j,r);}
        const matrix=new Matrix4(); matrix.makeScale(r,r,r); matrix.setPosition(n.point.x,n.point.y,n.point.z);
        balls.setMatrixAt(i,matrix); balls.setColorAt(i,c);
      }
    });
    for(const attribute of [ballActivity,haloActivity,sparkActivity])attribute.needsUpdate=true;
    if (visualState.current.snapNext || !motion) {
      visualState.current.snapNext = false; visualState.current.animating = false; finishInstances(balls);
      for(const attribute of [haloTint,core,sparkTint,sparkRadius])attribute.needsUpdate=true;
    } else {
      visualState.current.animating = true;
    }
    if (lastLinks.current.batch!==edges||lastLinks.current.key!==linkKey||lastLinks.current.radius!==ballRadius) {
      edges.updateLinks(JSON.parse(linkKey),ballRadius);
      lastLinks.current={batch:edges,key:linkKey,radius:ballRadius};
    }
    const bridges=new Set(frame?.projection.graph.bridges.map(b=>b.edgeId));
    edges.setFocus(new Set(selected?graph.edges.filter(e=>e.sourceId===selected||e.targetId===selected||bridges.has(e.id)).map(e=>e.id):[]),selectedEdgeId);
    invalidate();
  },[items,itemKey,nodeColor,selected,ballRadius,particles,sparks,edges,frame,graph,invalidate,balls,motion,attention,linkKey,selectedEdgeId]);

  useFrame((state, delta)=>{
    if (visualState.current.animating) {
      const { targetsR, targetsRgb } = visualState.current;
      const matrix = new Matrix4();
      const haloTint = particles.geometry.getAttribute('tint'), core = particles.geometry.getAttribute('core');
      const sparkTint = sparks.geometry.getAttribute('tint'), sparkRadius = sparks.geometry.getAttribute('radius');
      let stillAnimating = false;
      const factor = 1.0 - Math.exp(-delta * 12.0);
      items.forEach((n, i) => {
        const targetR = targetsR[i]!, tr = targetsRgb[i*3]!, tg = targetsRgb[i*3+1]!, tb = targetsRgb[i*3+2]!;
        let currentRadius = core.getX(i), cr = haloTint.getX(i), cg = haloTint.getY(i), cb = haloTint.getZ(i);
        const rDiff = targetR - currentRadius, colorDiff = Math.abs(tr - cr) + Math.abs(tg - cg) + Math.abs(tb - cb);
        if (Math.abs(rDiff) > 0.001 || colorDiff > 0.005) {
          stillAnimating = true;
          currentRadius += rDiff * factor; cr += (tr - cr) * factor; cg += (tg - cg) * factor; cb += (tb - cb) * factor;
          matrix.makeScale(currentRadius, currentRadius, currentRadius); matrix.setPosition(n.point.x, n.point.y, n.point.z);
          balls.setMatrixAt(i, matrix); balls.setColorAt(i, new Color(cr, cg, cb));
          haloTint.setXYZ(i, cr, cg, cb); core.setX(i, currentRadius);
          const sparkGain=n.ref.id===selected||attention.has(n.ref.id)?1:0.08;
          for(let j=0; j<3; j++) { sparkTint.setXYZ(i*3+j, cr*sparkGain, cg*sparkGain, cb*sparkGain); sparkRadius.setX(i*3+j, currentRadius); }
        }
      });
      if (stillAnimating) {
        dirtyInstances(balls);
        haloTint.needsUpdate = true; core.needsUpdate = true; sparkTint.needsUpdate = true; sparkRadius.needsUpdate = true;
        invalidate();
      } else {
        visualState.current.animating = false;
        finishInstances(balls);
      }
    }
  });
  const mist=useMemo(()=>{
    const clusters=new Map<string,typeof items>();for(const n of items){const id=domains.get(n.ref.id)?.id;if(id){const list=clusters.get(id)??[];list.push(n);clusters.set(id,list);}}
    return [...clusters].slice(0,24).map(([id,nodes])=>{const center=new Vector3();nodes.forEach(n=>center.add(new Vector3(n.point.x,n.point.y,n.point.z)));center.divideScalar(nodes.length);const radius=Math.max(2,...nodes.map(n=>center.distanceTo(new Vector3(n.point.x,n.point.y,n.point.z))));return {id,center,radius};});
  },[items,domains]);
  useEffect(()=>()=>{particles.geometry.dispose();particles.material.dispose();runtime.recordResource('halos',true);},[particles,runtime]);
  useEffect(()=>()=>{edges.dispose();runtime.recordResource('nebula',true);},[edges,runtime]);
  useEffect(()=>{runtime.listeners.add(invalidate);invalidate();return()=>{runtime.listeners.delete(invalidate);};},[runtime,invalidate,frame,clouds,overview]);
  useEffect(()=>{const canvas=gl.domElement;const lost=(e:Event)=>{e.preventDefault();onFailure();};canvas.addEventListener('webglcontextlost',lost);return()=>canvas.removeEventListener('webglcontextlost',lost);},[gl,onFailure]);
  useEffect(()=>{
    const canvas=gl.domElement;let press:{x:number;y:number;dragged:boolean;cancelled:boolean}|null=null;const downPointers=new Set<number>();
    const down=(e:PointerEvent)=>{downPointers.add(e.pointerId);if(downPointers.size>1||e.button!==0){if(press)press.cancelled=true;else press=null;return;}press={x:e.clientX,y:e.clientY,dragged:false,cancelled:false};};
    const move=(e:PointerEvent)=>{if(press&&Math.hypot(e.clientX-press.x,e.clientY-press.y)>6)press.dragged=true;};
    const clear=(e:PointerEvent)=>{press=null;downPointers.delete(e.pointerId);};
    const up=(e:PointerEvent)=>{const wasDown=downPointers.has(e.pointerId);downPointers.delete(e.pointerId);const p=press;press=null;if(!p||p.dragged||p.cancelled||!wasDown||e.button!==0)return;const started=performance.now();const rect=canvas.getBoundingClientRect(),hits=items.flatMap(n=>{const v=new Vector3(n.point.x,n.point.y,n.point.z).project(camera),x=(v.x+1)*rect.width/2+rect.left,y=(1-v.y)*rect.height/2+rect.top,d=Math.hypot(x-e.clientX,y-e.clientY);const projRadius=ballRadius*rect.height/(Math.max(.06,camera.position.distanceTo(new Vector3(n.point.x,n.point.y,n.point.z)))*Math.tan(46*Math.PI/360));const hitThreshold=Math.min(e.pointerType==='touch'?38:28,Math.max(e.pointerType==='touch'?20:12,projRadius*1.2));return v.z>-1&&v.z<1&&d<hitThreshold?[{id:n.ref.id,d,z:v.z}]:[];}).sort((a,b)=>a.d-b.d||a.z-b.z);runtime.recordPick(performance.now()-started);if(hits.length>1)candidatesLatest(hits.slice(0,6).map(h=>h.id));else if(hits[0])pickLatest(hits[0].id);else missLatest();};
    canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',clear);canvas.addEventListener('pointerleave',clear);
    return()=>{canvas.removeEventListener('pointerdown',down);canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerup',up);canvas.removeEventListener('pointercancel',clear);canvas.removeEventListener('pointerleave',clear);};
  },[camera,gl,items,runtime,ballRadius]);
  useFrame(()=>{
    const started=performance.now();
    const c=runtime.camera;camera.position.set(c.position.x,c.position.y,c.position.z);camera.up.set(c.up.x,c.up.y,c.up.z);camera.lookAt(c.target.x,c.target.y,c.target.z);camera.updateMatrixWorld();particles.setViewport(gl.getPixelRatio(),size.height);edges.setViewport(gl.getPixelRatio(),size.height);sparks.setViewport(gl.getPixelRatio(),size.height);
    runtime.recordStats({...runtime.stats,frames:runtime.stats.frames+1,drawCalls:gl.info.render.calls,nodes:items.length,edges:edges.count,geometries:gl.info.memory.geometries,textures:gl.info.memory.textures,programs:gl.info.programs?.length??0,dpr:gl.getPixelRatio()});
    if(!host.current)return;
    const viewKey=JSON.stringify([c,size.width,size.height,selected,lowPower]);
    if(labelView.current===viewKey)return;labelView.current=viewKey;
    const occupied:Array<{x:number;y:number;width:number;height:number}>=[],hostRect=host.current.getBoundingClientRect();
    const obstacles=Array.from(document.querySelectorAll<HTMLElement>('[data-atlas-tools],[data-atlas-intro]')).map(el=>{const r=el.getBoundingClientRect();return {x:r.x-hostRect.x-6,y:r.y-hostRect.y-6,width:r.width+12,height:r.height+12};});
    const overlaps=(a:{x:number;y:number;width:number;height:number},b:{x:number;y:number;width:number;height:number})=>a.x<b.x+b.width+5&&a.x+a.width+5>b.x&&a.y<b.y+b.height+5&&a.y+a.height+5>b.y;
    const labelElements=Array.from(host.current.querySelectorAll<HTMLElement>('[data-atlas-node]'));
    // Batch all initial style writes, then all measurements. Camera movement
    // reuses dimensions; transforms do not force per-label layout each frame.
    const unmeasured=labelElements.filter(el=>!labelSizes.current.has(el));
    for(const el of unmeasured){el.style.display='block';el.style.visibility='hidden';el.style.width='max-content';}
    for(const el of unmeasured)labelSizes.current.set(el,{width:el.offsetWidth,height:el.offsetHeight});
    let visibleLabels=0;
    for(const el of labelElements){
      const item=index.get(el.dataset.atlasNode!);if(!item){el.style.display='none';continue;}
      const measured=labelSizes.current.get(el)!,w=measured.width,h=measured.height;
      const v=new Vector3(item.point.x,item.point.y,item.point.z).project(camera),x=(v.x+1)*size.width/2,y=(1-v.y)*size.height/2,gap=Math.max(item.ref.id===selected?14:8,ballRadius*size.height/(Math.max(.06,camera.position.distanceTo(new Vector3(item.point.x,item.point.y,item.point.z)))*Math.tan(46*Math.PI/360))+5);
      const candidates=[gap,gap+20,gap+42,gap+72].flatMap(g=>[{x:x-w/2,y:y+g},{x:x-w/2,y:y-g-h},{x:x+g,y:y-h/2},{x:x-g-w,y:y-h/2},{x:x+g,y:y-g-h},{x:x-g-w,y:y+g}]).map(p=>({...p,width:w,height:h}));
      const rect=v.z>-1&&v.z<1?candidates.find(r=>r.x>=8&&r.y>=8&&r.x+r.width<=size.width-8&&r.y+r.height<=size.height-8&&![...occupied,...obstacles].some(o=>overlaps(r,o))):undefined;
      const leader=host.current.querySelector<HTMLElement>(`[data-atlas-leader="${CSS.escape(item.ref.id)}"]`);if(leader){leader.style.display=rect?'block':'none';if(rect){const lx=rect.x+w/2,ly=rect.y+h/2;leader.style.left=`${x}px`;leader.style.top=`${y}px`;leader.style.width=`${Math.hypot(lx-x,ly-y)}px`;leader.style.transform=`rotate(${Math.atan2(ly-y,lx-x)}rad)`;}}el.style.visibility='visible';el.style.display=rect?'block':'none';if(rect){el.style.left='0';el.style.top='0';el.style.transform=`translate3d(${rect.x}px,${rect.y}px,0)`;occupied.push(rect);visibleLabels++;}
    }
    runtime.recordLabels(performance.now()-started,visibleLabels);
  });
  return <>
    <color attach="background" args={["#060a14"]}/><fogExp2 attach="fog" args={["#060a14",overview?.mode==='benchmark'?.002:overview?.mode==='user'?.006:.012]}/>
    <Cosmos lowPower={lowPower} clock={lightUniforms}/>
    <ambientLight intensity={.15}/><hemisphereLight args={["#e0eeff","#060a14",.35]}/><directionalLight position={[-20,35,25]} intensity={1.4} color="#fff8ed"/><directionalLight position={[25,-8,-20]} intensity={.6} color="#8cb8ff"/>
    {!lowPower&&<CelestialBloom/>}
    <primitive object={balls} dispose={null}/>
    <points geometry={sparks.geometry} material={sparks.material} frustumCulled={false}/>
    {clouds&&mist.map((m,i)=><group key={m.id} position={m.center}>{[0,1,2].map(layer=><mesh key={layer} rotation={[.3+i*.32+layer*Math.PI/3,i*.63+layer*Math.PI/3,.2]}><planeGeometry args={[m.radius*3,m.radius*2]}/><shaderMaterial vertexShader={cloudVertex} fragmentShader={cloudFragment} uniforms={{tint:{value:new Color(tint(m.id))}}} transparent depthWrite={false} side={DoubleSide}/></mesh>)}</group>)}
    <mesh geometry={edges.geometry} material={edges.material} frustumCulled={false}/>
    <points geometry={edges.dustGeometry} material={edges.dustMaterial} frustumCulled={false}/>
    <points geometry={particles.geometry} material={particles.material} frustumCulled={false}/>
  </>;
}
class Boundary extends Component<{children:ReactNode;onFailure:()=>void},{failed:boolean}>{override state={failed:false};static getDerivedStateFromError(){return {failed:true};}override componentDidCatch(){this.props.onFailure();}override render(){return this.state.failed?null:this.props.children;}}
export function World(props:Props){return process.env.NEXT_PUBLIC_ATLAS_UNIVERSE==="0"?<LegacyWorld {...props}/>:<UniverseWorld {...props}/>;}
function UniverseWorld(props:Props){
  const [candidates,setCandidates]=useState<string[]>([]),[clouds,setClouds]=useState(true),[lowPower,setLowPower]=useState(false),[animate,setAnimate]=useState(true);
  const reducedMotion=useReducedLightMotion(),motion=animate&&!lowPower&&!reducedMotion&&!props.reading;
  const shownIds=new Set(props.overview?.nodes.map(n=>n.id));
  const ids=props.overview?props.graph.nodes.filter(n=>shownIds.has(n.id)):props.frame?.projection.graph.nodes??[],selected=props.frame?.context.intent.selectedNodeId,priority=new Set(props.frame?[...props.frame.context.intent.contextLandmarkIds,...props.frame.projection.graph.bridges.flatMap(b=>{const e=props.frame!.projection.graph.edges.find(e=>e.id===b.edgeId);return e?[e.sourceId,e.targetId]:[];})]:[]);
  const bridges=new Set(props.frame?.projection.graph.bridges.flatMap(b=>{const e=props.frame!.projection.graph.edges.find(e=>e.id===b.edgeId);return e?[e.sourceId,e.targetId]:[];})??[]);
  const labels=[...ids].filter(n=>!selected||n.id===selected||priority.has(n.id)||bridges.has(n.id)).sort((a,b)=>(b.id===selected?4:bridges.has(b.id)?3:priority.has(b.id)?2:b.importance)-(a.id===selected?4:bridges.has(a.id)?3:priority.has(a.id)?2:a.importance)).slice(0,Math.min(lowPower||props.semanticLevel===0?6:14,props.frame?.context.intent.budget.labels??35));
  return <><Boundary onFailure={props.onFailure}><Canvas frameloop="demand" camera={{fov:46,near:.1,far:10000}} dpr={[1,lowPower?1:1.5]} gl={{alpha:true,antialias:true}} fallback={<p>此设备未能建立三维画布，请使用文字节点浏览。</p>}><Scene {...props} onCandidates={setCandidates} clouds={clouds&&!lowPower} lowPower={lowPower} motion={motion}/></Canvas></Boundary>
    <div className={s.labels}>{labels.map(n=><span className={s.leader} data-atlas-leader={n.id} key={n.id}/>)}{labels.map(n=><button className={s.nodeLabel} data-primary={priority.has(n.id)} data-selected={n.id===selected} data-atlas-node={n.id} key={n.id} onClick={()=>props.onPick(n.id)}>{label(n.title)}</button>)}</div>
    <details className={s.cloudToggle} data-atlas-tools onKeyDown={dismissSettings}><summary>画面设置</summary><div className={s.settingsBody}><label title={reducedMotion?"跟随系统减少动态效果设置":lowPower?"省电模式暂停动态光效":"慢呼吸与关系流光，可随时暂停"}><input type="checkbox" aria-label="动态光效" checked={motion} disabled={reducedMotion||lowPower} onChange={e=>setAnimate(e.target.checked)}/>动态光效</label><label><input type="checkbox" checked={clouds} onChange={e=>setClouds(e.target.checked)}/>薄云</label><label><input type="checkbox" checked={lowPower} onChange={e=>setLowPower(e.target.checked)}/>省电</label></div></details>
    {candidates.length>0&&<section className={s.pickList} data-atlas-tools aria-label="选择重叠节点"><p>这里有多个光球</p>{candidates.map(id=><button key={id} onClick={()=>{setCandidates([]);props.onPick(id);}}>{label(props.graph.nodes.find(n=>n.id===id)?.title??id)}</button>)}<button onClick={()=>setCandidates([])}>取消选择</button></section>}
  </>;
}
