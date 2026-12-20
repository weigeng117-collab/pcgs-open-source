import {describe,it,expect} from 'vitest';
import {orderOperations} from './order';
import type {Operation} from './protocol';
const version=(n:number)=>({kind:'revision',opId:`op-${n}`,deviceId:'d',entryId:'entry',parents:n?[`ep-${n-1}`]:[],episode:{id:`ep-${n}`}} as Operation);
describe('outbox dependency ordering',()=>{
 it('orders 10k reverse versions without recursive stack or first-batch dependency stalls',()=>{const input=Array.from({length:10000},(_,n)=>version(n)).reverse(),sorted=orderOperations(input);expect(sorted).toHaveLength(10000);expect(sorted.slice(0,50).map(o=>o.opId)).toEqual(Array.from({length:50},(_,n)=>`op-${n}`));expect(sorted[9999]?.opId).toBe('op-9999');});
 it('orders stored version references before loading bodies and retains their actual identity',()=>{const full=[version(1),version(0)],compact=full.map(o=>{if(o.kind!=='revision')throw Error('test revision required');return {...o,episode:o.episode.id};});expect(orderOperations(compact).map(o=>o.episode)).toEqual(['ep-0','ep-1']);expect(compact.map(o=>o.episode)).toEqual(['ep-1','ep-0']);});
 it('orders permission parents, prioritizes deletion and rejects cycles and cross-entry parents',()=>{const a={kind:'permission',opId:'a',deviceId:'d',entryId:'entry',parents:[],value:false} as Operation,b={...a,opId:'b',parents:['a']},del={kind:'delete',opId:'delete',deviceId:'d',entryId:'deleted'} as Operation;expect(orderOperations([b,a,del]).map(o=>o.opId)).toEqual(['delete','a','b']);expect(()=>orderOperations([{...a,parents:['b']},b])).toThrow('循环');expect(()=>orderOperations([{...a,entryId:'other'},b])).toThrow('归属');});
});
