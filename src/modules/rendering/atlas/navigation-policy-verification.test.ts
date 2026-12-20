import {describe,it,expect} from 'vitest';
import type {CameraState} from '@/contracts';
import {estimateNavigationDistance,computeLook,computePan,computeZoomStep} from './navigation-policy';
const camera:CameraState={position:{x:0,y:0,z:-100},target:{x:0,y:0,z:-200},up:{x:0,y:1,z:0}};
describe('navigation policy acceptance invariants',()=>{
 it('uses actual negative-Z focus depth while the eye-to-target span stays constant',()=>{
  const point={x:0,y:0,z:-104};const near=estimateNavigationDistance({camera,focusPoint:point});
  const far=estimateNavigationDistance({camera:{...camera,position:{x:0,y:0,z:-64},target:{x:0,y:0,z:-164}},focusPoint:point});
  expect(near).toBeGreaterThan(0);expect(far).toBeGreaterThan(near*5);
  expect(Math.abs(computeZoomStep(-100,0,900,far))).toBeGreaterThan(Math.abs(computeZoomStep(-100,0,900,near))*5);
 });
 it('navigation scale is translation invariant in XYZ',()=>{
  const shift=(p:{x:number;y:number;z:number})=>({x:p.x+100,y:p.y-70,z:p.z+250});
  const point={x:2,y:1,z:-125};
  expect(estimateNavigationDistance({camera,visiblePoints:[point]})).toBeCloseTo(estimateNavigationDistance({camera:{...camera,position:shift(camera.position),target:shift(camera.target)},visiblePoints:[shift(point)]}));
 });
 it('empty scene scale does not inherit an arbitrary first-person aim distance',()=>{
  const short={...camera,target:{x:0,y:0,z:-101}},long={...camera,target:{x:0,y:0,z:-1100}};
  const a=estimateNavigationDistance({camera:short,visiblePoints:[],spawnRadius:2.2}),b=estimateNavigationDistance({camera:long,visiblePoints:[],spawnRadius:2.2});
  expect(Number.isFinite(a)&&a>0).toBe(true);expect(b).toBeCloseTo(a);
 });
 it('normalizes wheel pixel, line and page units and preserves fine movement',()=>{
  expect(computeZoomStep(16,0,800,20)).toBeCloseTo(computeZoomStep(1,1,800,20));
  expect(computeZoomStep(80,0,800,20)).toBeCloseTo(computeZoomStep(.1,2,800,20));
  expect(Math.abs(computeZoomStep(.1,0,800,20))).toBeGreaterThan(0);expect(computeZoomStep(0,0,800,20)).toBeCloseTo(0);
 });
 it('turning distance is independent of how many pointer events deliver the drag',()=>{
  const once=computeLook(camera,150,30,1440,900);let many=camera;
  for(let i=0;i<30;i++)many=computeLook(many,5,1,1440,900);
  expect(once.position).toEqual(camera.position);for(const axis of ['x','y','z'] as const)expect(many.target[axis]).toBeCloseTo(once.target[axis],7);
 });
 it('pan uses observation depth and preserves XYZ view direction',()=>{
  const a=computePan(camera,50,30,900,4),b=computePan(camera,50,30,900,40);
  expect(Math.abs(b.position.x-camera.position.x)).toBeGreaterThan(Math.abs(a.position.x-camera.position.x)*5);
  for(const axis of ['x','y','z'] as const)expect(b.target[axis]-b.position[axis]).toBeCloseTo(camera.target[axis]-camera.position[axis]);
 });
 it('degenerate and behind-camera working sets produce a positive finite fallback',()=>{
  for(const c of [camera,{...camera,target:camera.position}]){const depth=estimateNavigationDistance({camera:c,visiblePoints:[{x:0,y:0,z:-90}],spawnRadius:2.2});expect(Number.isFinite(depth)&&depth>0).toBe(true);}
 });
 it('crossing a focus does not suddenly switch to the empty-scene scale',()=>{
  const point={x:0,y:0,z:-104};
  const sample=(z:number)=>estimateNavigationDistance({camera:{...camera,position:{x:0,y:0,z},target:{x:0,y:0,z:z-100}},focusPoint:point,spawnRadius:200});
  expect(sample(-103.9)).toBeCloseTo(sample(-104.1));expect(sample(-106.1)).toBeCloseTo(2.1);
 });
 it('ordinary wheel event segmentation gives the same total approach',()=>{
  const once=40-computeZoomStep(-100,0,900,40);let many=40;
  for(let i=0;i<20;i++)many-=computeZoomStep(-5,0,900,many);
  expect(many).toBeCloseTo(once,10);
 });
 it('extreme or invalid wheel input cannot teleport the camera',()=>{
  expect(Math.abs(computeZoomStep(-1e9,0,900,40))).toBeLessThan(40);
  expect(Math.abs(computeZoomStep(1e9,0,900,40))).toBeLessThan(40);
  expect(computeZoomStep(NaN,0,900,40)).toBe(0);
 });
});
