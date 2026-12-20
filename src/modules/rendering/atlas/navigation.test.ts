import {describe,it,expect} from 'vitest';
import {orbitCamera,panCamera,dollyCamera,flyCamera,lookCamera,wheelDistance} from './navigation';
import {initialCamera} from './data';
import {Vector3} from 'three';
const v=(p:{x:number;y:number;z:number})=>new Vector3(p.x,p.y,p.z);
describe('Atlas camera invariants',()=>{
 it('orbits in true XYZ without rolling or moving the target',()=>{const result=orbitCamera(initialCamera,200,80);expect(result.target).toEqual(initialCamera.target);expect(v(result.position).distanceTo(v(result.target))).toBeCloseTo(70);expect(Math.abs(result.position.x)).toBeGreaterThan(10);expect(Math.abs(result.position.y)).toBeGreaterThan(10);expect(result.up).toEqual({x:0,y:1,z:0});});
 it('pans in camera plane even after an orbit',()=>{const c=orbitCamera(initialCamera,210,80),p=panCamera(c,50,20,800);const movement=v(p.position).sub(v(c.position));expect(movement.dot(v(c.target).sub(v(c.position)).normalize())).toBeCloseTo(0);expect(v(p.target).sub(v(c.target)).distanceTo(movement)).toBeCloseTo(0);});
 it('dolly never crosses the target or flips orientation',()=>{let c=orbitCamera(initialCamera,80,60);const direction=v(c.position).sub(v(c.target)).normalize();for(let i=0;i<200;i++)c=dollyCamera(c,.5);expect(v(c.position).distanceTo(v(c.target))).toBeCloseTo(5.01);expect(v(c.position).sub(v(c.target)).normalize().dot(direction)).toBeCloseTo(1);expect(initialCamera.position).toEqual({x:0,y:0,z:70});});
});

describe('first-person free flight',()=>{
 it('crosses the old focus point without flipping the view',()=>{const c=flyCamera(initialCamera,100,0,0);expect(c.position.z).toBe(-30);expect(c.target.z).toBe(-100);expect(v(c.target).sub(v(c.position))).toEqual(v(initialCamera.target).sub(v(initialCamera.position)));});
 it('turns the head with a fixed eye and locked roll',()=>{const c=lookCamera(initialCamera,300,100);expect(c.position).toEqual(initialCamera.position);expect(c.target.x).not.toBe(initialCamera.target.x);expect(c.target.y).not.toBe(initialCamera.target.y);expect(c.up).toEqual({x:0,y:1,z:0});});
 it('moves forward in the new viewing direction and strafes perpendicular',()=>{const c=lookCamera(initialCamera,250,70),f=flyCamera(c,5,0,0),r=flyCamera(c,0,5,0);const d=v(c.target).sub(v(c.position)).normalize();expect(v(f.position).sub(v(c.position)).dot(d)).toBeCloseTo(5);expect(v(r.position).sub(v(c.position)).dot(d)).toBeCloseTo(0);expect(flyCamera(c,0,0,3).position.y).toBeCloseTo(c.position.y+3);});
});

it('normalizes wheel units, respects small deltas and bounds bursts',()=>{
 expect(wheelDistance(16,0,800,10)).toBe(wheelDistance(1,1,800,10));
 expect(wheelDistance(1,0,800,10)*100).toBeCloseTo(wheelDistance(100,0,800,10));
 expect(wheelDistance(100000,0,800,10)).toBe(wheelDistance(240,0,800,10));
 expect(wheelDistance(0,0,800,10)).toBeCloseTo(0);
 expect(wheelDistance(-1,2,800,10)).toBeGreaterThan(0);
});

it('counts actual resource identities and disposal events rather than live totals',async()=>{
 const {AtlasRuntime}=await import('./navigation');const {SphereGeometry,ShaderMaterial,InstancedMesh}=await import('three');
 const runtime=new AtlasRuntime(),geometry=new SphereGeometry(1,8,6),material=new ShaderMaterial(),mesh=new InstancedMesh(geometry,material,2);
 runtime.observe(geometry,material,mesh);runtime.observe(geometry,material,mesh);
 expect(runtime.allocations).toEqual({geometryCreated:1,materialCreated:1,instancedMeshCreated:1,nebulaBuilt:0,disposed:0});
 geometry.dispose();material.dispose();mesh.dispose();expect(runtime.allocations.disposed).toBe(3);
 const next=new SphereGeometry(1,8,6);runtime.observe(next);expect(runtime.allocations.geometryCreated).toBe(2);next.dispose();
});
