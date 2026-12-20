import {describe,it,expect} from 'vitest';
import {buildNebula,relationRadiance,selectNebulaEdges} from './nebula';
describe('relationship nebula preserves data semantics',()=>{
 it('uses monotone strength, with finite neutral fallback',()=>{expect(relationRadiance(.9)).toBeGreaterThan(relationRadiance(.1));expect(relationRadiance(undefined)).toBe(relationRadiance(.5));expect(relationRadiance(NaN)).toBe(relationRadiance(.5));});
 it('builds continuous triangle ribbons at actual endpoint anchors',()=>{
 const n=buildNebula([{id:'e',a:{x:0,y:0,z:0},b:{x:3,y:4,z:5},color:'#aaffee',weight:.7,focused:true}],.075,{lightTime:{value:0},lightMotion:{value:1}},false);
 const p=n.geometry.getAttribute('position');expect(p.count).toBe(514);expect([p.getX(0),p.getY(0),p.getZ(0)]).toEqual([0,0,0]);expect([p.getX(512),p.getY(512),p.getZ(512)]).toEqual([3,4,5]);expect(n.geometry.index!.count).toBe(256*6);expect(n.geometry.getAttribute('strength').getX(0)).toBeCloseTo(relationRadiance(.7));expect(n.dustGeometry.getAttribute('phase').count).toBe(72);n.dispose();
 });
 it('uses existing strongest branches and preserves explicit focus cycles',()=>{const edges=[{id:'a',sourceId:'1',targetId:'2',weight:.9},{id:'b',sourceId:'2',targetId:'3',weight:.8},{id:'c',sourceId:'1',targetId:'3',weight:.2}];expect(selectNebulaEdges(edges,new Set(),20).map(e=>e.id)).toEqual(['a','b']);expect(selectNebulaEdges(edges,new Set(['a','b','c']),20)).toHaveLength(3);expect(edges).toHaveLength(3);});
 it('supports empty data and lower power without invented edges',()=>{const n=buildNebula([],.1,{lightTime:{value:0},lightMotion:{value:0}},true);expect(n.count).toBe(0);expect(n.geometry.getAttribute('position').count).toBe(0);n.dispose();});
});

it('changes attention in existing buffers without changing geometry, materials or anchors',()=>{
 const links=[{id:'a',a:{x:1,y:2,z:-9},b:{x:4,y:6,z:7},color:'#aaffee',weight:.2,focused:false},{id:'b',a:{x:4,y:6,z:7},b:{x:-8,y:4,z:-10},color:'#aaffee',weight:.9,focused:false}];
 const before=structuredClone(links),n=buildNebula(links,.075,{lightTime:{value:0},lightMotion:{value:1}},false);
 const geometry=n.geometry,material=n.material,position=geometry.getAttribute('position'),strength=geometry.getAttribute('strength'),original=Array.from(position.array);
 n.setFocus(new Set(['a']));expect(n.geometry).toBe(geometry);expect(n.material).toBe(material);expect(geometry.getAttribute('strength')).toBe(strength);expect(strength.getX(0)).toBeCloseTo(relationRadiance(.2));expect(strength.getX(514)).toBeCloseTo(relationRadiance(.9)*.38);
 n.setFocus(new Set(['b']));expect(strength.getX(0)).toBeCloseTo(relationRadiance(.2)*.38);expect(strength.getX(514)).toBeCloseTo(relationRadiance(.9));expect(Array.from(position.array)).toEqual(original);expect(links).toEqual(before);n.dispose();
});
