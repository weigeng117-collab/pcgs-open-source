import {afterEach,describe,expect,it,vi} from 'vitest';
import {createLightClock,startAmbientTicker} from './light-clock';

afterEach(()=>vi.useRealTimers());

describe('renderer light phase',()=>{
 it('retains shared uniform identities across advancement and motion changes',()=>{
  const clock=createLightClock(),uniforms=clock.uniforms;
  const time=uniforms.lightTime,motion=uniforms.lightMotion,ambient=uniforms.ambientMotion;
  expect([time.value,motion.value,ambient.value]).toEqual([0,0,0]);
  clock.setMotion(true);clock.advance(.04);clock.setMotion(false);clock.setMotion(true);
  expect(clock.uniforms).toBe(uniforms);
  expect(clock.uniforms.lightTime).toBe(time);
  expect(clock.uniforms.lightMotion).toBe(motion);
  expect(clock.uniforms.ambientMotion).toBe(ambient);
  expect(time.value).toBeCloseTo(.04);
 });

 it('advances monotonically and clamps long frames without accepting invalid elapsed time',()=>{
  const clock=createLightClock();
  clock.advance(.016);expect(clock.uniforms.lightTime.value).toBeCloseTo(.016);
  clock.advance(4);expect(clock.uniforms.lightTime.value).toBeCloseTo(.116);
  for(const invalid of [NaN,Infinity,-Infinity,-1,0]){
   clock.advance(invalid);expect(clock.uniforms.lightTime.value).toBeCloseTo(.116);
  }
  clock.advance(.04);expect(clock.uniforms.lightTime.value).toBeCloseTo(.156);
 });

 it('preserves the displayed phase and radiance when pausing and reactivating',()=>{
  const clock=createLightClock();
  clock.setMotion(false);
  expect([clock.uniforms.lightMotion.value,clock.uniforms.ambientMotion.value]).toEqual([0,0]);
  clock.setMotion(true);clock.advance(.07);
  const frozen={phase:clock.uniforms.lightTime.value,motion:clock.uniforms.lightMotion.value,ambient:clock.uniforms.ambientMotion.value};
  clock.setMotion(false);
  expect({phase:clock.uniforms.lightTime.value,motion:clock.uniforms.lightMotion.value,ambient:clock.uniforms.ambientMotion.value}).toEqual(frozen);
  // The hook suspends advance while paused. Resuming never resets shader phase.
  clock.setMotion(true);expect(clock.uniforms.lightTime.value).toBe(frozen.phase);
  clock.advance(.03);expect(clock.uniforms.lightTime.value).toBeCloseTo(.1);
 });
});

describe('bounded ambient scheduling',()=>{
 it('requests approximately 24 idle paints per second and stops all callbacks on disposal',()=>{
  vi.useFakeTimers();const invalidate=vi.fn(),dispose=startAmbientTicker(invalidate);
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(1000);
  // Integer timer precision may shift one tick at a second boundary.
  expect(invalidate.mock.calls.length).toBeGreaterThanOrEqual(23);
  expect(invalidate.mock.calls.length).toBeLessThanOrEqual(25);
  const count=invalidate.mock.calls.length;
  dispose();dispose();expect(vi.getTimerCount()).toBe(0);
  vi.advanceTimersByTime(10_000);expect(invalidate).toHaveBeenCalledTimes(count);
 });

 it('restarts with one live timer and never revives a disposed scheduler',()=>{
  vi.useFakeTimers();const oldPaint=vi.fn(),newPaint=vi.fn();
  const stopOld=startAmbientTicker(oldPaint);vi.advanceTimersByTime(1000);stopOld();
  const oldCount=oldPaint.mock.calls.length,stopNew=startAmbientTicker(newPaint);
  expect(vi.getTimerCount()).toBe(1);vi.advanceTimersByTime(1000);
  expect(oldPaint).toHaveBeenCalledTimes(oldCount);
  expect(newPaint.mock.calls.length).toBeGreaterThanOrEqual(23);
  expect(newPaint.mock.calls.length).toBeLessThanOrEqual(25);
  stopNew();expect(vi.getTimerCount()).toBe(0);
 });
});
