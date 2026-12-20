import {expect,it} from "vitest";
import {createPolicyRegistry} from "./index";
import {registration,fixture,setup,projected,commit} from "./fixtures.test-support";
import {copy,freeze} from "./json";

it.each([[],["not-a-member"],["A"]].map(keys=>({keys})))("explicit own __proto__ anchor $keys rejects before SHA registration",async({keys})=>{
  const input=registration();input.config.coordinate.nodeAnchors=Object.fromEntries([["__proto__",keys]]);const before=copy(input);
  await expect(createPolicyRegistry([freeze(input)])).rejects.toThrow("解析丢失");
  expect(input).toEqual(before);expect(Object.hasOwn(input.config.coordinate.nodeAnchors!,"__proto__")).toBe(true);expect(Object.hasOwn(Object.prototype,"A")).toBe(false);
});
it.each(["constructor","toString"])("own %s declaration preserved, valid membership works and invalid membership fails",async id=>{
  const g=fixture();g.nodes[0]!.id=id;g.memberships.forEach(m=>{if(m.nodeId==="a")m.nodeId=id;});g.edges.forEach(e=>{if(e.sourceId==="a")e.sourceId=id;if(e.targetId==="a")e.targetId=id;});
  const input=registration();input.config.coordinate.nodeAnchors=Object.fromEntries([[id,["A"]]]);const reg=await createPolicyRegistry([input]);
  expect(Object.hasOwn(reg.resolve("m3-v1").config.coordinate.nodeAnchors,id)).toBe(true);expect(reg.resolve("m3-v1").config.coordinate.nodeAnchors[id]).toEqual(["A"]);
  const s=await setup(g,undefined,reg),h=await commit(s,{focusNodeId:id});expect(Object.hasOwn(h.layout.canonical.positions,id)).toBe(true);
  for(const keys of [[],["not-a-member"]]){const bad=registration();bad.config.coordinate.nodeAnchors=Object.fromEntries([[id,keys]]);const registry=await createPolicyRegistry([bad]);expect(Object.hasOwn(registry.resolve("m3-v1").config.coordinate.nodeAnchors,id)).toBe(true);const t=await setup(g,undefined,registry),p=await projected(t);expect(await t.adapter.layout(p.request,p.projection)).toMatchObject({status:"failed",code:"invalid-projection"});}
});
it.each([[],["A"]].map(keys=>({keys})))("unknown node declaration $keys is retained and rejected by complete-source policy check",async({keys})=>{
  const input=registration();input.config.coordinate.nodeAnchors={unknown:keys};const reg=await createPolicyRegistry([input]);expect(Object.hasOwn(reg.resolve("m3-v1").config.coordinate.nodeAnchors,"unknown")).toBe(true);
  const s=await setup(undefined,undefined,reg),p=await projected(s);expect(await s.adapter.layout(p.request,p.projection)).toMatchObject({status:"failed",code:"invalid-projection"});
});
it("missing default equals explicit empty; valid reordered sets remain stable and input unchanged",async()=>{
  const a=registration(),b=registration();b.config.coordinate.nodeAnchors={};const ra=await createPolicyRegistry([a]),rb=await createPolicyRegistry([b]);expect(ra.resolve("m3-v1")).toEqual(rb.resolve("m3-v1"));
  a.config.coordinate.nodeAnchors={s:["B","A"],a:["A"]};b.config.coordinate.nodeAnchors={a:["A"],s:["A","B"]};const before=copy(a),x=await createPolicyRegistry([freeze(a)]),y=await createPolicyRegistry([b]);expect(a).toEqual(before);expect(x.resolve("m3-v1").digest).toBe(y.resolve("m3-v1").digest);const s=await setup(undefined,undefined,x);expect((await commit(s,{expandedCommunityIds:["A"]})).layout.status).toBe("success");
});
it.each(["coordinate-own-key","config-own-key","undefined","hidden","sparse"])("other unexpected %s content cannot silently disappear",async kind=>{
  const r=registration();if(kind==="coordinate-own-key")Object.defineProperty(r.config.coordinate,"__proto__",{value:[],enumerable:true});else if(kind==="config-own-key")Object.defineProperty(r.config,"__proto__",{value:{},enumerable:true});else if(kind==="undefined")r.config.coordinate.nodeAnchors=undefined;else if(kind==="hidden"){r.config.coordinate.nodeAnchors={};Object.defineProperty(r.config.coordinate.nodeAnchors,"a",{value:["A"],enumerable:false});}else r.config.coordinate.nodeAnchors={a:Array(1)};
  await expect(createPolicyRegistry([r])).rejects.toThrow();
});
