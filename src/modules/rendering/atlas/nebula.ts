import {AdditiveBlending,BufferAttribute,BufferGeometry,Color,DoubleSide,Float32BufferAttribute,ShaderMaterial} from 'three';
import {NEBULA_BOW,breathGLSL,energyCurve,lightSeed} from './energy';
type Point={x:number;y:number;z:number};
export type Link={id:string;a:Point;b:Point;color:string;weight?:number;focused:boolean;directional?:boolean};
type Clock={lightTime:{value:number};lightMotion:{value:number};ambientMotion?:{value:number}};
/** Weight is recorded relation strength, never confidence or inferred causality. */
export function relationRadiance(weight:unknown){const strength=typeof weight==='number'&&Number.isFinite(weight)?Math.max(0,Math.min(1,weight)):.5;return .14+.86*strength;}
export const ribbonVertex=`attribute vec3 tangent;attribute vec3 tint;attribute float side;attribute float along;attribute float strength;attribute float ribbonWidth;attribute float seed;attribute float dir;attribute float attention;attribute float selected;
varying vec3 vTint;varying float vSide;varying float vAlong;varying float vStrength;varying float vSeed;varying float vDir;varying float vAttention;varying float vSelected;
void main(){vTint=tint;vSide=side;vAlong=along;vStrength=strength;vSeed=seed;vDir=dir;vAttention=attention;vSelected=selected;vec4 p=modelViewMatrix*vec4(position,1.);vec3 t=mat3(modelViewMatrix)*tangent;vec2 across=normalize(vec2(-t.y,t.x)+vec2(.00001));float widthScale=mix(0.65,1.25,clamp(vAttention+vSelected*.35,0.,1.5));p.xy+=across*side*ribbonWidth*widthScale;gl_Position=projectionMatrix*p;}`;
export const ribbonFragment=`uniform float lightTime;uniform float lightMotion;uniform float ambientMotion;varying vec3 vTint;varying float vSide;varying float vAlong;varying float vStrength;varying float vSeed;varying float vDir;varying float vAttention;varying float vSelected;
${breathGLSL}
void main(){
  float motion=lightMotion*vAttention;
  float wave=ambientBreath(lightTime,vSeed);
  // 全局共享 12s 呼吸节奏包络，节点与所有连线形态共振
  float pulse=1.+ambientMotion*wave*.06+motion*(.88+.12*breath(lightTime,vSeed)-1.);
  float fade=smoothstep(0.,.025,vAlong)*smoothstep(0.,.025,1.-vAlong);

  // 基础细线：默认极细且宁静，由真实 vStrength 决定基础辐射；闲置时微弱对向细流（tiny opposing flow）
  float edgeWidth=mix(0.10, 0.45, clamp(vAttention*0.7+vSelected*0.3,0.,1.));
  float edge=1.-smoothstep(edgeWidth*0.5, edgeWidth, abs(vSide));
  float body=exp(-vSide*vSide*24.0)*.11;
  float core=exp(-vSide*vSide*480.0)*.08;

  // 状态 A 宁静丝线：在闲置或低关注下，有极其克制的双向微细流动，随真实强度与共享呼吸舒展
  float idleTravel=fract(lightTime*0.015+vSeed);
  float idleDist=min(abs(vAlong-idleTravel),abs(vAlong-(1.-idleTravel)));
  float idleFlow=exp(-idleDist*idleDist/0.0035)*0.25*ambientMotion;
  float folds=.88+.12*sin(vAlong*22.+vSeed*6.+vSide*4.)+idleFlow;

  // 严格由 vStrength 约束基础亮度，杜绝全图洗白
  float baseAlpha=edge*fade*(body*folds+core)*(vStrength*0.75)*pulse;
  vec3 color=mix(vTint, vec3(0.92,0.96,1.0), core*1.6);

  // 状态 B：对称激活（paired opposing travelling glints），成对向相反方向旅行的闪光，随真实强度律动
  if (vAttention > 0.5 && vDir < 0.5) {
     float travel=fract(lightTime*(.06+vSeed*.025)+vSeed);
     float d=min(abs(vAlong-travel),abs(vAlong-(1.-travel)));
     float glint=exp(-d*d/0.0018);
     float starlight=(exp(-vAlong*45.0)+exp(-(1.0-vAlong)*45.0))*0.65+glint*0.55;
     float starlightAlpha=starlight*edge*fade*motion*(vStrength*0.85)*pulse;
     baseAlpha += starlightAlpha;
     color += vTint * (starlight * motion * vStrength * 0.75);
  }

  // 状态 C：定向关系长河流动（平缓慢流，必须由真实 strength 衰减，绝不暗示因果系统证实）
  if (vAttention > 0.5 && vDir > 0.5) {
     float riverEdge=1.-smoothstep(0.4, 0.85, abs(vSide));
     float t=fract(vAlong-lightTime*0.14*motion);
     float flow=pow(sin(t*3.14159), 2.2);
     float flowAlpha=riverEdge*fade*flow*motion*(vStrength*0.7)*pulse;
     baseAlpha += flowAlpha;
     color += vTint * (flow * motion * vStrength * 0.8);
  }

  // 状态 D：精确选中的依据关联边（保持共享呼吸，证据聚焦温暖微光）
  if (vSelected > 0.5) {
     float selGlow=exp(-vSide*vSide*12.0)*0.22*fade*vStrength*pulse;
     baseAlpha += selGlow;
     color = mix(color, vec3(1.0, 0.95, 0.82), 0.35);
  }

  gl_FragColor=vec4(color, clamp(baseAlpha, 0.0, 1.0));
}
`;
const dustVertex=`attribute vec3 anchorA;attribute vec3 anchorB;attribute vec3 anchorC;attribute vec3 tint;attribute float seed;attribute float phase;attribute float orbitRadius;attribute float strength;attribute float attention;
uniform float lightTime;uniform float lightMotion;uniform float ambientMotion;uniform float viewportHeight;uniform float dpr;varying vec3 vTint;varying float vOpacity;
${breathGLSL}
void main(){float motion=mix(ambientMotion*.25,lightMotion,attention);float direction=mod(floor(seed*1000.),2.)<1.?1.:-1.;float t=fract(phase+lightTime*.018*direction*motion);vec3 axis=mix(anchorB-anchorA,anchorC-anchorB,t);if(length(axis)<.0001)axis=vec3(0.,1.,0.);axis=normalize(axis);vec3 reference=abs(axis.y)<.9?vec3(0.,1.,0.):vec3(1.,0.,0.);vec3 u=normalize(cross(axis,reference)),v=cross(axis,u);float angle=seed*62.83+lightTime*(.08+seed*.08)*motion;
vec3 p=(1.-t)*(1.-t)*anchorA+2.*(1.-t)*t*anchorB+t*t*anchorC+(cos(angle)*u+sin(angle)*v)*orbitRadius*(.35+.65*sin(phase*3.14159));
vec4 eye=modelViewMatrix*vec4(p,1.);gl_Position=projectionMatrix*eye;gl_PointSize=clamp((.004+seed*.007)*dpr*viewportHeight*projectionMatrix[1][1]/max(.06,-eye.z),1.,7.);vTint=tint;
float breathWave=1.+ambientMotion*ambientBreath(lightTime,seed)*.06;
vOpacity=strength*mix(ambientMotion*.18,attention,attention)*(.25+.75*sin(t*3.14159))*breathWave;}
`;
const dustFragment=`varying vec3 vTint;varying float vOpacity;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;gl_FragColor=vec4(vTint*1.2,exp(-r*r*4.)*(1.-smoothstep(.65,1.,r))*vOpacity*.55);}
`;
/** One mesh and one particle batch for all real links; no per-edge draw calls. */
export function buildNebula(target:Link[]|number,radius:number,clock:Clock,lowPower:boolean){
 const capacity=Math.max(0,typeof target==='number'?target:target.length);
 const segments=lowPower?96:256;
 const vertsPerLink=(segments+1)*2;
 const indicesPerLink=segments*6;
 const dustPerLink=lowPower?20:72;

 const maxRibbonVerts=capacity*vertsPerLink;
 const maxRibbonIndices=capacity*indicesPerLink;
 const maxDustVerts=capacity*dustPerLink;

 const posArray=new Float32Array(maxRibbonVerts*3);
 const tanArray=new Float32Array(maxRibbonVerts*3);
 const tintArray=new Float32Array(maxRibbonVerts*3);
 const sideArray=new Float32Array(maxRibbonVerts);
 const alongArray=new Float32Array(maxRibbonVerts);
 const strArray=new Float32Array(maxRibbonVerts);
 const widthArray=new Float32Array(maxRibbonVerts);
 const seedArray=new Float32Array(maxRibbonVerts);
 const dirArray=new Float32Array(maxRibbonVerts);

 const posAttr=new Float32BufferAttribute(posArray,3);
 const tanAttr=new Float32BufferAttribute(tanArray,3);
 const tintAttr=new Float32BufferAttribute(tintArray,3);
 const sideAttr=new Float32BufferAttribute(sideArray,1);
 const alongAttr=new Float32BufferAttribute(alongArray,1);
 const strAttr=new Float32BufferAttribute(strArray,1);
 const widthAttr=new Float32BufferAttribute(widthArray,1);
 const seedAttr=new Float32BufferAttribute(seedArray,1);
 const dirAttr=new Float32BufferAttribute(dirArray,1);
 const attentionAttr=new Float32BufferAttribute(new Float32Array(maxRibbonVerts),1);
 const selectedAttr=new Float32BufferAttribute(new Float32Array(maxRibbonVerts),1);

 const indices=new Uint32Array(maxRibbonIndices);
 for(let l=0;l<capacity;l++){
  const offset=l*vertsPerLink;
  const baseIdx=l*indicesPerLink;
  for(let i=0;i<segments;i++){
   const j=offset+i*2;
   const k=baseIdx+i*6;
   indices[k]=j;indices[k+1]=j+1;indices[k+2]=j+2;
   indices[k+3]=j+1;indices[k+4]=j+3;indices[k+5]=j+2;
  }
 }

 const geometry=new BufferGeometry();
 geometry.setAttribute('position',posAttr);
 geometry.setAttribute('tangent',tanAttr);
 geometry.setAttribute('tint',tintAttr);
 geometry.setAttribute('side',sideAttr);
 geometry.setAttribute('along',alongAttr);
 geometry.setAttribute('strength',strAttr);
 geometry.setAttribute('ribbonWidth',widthAttr);
 geometry.setAttribute('seed',seedAttr);
 geometry.setAttribute('dir',dirAttr);
 geometry.setAttribute('attention',attentionAttr);
 geometry.setAttribute('selected',selectedAttr);
 geometry.setIndex(new BufferAttribute(indices,1));

 const dustPosArray=new Float32Array(maxDustVerts*3);
 const dustAnchorAArray=new Float32Array(maxDustVerts*3);
 const dustAnchorBArray=new Float32Array(maxDustVerts*3);
 const dustAnchorCArray=new Float32Array(maxDustVerts*3);
 const dustTintArray=new Float32Array(maxDustVerts*3);
 const dustSeedArray=new Float32Array(maxDustVerts);
 const dustPhaseArray=new Float32Array(maxDustVerts);
 const dustOrbitArray=new Float32Array(maxDustVerts);
 const dustStrArray=new Float32Array(maxDustVerts);

 const dustPosAttr=new Float32BufferAttribute(dustPosArray,3);
 const dustAnchorAAttr=new Float32BufferAttribute(dustAnchorAArray,3);
 const dustAnchorBAttr=new Float32BufferAttribute(dustAnchorBArray,3);
 const dustAnchorCAttr=new Float32BufferAttribute(dustAnchorCArray,3);
 const dustTintAttr=new Float32BufferAttribute(dustTintArray,3);
 const dustSeedAttr=new Float32BufferAttribute(dustSeedArray,1);
 const dustPhaseAttr=new Float32BufferAttribute(dustPhaseArray,1);
 const dustOrbitAttr=new Float32BufferAttribute(dustOrbitArray,1);
 const dustStrAttr=new Float32BufferAttribute(dustStrArray,1);
 const dustAttentionAttr=new Float32BufferAttribute(new Float32Array(maxDustVerts),1);

 const dustGeometry=new BufferGeometry();
 dustGeometry.setAttribute('position',dustPosAttr);
 dustGeometry.setAttribute('anchorA',dustAnchorAAttr);
 dustGeometry.setAttribute('anchorB',dustAnchorBAttr);
 dustGeometry.setAttribute('anchorC',dustAnchorCAttr);
 dustGeometry.setAttribute('tint',dustTintAttr);
 dustGeometry.setAttribute('seed',dustSeedAttr);
 dustGeometry.setAttribute('phase',dustPhaseAttr);
 dustGeometry.setAttribute('orbitRadius',dustOrbitAttr);
 dustGeometry.setAttribute('strength',dustStrAttr);
 dustGeometry.setAttribute('attention',dustAttentionAttr);

 const material=new ShaderMaterial({uniforms:{ambientMotion:{value:0},...clock},vertexShader:ribbonVertex,fragmentShader:ribbonFragment,transparent:true,depthWrite:false,side:DoubleSide,blending:AdditiveBlending});
 const dustMaterial=new ShaderMaterial({uniforms:{ambientMotion:{value:0},...clock,viewportHeight:{value:900},dpr:{value:1}},vertexShader:dustVertex,fragmentShader:dustFragment,transparent:true,depthWrite:false,blending:AdditiveBlending});

 let currentLinks:Link[]=[];
 let lastFocusSet=new Set<string>();
 let lastSelectedEdgeId:string|null=null;

 function updateLinks(links:Link[],rad:number){
  if(links.length>capacity)throw new RangeError('Relation drawing set exceeds its buffer capacity');
  currentLinks=links;
  const count=links.length;
  for(let l=0;l<count;l++){
   const link=links[l]!;
   const curve=energyCurve(link.a,link.b,link.id,NEBULA_BOW);
   const color=new Color(link.color);
   const isFoc=lastFocusSet.has(link.id)||(link.focused??false);
   const isSel=lastSelectedEdgeId===link.id;
   const strength=relationRadiance(link.weight)*(isFoc?1:.38);
   const seed=lightSeed(link.id);
   const dirVal=link.directional?1:0;
   const vOffset=l*vertsPerLink;

   for(let i=0;i<=segments;i++){
    const t=i/segments;
    const p=curve.getPoint(t);
    const tangent=curve.getTangent(t);
    const base=vOffset+i*2;
    for(let sIdx=0;sIdx<2;sIdx++){
     const idx=base+sIdx;
     const side=sIdx===0?-1:1;
     posAttr.setXYZ(idx,p.x,p.y,p.z);
     tanAttr.setXYZ(idx,tangent.x,tangent.y,tangent.z);
     tintAttr.setXYZ(idx,color.r,color.g,color.b);
     sideAttr.setX(idx,side);
     alongAttr.setX(idx,t);
     strAttr.setX(idx,strength);
     widthAttr.setX(idx,rad*4.2);
     seedAttr.setX(idx,seed);
     dirAttr.setX(idx,dirVal);
     attentionAttr.setX(idx,isFoc?1:0);
     selectedAttr.setX(idx,isSel?1:0);
    }
   }

   const dOffset=l*dustPerLink;
   for(let k=0;k<dustPerLink;k++){
    const phase=(k+.5)/dustPerLink;
    const s=lightSeed(link.id+':dust:'+k);
    const p=curve.getPoint(phase);
    const dIdx=dOffset+k;
    dustPosAttr.setXYZ(dIdx,p.x,p.y,p.z);
    dustAnchorAAttr.setXYZ(dIdx,curve.v0.x,curve.v0.y,curve.v0.z);
    dustAnchorBAttr.setXYZ(dIdx,curve.v1.x,curve.v1.y,curve.v1.z);
    dustAnchorCAttr.setXYZ(dIdx,curve.v2.x,curve.v2.y,curve.v2.z);
    dustTintAttr.setXYZ(dIdx,color.r,color.g,color.b);
    dustSeedAttr.setX(dIdx,s);
    dustPhaseAttr.setX(dIdx,phase);
    dustOrbitAttr.setX(dIdx,rad*(1.8+4*s));
    dustStrAttr.setX(dIdx,strength);
    dustAttentionAttr.setX(dIdx,isFoc?1:0);
   }
  }

  posAttr.needsUpdate=true;tanAttr.needsUpdate=true;tintAttr.needsUpdate=true;sideAttr.needsUpdate=true;
  alongAttr.needsUpdate=true;strAttr.needsUpdate=true;widthAttr.needsUpdate=true;seedAttr.needsUpdate=true;dirAttr.needsUpdate=true;
  attentionAttr.needsUpdate=true;selectedAttr.needsUpdate=true;
  dustPosAttr.needsUpdate=true;dustAnchorAAttr.needsUpdate=true;dustAnchorBAttr.needsUpdate=true;dustAnchorCAttr.needsUpdate=true;
  dustTintAttr.needsUpdate=true;dustSeedAttr.needsUpdate=true;dustPhaseAttr.needsUpdate=true;dustOrbitAttr.needsUpdate=true;dustStrAttr.needsUpdate=true;
  dustAttentionAttr.needsUpdate=true;

  geometry.setDrawRange(0,count*indicesPerLink);
  dustGeometry.setDrawRange(0,count*dustPerLink);
 }

 function setFocus(ids:ReadonlySet<string>,selectedEdgeId?:string|null){
  lastFocusSet=new Set(ids);
  lastSelectedEdgeId=selectedEdgeId??null;
  const count=Math.min(currentLinks.length,capacity);
  for(let l=0;l<count;l++){
   const link=currentLinks[l]!;
   const isSel=lastSelectedEdgeId===link.id;
   const isFoc=ids.has(link.id)||isSel;
   const value=relationRadiance(link.weight)*(isFoc?1:.38);
   const vOffset=l*vertsPerLink;
   for(let j=0;j<vertsPerLink;j++){
     strAttr.setX(vOffset+j,value);
     attentionAttr.setX(vOffset+j,isFoc?1:0);
     selectedAttr.setX(vOffset+j,isSel?1:0);
   }
   const dOffset=l*dustPerLink;
   for(let j=0;j<dustPerLink;j++){
     dustStrAttr.setX(dOffset+j,value);
     dustAttentionAttr.setX(dOffset+j,isFoc?1:0);
   }
  }
  strAttr.needsUpdate=true;
  selectedAttr.needsUpdate=true;
  dustStrAttr.needsUpdate=true;
  attentionAttr.needsUpdate=true;dustAttentionAttr.needsUpdate=true;
 }

 if(Array.isArray(target)){
  updateLinks(target,radius);
 } else {
  geometry.setDrawRange(0,0);
  dustGeometry.setDrawRange(0,0);
 }

 return{
  geometry,material,dustGeometry,dustMaterial,
  get count(){return currentLinks.length;},
  updateLinks,
  setFocus,
  setViewport:(dpr:number,height:number)=>{dustMaterial.uniforms.dpr!.value=dpr;dustMaterial.uniforms.viewportHeight!.value=height;},
  dispose:()=>{geometry.dispose();material.dispose();dustGeometry.dispose();dustMaterial.dispose();}
 };
}

/** A maximum-strength forest keeps the overview legible. Explicit focus links
 * remain present even when they complete a cycle. Never generates a new edge. */
export function selectNebulaEdges<E extends {id:string;sourceId:string;targetId:string;weight:number}>(edges:E[],important:Set<string>,cap:number):E[]{
 const parent=new Map<string,string>();const root=(id:string):string=>{let p=id;while(parent.has(p)&&parent.get(p)!==p)p=parent.get(p)!;return p;};
 const sorted=[...edges].sort((a,b)=>Number(important.has(b.id))-Number(important.has(a.id))||b.weight-a.weight||a.id.localeCompare(b.id)),selected:E[]=[];
 for(const edge of sorted){if(selected.length>=cap)break;const a=root(edge.sourceId),b=root(edge.targetId);if(a===b&&!important.has(edge.id))continue;selected.push(edge);if(a!==b)parent.set(a,b);}
 return selected;
}
