import {AdditiveBlending,BufferGeometry,Color,Float32BufferAttribute,ShaderMaterial} from 'three';
import {lightSeed} from './energy';
export type Orb={id:string;point:{x:number;y:number;z:number};radius:number;color:string;activity?:number};
export function buildOrbSparks(target:Orb[]|number,clock:{lightTime:{value:number};lightMotion:{value:number}}){
 const capacity=Math.max(0,typeof target==='number'?target:target.length);
 const maxPoints=capacity*3;
 const positions=new Float32Array(maxPoints*3),colors=new Float32Array(maxPoints*3),phases=new Float32Array(maxPoints),radii=new Float32Array(maxPoints);
 const posAttr=new Float32BufferAttribute(positions,3),tintAttr=new Float32BufferAttribute(colors,3),phaseAttr=new Float32BufferAttribute(phases,1),radiusAttr=new Float32BufferAttribute(radii,1);
 const activityAttr=new Float32BufferAttribute(new Float32Array(maxPoints),1);
 const geometry=new BufferGeometry().setAttribute('position',posAttr).setAttribute('tint',tintAttr).setAttribute('phase',phaseAttr).setAttribute('radius',radiusAttr).setAttribute('activity',activityAttr);
 const material=new ShaderMaterial({uniforms:{...clock,viewportHeight:{value:900},dpr:{value:1}},transparent:true,depthWrite:false,blending:AdditiveBlending,
 vertexShader:`attribute vec3 tint;attribute float phase;attribute float radius;attribute float activity;uniform float lightTime;uniform float lightMotion;uniform float viewportHeight;uniform float dpr;varying vec3 vTint;varying float vFade;
 void main(){float t=phase*6.283+lightTime*lightMotion*activity*(.18+phase*.12);vec3 offset=vec3(cos(t),sin(t)*cos(phase*6.),sin(t)*sin(phase*6.))*radius*.62;vec4 eye=modelViewMatrix*vec4(position+offset,1.);gl_Position=projectionMatrix*eye;float size=radius*viewportHeight*projectionMatrix[1][1]/max(.06,-eye.z);gl_PointSize=clamp(size*.22*dpr,1.,9.);vFade=smoothstep(3.,12.,size)*activity;vTint=mix(tint,vec3(1.),.4);}`,
 fragmentShader:`varying vec3 vTint;varying float vFade;void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;gl_FragColor=vec4(vTint,exp(-r*r*4.)*vFade*.8);}`});
 function update(orbs:Orb[]){
   if(orbs.length>capacity)throw new RangeError('Node drawing set exceeds its spark capacity');
   const count=Math.min(orbs.length,capacity);
   for(let idx=0;idx<count;idx++){
     const orb=orbs[idx]!,col=new Color(orb.color);
     for(let i=0;i<3;i++){
       const pIdx=idx*3+i;
       posAttr.setXYZ(pIdx,orb.point.x,orb.point.y,orb.point.z);
       tintAttr.setXYZ(pIdx,col.r,col.g,col.b);
       phaseAttr.setX(pIdx,lightSeed(orb.id+':inside:'+i));
       radiusAttr.setX(pIdx,orb.radius);
       activityAttr.setX(pIdx,orb.activity??0);
     }
   }
   posAttr.needsUpdate=true;tintAttr.needsUpdate=true;phaseAttr.needsUpdate=true;radiusAttr.needsUpdate=true;activityAttr.needsUpdate=true;
   geometry.setDrawRange(0,count*3);
 }
 if(Array.isArray(target))update(target);else geometry.setDrawRange(0,0);
 return{geometry,material,update,setViewport:(dpr:number,height:number)=>{material.uniforms.dpr!.value=dpr;material.uniforms.viewportHeight!.value=height;},dispose:()=>{geometry.dispose();material.dispose();}};
}
