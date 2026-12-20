import {describe,it,expect} from 'vitest';
import {NEBULA_BOW,energyCurve,lightSeed} from './energy';
describe('decorative relationship paths preserve real anchors',()=>{
 it('bows in 3D while keeping endpoints exact and the bend modest',()=>{
  const a={x:2,y:-4,z:7},b={x:15,y:9,z:-3};const curve=energyCurve(a,b,'edge');
  expect(curve.getPoint(0).toArray()).toEqual([2,-4,7]);expect(curve.getPoint(1).toArray()).toEqual([15,9,-3]);
  const midpoint=curve.v0.clone().add(curve.v2).multiplyScalar(.5),bend=curve.getPoint(.5).distanceTo(midpoint),distance=curve.v0.distanceTo(curve.v2);
  expect(bend/distance).toBeGreaterThan(.05);expect(bend/distance).toBeLessThan(.11);
  expect(energyCurve(a,b,'edge').getPoints(32)).toEqual(curve.getPoints(32));
  expect(a).toEqual({x:2,y:-4,z:7});expect(b).toEqual({x:15,y:9,z:-3});
 });
 it('checks the production nebula bow at actual rendering scale',()=>{const curve=energyCurve({x:0,y:0,z:0},{x:10,y:3,z:-5},'production',NEBULA_BOW);const midpoint=curve.v0.clone().add(curve.v2).multiplyScalar(.5);const ratio=curve.getPoint(.5).distanceTo(midpoint)/curve.v0.distanceTo(curve.v2);expect(ratio).toBeGreaterThanOrEqual(.156);expect(ratio).toBeLessThanOrEqual(.26);});
 it('handles vertical links and coincident endpoints without NaN',()=>{
  for(const b of [{x:0,y:8,z:0},{x:0,y:0,z:0}])expect(energyCurve({x:0,y:0,z:0},b,'vertical').getPoints(32).every(p=>p.toArray().every(Number.isFinite))).toBe(true);
 });
 it('dephases bodies by stable identity, not array order',()=>{
  const ids=['node-a','node-b','中文节点','node-c'];const forward=Object.fromEntries(ids.map(id=>[id,lightSeed(id)])),reverse=Object.fromEntries([...ids].reverse().map(id=>[id,lightSeed(id)]));
  expect(forward).toEqual(reverse);expect(new Set(Object.values(forward)).size).toBe(4);expect(Object.values(forward).every(v=>v>=0&&v<1)).toBe(true);
 });
});
