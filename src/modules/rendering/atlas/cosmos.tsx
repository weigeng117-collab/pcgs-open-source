"use client";
import {useRef,useMemo,useEffect} from 'react';
import {useFrame} from '@react-three/fiber';
import type {LightUniforms} from './light-clock';
import {breathGLSL} from './energy';
import {BackSide,BufferGeometry,Float32BufferAttribute,ShaderMaterial,AdditiveBlending,type Group} from 'three';

// Decorative sky only: no graph identities, labels, picking or layout participation.
// Direction-based noise lives on a sphere; turning the camera reveals another region.
const vertex=`varying vec3 skyDirection;
void main(){skyDirection=position;vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position=p.xyww;}`;
const fragment=`precision highp float; varying vec3 skyDirection; uniform float quality;
uniform float lightTime; uniform float lightMotion; uniform float ambientMotion;
${breathGLSL}
float hash(vec3 p){p=fract(p*.3183099+vec3(.11,.37,.71));p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float field(vec3 p){float n=0.,a=.5;for(int i=0;i<5;i++){if(float(i)>quality)break;n+=a*noise(p);p=p*2.03+vec3(3.1,1.7,4.9);a*=.5;}return n;}
void main(){vec3 d=normalize(skyDirection);float n=field(d*3.5+vec3(8.,2.,6.));
float band=exp(-pow((d.y+.48*d.x+.12)/.18,2.));
// 宇宙星纱共享深空 ~12s 呼吸节奏，约 3% 微弱起伏，极暗深空基底完全不变
float skyWave=1.+ambientMotion*ambientBreath(lightTime,0.0)*.03;
float veil=pow(smoothstep(.24,.77,n),2.)*band*skyWave;
vec3 color=vec3(.0005,.0009,.0022)+veil*mix(vec3(.015,.028,.038),vec3(.048,.020,.051),smoothstep(.3,.7,field(d*2.+4.)));
color+=vec3(.003,.006,.012)*pow(field(d*6.+11.),3.)*skyWave;
// A remote, off-axis celestial glow; part of the sky, never a knowledge node.
float remote=1.-dot(d,normalize(vec3(-.72,.28,-.63)));
color+=vec3(.075,.10,.16)*exp(-remote*1500.)+vec3(.012,.022,.042)*exp(-remote*85.);
// Sparse, very faint pinpricks behind the substantially brighter knowledge bodies.
vec3 cell=d*430.,grid=floor(cell),f=fract(cell)-.5;float seed=hash(grid);
float star=step(.9985,seed)*exp(-dot(f,f)*38.);
float starBlink=1.+ambientMotion*ambientBreath(lightTime,seed)*.05;
color+=star*mix(vec3(.13,.17,.24),vec3(.25,.20,.15),hash(grid+7.))*starBlink;
gl_FragColor=vec4(color,1.);
#include <colorspace_fragment>
}`;
export function Cosmos({lowPower,clock}:{lowPower:boolean;clock:LightUniforms}){
 const skyUniforms=useMemo(()=>({...clock,quality:{value:lowPower?2:4}}),[clock,lowPower]);
 const sky=useRef<Group>(null);
 const stars=useMemo(()=>{
  const count=lowPower?1200:3600,positions:number[]=[],sizes:number[]=[],lights:number[]=[];let seed=2048;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<count;i++){const y=1-2*random(),a=random()*Math.PI*2,r=Math.sqrt(1-y*y);positions.push(Math.cos(a)*r*950,y*950,Math.sin(a)*r*950);sizes.push(.65+Math.pow(random(),8)*1.7);lights.push(.1+Math.pow(random(),4)*.38);}
  const geometry=new BufferGeometry();geometry.setAttribute('position',new Float32BufferAttribute(positions,3));geometry.setAttribute('starSize',new Float32BufferAttribute(sizes,1));geometry.setAttribute('lightness',new Float32BufferAttribute(lights,1));
  const material=new ShaderMaterial({uniforms:{...clock,dpr:{value:1}},vertexShader:`attribute float starSize;attribute float lightness;uniform float dpr;varying float light;
  void main(){light=lightness;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_PointSize=starSize*dpr;}`,fragmentShader:`uniform float lightTime;uniform float ambientMotion;varying float light;
  ${breathGLSL}
  void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;float b=1.+ambientMotion*ambientBreath(lightTime,light)*.04;gl_FragColor=vec4(vec3(.72,.82,1.)*light*b,1.-smoothstep(.1,1.,r));}`,transparent:true,depthWrite:false,blending:AdditiveBlending});return {geometry,material,setDpr:(value:number)=>{material.uniforms.dpr!.value=value;}};
 },[lowPower,clock]);
 useEffect(()=>()=>{stars.geometry.dispose();stars.material.dispose();},[stars]);
 useFrame(({camera,gl})=>{sky.current?.position.copy(camera.position);stars.setDpr(gl.getPixelRatio());});
 return <group ref={sky}>
  <mesh renderOrder={-1000} frustumCulled={false}><sphereGeometry args={[1000,32,16]}/><shaderMaterial vertexShader={vertex} fragmentShader={fragment} uniforms={skyUniforms} side={BackSide} depthWrite={false} depthTest={false} toneMapped={false}/></mesh>
  <points geometry={stars.geometry} material={stars.material} renderOrder={-999} frustumCulled={false}/>
 </group>;
}
