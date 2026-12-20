import {QuadraticBezierCurve3,Vector3} from 'three';

export const NEBULA_BOW=2.6;
type Point={x:number;y:number;z:number};
/** Stable per-identity phase; unrelated to graph importance or confidence. */
export function lightSeed(id:string){let h=2166136261;for(const c of id)h=Math.imul(h^c.charCodeAt(0),16777619);return (h>>>0)/4294967296;}
/** A modest three-dimensional bow, anchored to the two real node positions. */
export function energyCurve(a:Point,b:Point,id:string,bow=1){
 const start=new Vector3(a.x,a.y,a.z),end=new Vector3(b.x,b.y,b.z),axis=end.clone().sub(start),length=axis.length();
 axis.normalize();const reference=Math.abs(axis.y)<.85?new Vector3(0,1,0):new Vector3(1,0,0);
 const normal=new Vector3().crossVectors(axis,reference).normalize();
 normal.applyAxisAngle(axis,lightSeed(id)*Math.PI*2);
 const control=start.clone().add(end).multiplyScalar(.5).addScaledVector(normal,length*(.12+.08*lightSeed(id+'bend'))*bow);
 return new QuadraticBezierCurve3(start,control,end);
}
// One slow 5–8 second breath per identity. No displacement, picking drift or flashing.
export const breathGLSL=`float breath(float seconds,float seed){return .5+.5*sin(seconds*(.78+seed*.42)+seed*6.2831853);}
// One twelve-second envelope across the scene, softened by per-identity phase.
float ambientBreath(float seconds,float seed){return .7*sin(seconds*.52)+.3*sin(seconds*(.42+seed*.12)+seed*6.2831853);}`;
export const energyVertex=`attribute float along;attribute float seed;attribute vec3 tint;varying float vAlong;varying float vSeed;varying vec3 vTint;
void main(){vAlong=along;vSeed=seed;vTint=tint;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
export const energyFragment=`uniform float lightTime;uniform float lightMotion;varying float vAlong;varying float vSeed;varying vec3 vTint;
void main(){
 // Paired opposing waves are decorative, not a claim of causal direction.
 float travel=fract(lightTime*(.085+vSeed*.035)+vSeed);
 float d=min(abs(vAlong-travel),abs(vAlong-(1.-travel)));
 float packet=exp(-d*d/0.0012)*lightMotion;
 float fade=smoothstep(0.,.06,vAlong)*smoothstep(0.,.06,1.-vAlong);
 gl_FragColor=vec4(vTint*(.42+packet*1.8),(.10+packet*.42)*fade);
}`;
