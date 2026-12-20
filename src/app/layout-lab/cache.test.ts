import {describe,it,expect} from "vitest";
import {LayoutCache,canonical,type CacheStorage} from "./cache";
import {fixture} from "./fixture";
import {createSnapshot} from "@/modules/layout/basic/foundation";
class Memory implements CacheStorage {map=new Map<string,string>();getItem(k:string){return this.map.get(k)??null;}setItem(k:string,v:string){this.map.set(k,v);}removeItem(k:string){this.map.delete(k);}}
const setup=()=>{const data=fixture(0,false),memory=new Memory(),cache=new LayoutCache(data,()=>memory);return {data,memory,cache};};
describe("private mock layout cache",()=>{
  it("does not collapse unsupported identity values into null or empty objects",()=>{for(const v of [undefined,Infinity,NaN,new Date(),()=>0])expect(()=>canonical({v})).toThrow();});
  it("loads before any write, roundtrips full coordinates, returns copies",()=>{
    const {data,memory,cache}=setup();expect(cache.load().state).toBe("empty");expect(memory.map.size).toBe(0);
    const snapshot=createSnapshot(data.full,data.baseline,data.policy,"2026-09-09T00:00:00Z");expect(cache.save(snapshot,true)).toBe("saved");const a=cache.load();expect(a.state).toBe("restored");expect(a.snapshot).toEqual(snapshot);
    a.snapshot.positions[data.addedId]!.x++;expect(cache.load().snapshot).toEqual(snapshot);snapshot.positions[data.addedId]!.x++;expect(cache.load().snapshot).not.toEqual(snapshot);
  });
  it("canonical content is order independent for object keys, nodes and real edges",()=>{
    const {data,memory,cache}=setup();cache.save(data.baseline,false);const reordered=structuredClone(data);reordered.initial.nodes.reverse();reordered.initial.edges.reverse();reordered.full.nodes.reverse();reordered.full.edges.reverse();reordered.activeIds.reverse();
    expect(new LayoutCache(reordered,()=>memory).load().state).toBe("restored");expect(canonical({b:1,a:2})).toBe(canonical({a:2,b:1}));
  });
  for(const field of ["format","source","seed","policy","workingSet","graphVersion","communityVersion","layoutVersion","missing","nonfinite","added","json"])it(`rejects ${field} without deleting or overwriting it`,()=>{
    const {data,memory,cache}=setup();cache.save(data.baseline,false);const e=JSON.parse(memory.getItem(cache.key)!);
    if(field==="format")e.format=99;
    else if(field==="source")e.scope.sourceId="another-source";
    else if(field==="seed")e.scope.seed="other";
    else if(field==="policy"||field==="workingSet")e.scope[field]+="wrong";
    else if(field==="missing")delete e.snapshot.positions[data.initial.nodes[0]!.id];
    else if(field==="nonfinite")e.snapshot.positions[data.initial.nodes[0]!.id].x=null;
    else if(field==="added")e.added=true;
    else if(field!=="json")e.snapshot[field]++;
    const text=field==="json"?"{bad":JSON.stringify(e);memory.setItem(cache.key,text);
    expect(cache.load()).toEqual({state:"invalid",added:false,snapshot:data.baseline});expect(memory.getItem(cache.key)).toBe(text);
  });
  it("same versions cannot hide changed node or directed edge content",()=>{
    const {data,memory,cache}=setup();cache.save(data.baseline,false);
    for(const kind of ["node","edge","policy"]){const changed=structuredClone(data);if(kind==="node")changed.initial.nodes[0]!.pinned=false;else if(kind==="edge"){const e=changed.initial.edges[0]!;[e.sourceId,e.targetId]=[e.targetId,e.sourceId];}else changed.policy.spawnRadius++;
      expect(new LayoutCache(changed,()=>memory).load().state).toBe("invalid");}
  });
  it("rejects nonfinite writes and keeps the last valid cache",()=>{const {data,memory,cache}=setup();cache.save(data.baseline,false);const text=memory.getItem(cache.key);const s=structuredClone(data.baseline);s.positions[data.initial.nodes[0]!.id]!.x=Infinity;expect(cache.save(s,false)).toBe("write-failed");expect(memory.getItem(cache.key)).toBe(text);});
  for(const fail of ["provider","getItem","setItem","removeItem"])it(`handles ${fail} exceptions`,()=>{
    const data=fixture(0,false),m=new Memory();const cache=new LayoutCache(data,()=>{if(fail==="provider")throw Error("blocked");return {getItem(k){if(fail==="getItem")throw Error("blocked");return m.getItem(k);},setItem(k,v){if(fail==="setItem")throw Error("quota");m.setItem(k,v);},removeItem(k){if(fail==="removeItem")throw Error("blocked");m.removeItem(k);}};});
    if(fail==="provider"||fail==="getItem")expect(cache.load().state).toBe("unavailable");if(fail==="provider"||fail==="setItem")expect(cache.save(data.baseline,false)).toBe("write-failed");if(fail==="provider"||fail==="removeItem")expect(cache.clear()).toBe("clear-failed");
  });
  it("isolates samples, viewport budgets and unrelated keys",()=>{
    const m=new Memory();m.setItem("unrelated","keep");const all=[fixture(0,false),fixture(1,false),fixture(0,true),fixture(1,true)].map(d=>({d,c:new LayoutCache(d,()=>m)}));
    for(const {d,c}of all)c.save(d.baseline,false);expect(new Set(all.map(v=>v.c.key)).size).toBe(4);all[0]!.c.clear();expect(m.getItem("unrelated")).toBe("keep");expect(m.map.size).toBe(4);
    const wrong=m.getItem(all[1]!.c.key)!;m.setItem(all[0]!.c.key,wrong);expect(all[0]!.c.load().state).toBe("invalid");
  });
});
