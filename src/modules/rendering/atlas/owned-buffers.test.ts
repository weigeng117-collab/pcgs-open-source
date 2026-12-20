import {describe,expect,it} from 'vitest';
import {buildNebula,type Link} from './nebula';
import {buildOrbSparks} from './orb-sparks';

const clock=()=>({lightTime:{value:0},lightMotion:{value:1}});
const link:Link={id:'real-edge',a:{x:1,y:2,z:-3},b:{x:4,y:5,z:-6},color:'#aaccee',weight:.7,focused:false};

describe('renderer owned buffers',()=>{
 it('keeps relation resources and attributes while changing XYZ endpoints and visible set',()=>{
  const shared=clock(),batch=buildNebula(2,.08,shared,false);
  const geometry=batch.geometry,material=batch.material,dust=batch.dustGeometry,dustMaterial=batch.dustMaterial,positions=geometry.getAttribute('position');
  try{
   batch.updateLinks([link],.08);
   expect([positions.getX(0),positions.getY(0),positions.getZ(0)]).toEqual([1,2,-3]);
   const count=geometry.drawRange.count;
   batch.setFocus(new Set([link.id]));
   const emphasis=geometry.getAttribute('strength').getX(0);
   batch.updateLinks([{...link,a:{x:11,y:12,z:-13}}, {...link,id:'another-real-edge'}],.08);
   expect(batch.geometry).toBe(geometry);expect(batch.material).toBe(material);
   expect(batch.dustGeometry).toBe(dust);expect(batch.dustMaterial).toBe(dustMaterial);
   expect(geometry.getAttribute('position')).toBe(positions);
   expect([positions.getX(0),positions.getY(0),positions.getZ(0)]).toEqual([11,12,-13]);
   expect(geometry.drawRange.count).toBe(count*2);expect(batch.count).toBe(2);
   expect(geometry.getAttribute('strength').getX(0)).toBe(emphasis);
   expect(material.uniforms.lightTime).toBe(shared.lightTime);expect(dustMaterial.uniforms.lightTime).toBe(shared.lightTime);
   batch.updateLinks([],.08);expect(geometry.drawRange.count).toBe(0);expect(dust.drawRange.count).toBe(0);expect(batch.count).toBe(0);
  }finally{batch.dispose();}
 });

 it('rejects relation overflow without dropping required links or changing the previous drawing set',()=>{
  const batch=buildNebula([link],.08,clock(),false);
  try{
   const previous=batch.geometry.drawRange.count;
   expect(()=>batch.updateLinks([link,{...link,id:'required-bridge'}],.08)).toThrow(RangeError);
   expect(batch.count).toBe(1);expect(batch.geometry.drawRange.count).toBe(previous);
  }finally{batch.dispose();}
 });

 it('updates sparks for the same ID at new XYZ without recreating their buffers',()=>{
  const shared=clock(),batch=buildOrbSparks(1,shared),geometry=batch.geometry,material=batch.material,positions=geometry.getAttribute('position');
  const orb={id:'same-id',point:{x:1,y:2,z:3},radius:.08,color:'#aaccee'};
  try{
   batch.update([orb]);batch.update([{...orb,point:{x:-4,y:-5,z:-6}}]);
   expect(batch.geometry).toBe(geometry);expect(batch.material).toBe(material);expect(geometry.getAttribute('position')).toBe(positions);
   expect([positions.getX(0),positions.getY(0),positions.getZ(0)]).toEqual([-4,-5,-6]);
   expect(geometry.drawRange.count).toBe(3);expect(material.uniforms.lightTime).toBe(shared.lightTime);
   expect(()=>batch.update([orb,{...orb,id:'overflow'}])).toThrow(RangeError);
   batch.update([]);expect(geometry.drawRange.count).toBe(0);
  }finally{batch.dispose();}
 });
});
