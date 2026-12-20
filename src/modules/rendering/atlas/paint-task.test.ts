import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {afterPaintOrTimeout} from './paint-task';
let frames:Map<number,FrameRequestCallback>,next:number;
beforeEach(()=>{vi.useFakeTimers();frames=new Map();next=0;vi.stubGlobal('requestAnimationFrame',(cb:FrameRequestCallback)=>{frames.set(++next,cb);return next;});vi.stubGlobal('cancelAnimationFrame',(id:number)=>frames.delete(id));});
afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
function paint(){const pending=[...frames.values()];frames.clear();pending.forEach(cb=>cb(performance.now()));}
it('waits two paints and never commits twice after the deadline',()=>{const task=vi.fn();afterPaintOrTimeout(task);paint();expect(task).not.toHaveBeenCalled();paint();expect(task).toHaveBeenCalledTimes(1);vi.advanceTimersByTime(100);expect(task).toHaveBeenCalledTimes(1);expect(frames.size).toBe(0);});
it('commits without paint and discards late callbacks',()=>{const task=vi.fn();afterPaintOrTimeout(task);const late=[...frames.values()];vi.advanceTimersByTime(80);expect(task).toHaveBeenCalledTimes(1);late.forEach(cb=>cb(100));paint();expect(task).toHaveBeenCalledTimes(1);});
it('cancellation removes both the timer and frame request',()=>{const task=vi.fn(),cancel=afterPaintOrTimeout(task);paint();cancel();paint();vi.advanceTimersByTime(100);expect(task).not.toHaveBeenCalled();expect(frames.size).toBe(0);expect(vi.getTimerCount()).toBe(0);});
