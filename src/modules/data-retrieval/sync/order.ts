import type {Operation} from './protocol';
// Dependencies present in the outbox precede children, including across HTTP batches.
export type CompactOperation=Exclude<Operation,{kind:'revision'}>|(Omit<Extract<Operation,{kind:'revision'}>,'episode'>&{episode:string});
export function orderOperations<T extends Operation|CompactOperation>(ops:T[]):T[]{
 const byId=new Map(ops.map(o=>[o.opId,o])),versions=new Map(ops.filter(o=>o.kind==='revision').map(o=>[o.kind==='revision'?(typeof o.episode==='string'?o.episode:o.episode.id):'',o.opId]));
 if(byId.size!==ops.length)throw Error('待同步操作身份重复');
 const sorted=[...ops.filter(o=>o.kind==='delete'),...ops.filter(o=>o.kind==='revision'),...ops.filter(o=>o.kind==='status'||o.kind==='permission')],counts=new Map<string,number>(),children=new Map<string,T[]>();
 for(const o of sorted){let count=0;if(o.kind!=='delete')for(const p of o.parents){const id:string|undefined=o.kind==='revision'?versions.get(p):p;const dependency:T|undefined=id?byId.get(id):undefined;if(dependency){if(dependency.entryId!==o.entryId||dependency.kind!==o.kind)throw Error('待同步父版本归属无效');count++;children.set(dependency.opId,[...(children.get(dependency.opId)??[]),o]);}}counts.set(o.opId,count);}
 const queue=sorted.filter(o=>counts.get(o.opId)===0),result:T[]=[];for(let i=0;i<queue.length;i++){const o=queue[i]!;result.push(o);for(const child of children.get(o.opId)??[]){const count=counts.get(child.opId)!-1;counts.set(child.opId,count);if(count===0)queue.push(child);}}
 if(result.length!==ops.length)throw Error('待同步依赖循环，未发送');return result;
}
