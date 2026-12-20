import {describe,expect,it} from 'vitest';
import {PerspectiveCamera,Vector3} from 'three';
import type {LayoutPoint,M3ProjectedLayout,M3ProjectionSuccess} from '@/contracts';
import {energyCurve,NEBULA_BOW} from './energy';
import {focusCamera,initialIntent,initialCamera} from './data';

// Only rendering inputs are stubbed: this test exercises the actual camera
// adapter and Three's perspective projection, not the audit's copied formula.
function inputs(points:LayoutPoint[]) {
  const ids=points.map((_,i)=>`point-${i}`);
  const projection={intent:{...initialIntent(),focusNodeId:ids[0],selectedNodeId:ids.at(-1),contextLandmarkIds:ids},graph:{nodes:ids.map(id=>({id,title:id})),supernodes:[],edges:[],bridges:[]}} as unknown as M3ProjectionSuccess;
  const layout={canonical:{positions:Object.fromEntries(ids.map((id,i)=>[id,points[i]]))},supernodePositions:{}} as M3ProjectedLayout;
  return {projection,layout};
}
function project(points:LayoutPoint[],width:number,height:number,withCurve=false){
  const {projection,layout}=inputs(points);if(withCurve)projection.graph.edges=[{id:'long-depth-link',sourceId:'point-0',targetId:'point-1'}] as M3ProjectionSuccess['graph']['edges'];const state=focusCamera(projection,layout,width,height);if(withCurve)points=[...points,...energyCurve(points[0]!,points[1]!,'long-depth-link',NEBULA_BOW).getPoints(100)];
  const camera=new PerspectiveCamera(46,width/height,.01,10000);
  camera.position.copy(state.position);camera.up.copy(state.up);camera.lookAt(new Vector3().copy(state.target));camera.updateMatrixWorld();
  return {state,screen:points.map(p=>new Vector3().copy(p).project(camera)),local:points.map(p=>new Vector3().copy(p).applyMatrix4(camera.matrixWorldInverse))};
}
describe('Focus Set camera in continuous XYZ',()=>{
  for(const [width,height] of [[1440,900],[390,844],[390,300]])for(const z of [-120,-20,-12,0,20,120]){
    it(`fits negative and positive depth ${z} at ${width}x${height}`,()=>{
      const result=project([{x:3,y:-2,z},{x:-7,y:4,z:z+9},{x:14,y:16,z:z-23}],width!,height!);
      for(const p of result.local)expect(p.z).toBeLessThan(0);
      for(const p of result.screen){expect(Math.abs(p.x)).toBeLessThan(.73);expect(p.y).toBeLessThan(1-2*Math.min(width!<760?84:120,height!*.24)/height!);expect(p.y).toBeGreaterThan(-1+2*Math.min(width!<760?90:80,height!*.24)/height!);}
    });
  }
  it.each([[1440,900],[390,844],[390,300]])('keeps the production long depth curve inside %sx%s', (width,height)=>{const result=project([{x:0,y:0,z:-160},{x:0,y:0,z:60}],width!,height!,true);for(const p of result.screen){expect(Math.abs(p.x)).toBeLessThan(.73);expect(p.y).toBeLessThan(1-2*Math.min(width!<760?84:120,height!*.24)/height!);expect(p.y).toBeGreaterThan(-1+2*Math.min(width!<760?90:80,height!*.24)/height!);}});
  it.each([-12,-20])('does not degenerate or look away from a single point at Z=%s',z=>{
    const result=project([{x:0,y:0,z}],1440,900);
    expect(result.local[0]!.z).toBeLessThan(-1);expect(result.state.target.z).toBe(z);
  });
  it('translates camera and target with the set, preserving screen composition',()=>{
    const points=[{x:-3,y:12,z:-80},{x:30,y:-6,z:10}],delta={x:100,y:-173,z:-200};
    const before=project(points,390,844),after=project(points.map(p=>({x:p.x+delta.x,y:p.y+delta.y,z:p.z+delta.z})),390,844);
    for(const part of ['position','target'] as const)for(const axis of ['x','y','z'] as const)expect(after.state[part][axis]-before.state[part][axis]).toBeCloseTo(delta[axis],10);
    before.screen.forEach((p,i)=>expect(p.distanceTo(after.screen[i]!)).toBeLessThan(1e-10));
  });
});


describe('batch1 Focus Set acceptance boundaries',()=>{
 it('fits context even when selected exists without an explicit focus',()=>{
  const {projection,layout}=inputs([{x:0,y:0,z:-90},{x:800,y:-200,z:-160}]);
  projection.intent.focusNodeId=null;projection.intent.selectedNodeId='point-0';projection.intent.contextLandmarkIds=['point-1'];
  const state=focusCamera(projection,layout,390,300),camera=new PerspectiveCamera(46,390/300,.1,10000);camera.position.copy(state.position);camera.lookAt(new Vector3().copy(state.target));camera.updateMatrixWorld();
  for(const point of Object.values(layout.canonical.positions)){const screen=new Vector3().copy(point).project(camera);expect(Math.abs(screen.x)).toBeLessThan(.73);expect(Math.abs(screen.y)).toBeLessThan(.6);}
 });
 it('includes required bridge endpoints outside selected and context with the full bowed curve',()=>{
  const points=[{x:0,y:0,z:-50},{x:100,y:-80,z:-180},{x:-120,y:100,z:80}];const {projection,layout}=inputs(points);
  projection.intent.selectedNodeId='point-0';projection.intent.contextLandmarkIds=['point-0'];
  projection.graph.edges=[{id:'required',sourceId:'point-1',targetId:'point-2'}] as M3ProjectionSuccess['graph']['edges'];
  projection.graph.bridges=[{edgeId:'required'}] as M3ProjectionSuccess['graph']['bridges'];
  const original=structuredClone({projection,layout}),state=focusCamera(projection,layout,390,280),camera=new PerspectiveCamera(46,390/280,.1,10000);camera.position.copy(state.position);camera.lookAt(new Vector3().copy(state.target));camera.updateMatrixWorld();
  for(const point of [...points,...energyCurve(points[1]!,points[2]!,'required',NEBULA_BOW).getPoints(2048)]){const v=new Vector3().copy(point);expect(v.clone().applyMatrix4(camera.matrixWorldInverse).z).toBeLessThan(0);const screen=v.project(camera);expect(Math.abs(screen.x)).toBeLessThan(.73);expect(Math.abs(screen.y)).toBeLessThan(.6);}
  expect({projection,layout}).toEqual(original);
 });
 it('keeps exact requested translation and coincident points finite',()=>{
  const points=[{x:11,y:-20,z:-140},{x:11,y:-20,z:-140}],delta={x:100,y:-70,z:250};
  const a=project(points,390,240),b=project(points.map(p=>({x:p.x+delta.x,y:p.y+delta.y,z:p.z+delta.z})),390,240);
  a.screen.forEach((p,i)=>expect(p.distanceTo(b.screen[i]!)).toBeLessThan(1e-10));
  expect(new Vector3().copy(a.state.position).distanceTo(new Vector3().copy(a.state.target))).toBeGreaterThan(1);
 });
 it.each([[0,0],[NaN,844],[390,Infinity],[-10,100]])('falls back safely for invalid viewport %s x %s',(w,h)=>{
  const {projection,layout}=inputs([{x:1,y:2,z:-120}]);expect(focusCamera(projection,layout,w,h)).toEqual(initialCamera);
 });
 it('handles an empty set without a parallel camera or NaN',()=>{
  const {projection,layout}=inputs([]);projection.intent.focusNodeId=null;projection.intent.selectedNodeId=null;projection.intent.contextLandmarkIds=[];
  expect(focusCamera(projection,layout,390,844)).toEqual(initialCamera);
 });
});
