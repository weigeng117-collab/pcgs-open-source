import {Spherical, Vector3, BufferGeometry, Material, InstancedMesh} from "three";
import type {CameraState} from "@/contracts";
import {RenderRuntime} from "../m3/graph";

// Private Atlas adapter: the shared M3 renderer/session contract stays unchanged.
export class AtlasRuntime extends RenderRuntime {
  allocations={geometryCreated:0,materialCreated:0,instancedMeshCreated:0,nebulaBuilt:0,disposed:0};
  private observed=new WeakSet<object>();
  observe(...resources:Array<BufferGeometry|Material|InstancedMesh>){
    for(const resource of resources){
      if(this.observed.has(resource))continue;
      this.observed.add(resource);
      if(resource instanceof BufferGeometry)this.allocations.geometryCreated++;
      else if(resource instanceof Material)this.allocations.materialCreated++;
      else this.allocations.instancedMeshCreated++;
      const disposed=()=>{this.allocations.disposed++;};
      if(resource instanceof BufferGeometry)resource.addEventListener('dispose',disposed);
      else if(resource instanceof Material)resource.addEventListener('dispose',disposed);
      else resource.addEventListener('dispose',disposed);
    }
  }
  listeners = new Set<()=>void>();
  stats = {frames:0,drawCalls:0,nodes:0,edges:0,geometries:0,textures:0,programs:0,dpr:1,pickMs:0,labelMs:0,labels:0};
  resourceBuilds={balls:0,sparks:0,halos:0,nebula:0};
  resourceDisposals={balls:0,sparks:0,halos:0,nebula:0};
  recordResource(kind:keyof AtlasRuntime['resourceBuilds'],dispose=false){(dispose?this.resourceDisposals:this.resourceBuilds)[kind]++;if(kind==='nebula'&&!dispose)this.allocations.nebulaBuilt++;}
  recordPick(ms:number){this.stats.pickMs=ms;}
  recordLabels(ms:number,count:number){this.stats.labelMs=ms;this.stats.labels=count;}
  recordStats(stats:AtlasRuntime["stats"]){this.stats=stats;}
  override move(camera:CameraState){super.move(camera);for(const notify of this.listeners)notify();}
}
const vector=(p:CameraState['position'])=>new Vector3(p.x,p.y,p.z);
export function orbitCamera(camera:CameraState,dx:number,dy:number):CameraState {
  const offset=vector(camera.position).sub(vector(camera.target));
  const spherical=new Spherical().setFromVector3(offset);
  spherical.theta-=dx*.005;spherical.phi=Math.max(.08,Math.min(Math.PI-.08,spherical.phi-dy*.005));
  const position=new Vector3().setFromSpherical(spherical).add(vector(camera.target));
  return {...structuredClone(camera),position:{x:position.x,y:position.y,z:position.z},up:{x:0,y:1,z:0}};
}
export function panCamera(camera:CameraState,dx:number,dy:number,height:number):CameraState {
  const direction=vector(camera.target).sub(vector(camera.position)),distance=direction.length();direction.normalize();
  const right=new Vector3().crossVectors(direction,vector(camera.up)).normalize(),up=new Vector3().crossVectors(right,direction).normalize();
  const scale=2*distance*Math.tan(46*Math.PI/360)/Math.max(1,height);
  const translation=right.multiplyScalar(-dx*scale).add(up.multiplyScalar(dy*scale));
  const result=structuredClone(camera);for(const part of ['position','target'] as const){result[part].x+=translation.x;result[part].y+=translation.y;result[part].z+=translation.z;}return result;
}
export function dollyCamera(camera:CameraState,factor:number):CameraState {
  const offset=vector(camera.position).sub(vector(camera.target));offset.setLength(Math.max(5.01,Math.min(2000,offset.length()*factor)));
  const position=offset.add(vector(camera.target));return {...structuredClone(camera),position:{x:position.x,y:position.y,z:position.z}};
}


// First-person translation moves the eye AND its aim. There is no orbit pivot
// to collide with, so forward movement can cross any previous focus point.
export function flyCamera(camera:CameraState,forward:number,right:number,lift:number):CameraState {
  const direction=vector(camera.target).sub(vector(camera.position)).normalize();
  const side=new Vector3().crossVectors(direction,new Vector3(0,1,0)).normalize();
  const offset=direction.multiplyScalar(forward).add(side.multiplyScalar(right)).add(new Vector3(0,lift,0));
  const result=structuredClone(camera);
  for(const part of ['position','target'] as const){result[part].x+=offset.x;result[part].y+=offset.y;result[part].z+=offset.z;}
  return result;
}
export function lookCamera(camera:CameraState,dx:number,dy:number):CameraState {
  const direction=vector(camera.target).sub(vector(camera.position));
  const distance=Math.max(.1,direction.length());
  const spherical=new Spherical().setFromVector3(direction);
  spherical.theta-=dx*.004;
  spherical.phi=Math.max(.06,Math.min(Math.PI-.06,spherical.phi+dy*.004));
  const target=new Vector3().setFromSpherical(spherical).setLength(distance).add(vector(camera.position));
  return {...structuredClone(camera),target:{x:target.x,y:target.y,z:target.z},up:{x:0,y:1,z:0}};
}
export function flightEntry(points:Record<string,{x:number;y:number;z:number}>):CameraState {
  const all=Object.values(points);
  if(!all.length)return {position:{x:0,y:1,z:10},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}};
  const center=new Vector3();for(const p of all)center.add(vector(p));center.divideScalar(all.length);
  const radius=Math.max(4,...all.map(p=>vector(p).distanceTo(center)));
  // Start at the near side of the actual field, not a distant flat overview.
  const position=center.clone().add(new Vector3(radius*.12,radius*.08,radius*.78));
  const target=center.clone().add(new Vector3(-radius*.06,-radius*.02,-radius*.12));
  return {position:{x:position.x,y:position.y,z:position.z},target:{x:target.x,y:target.y,z:target.z},up:{x:0,y:1,z:0}};
}

/** Normalize pixels/lines/pages while bounding trackpad bursts. */
export function wheelDistance(delta:number,mode:number,height:number,radius:number){
  const pixels=delta*(mode===1?16:mode===2?height:1);
  return -Math.max(-240,Math.min(240,pixels))*radius*.0065;
}
