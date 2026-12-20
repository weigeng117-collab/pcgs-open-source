import { describe,expect,it } from "vitest";
import { GraphDataSchema, type GraphData } from "@/contracts";
import { prepareProjectionSource, projectGraph, validateProjectionResult } from "./index";
import { fixture, requestFor, empty } from "./fixtures";
import { canonicalJson, sha256 } from "./json";

const invalidCases:Array<[string,(g:GraphData)=>void,string]> = [
 ["duplicate node",g=>{g.nodes.push(structuredClone(g.nodes[0]!));},"duplicate-id"],
 ["duplicate edge",g=>{g.edges.push(structuredClone(g.edges[0]!));},"duplicate-id"],
 ["duplicate episode",g=>{g.episodes.push(structuredClone(g.episodes[0]!));},"duplicate-id"],
 ["duplicate evidence",g=>{g.evidence.push(structuredClone(g.evidence[0]!));},"duplicate-id"],
 ["duplicate membership",g=>{g.memberships.push(structuredClone(g.memberships[0]!));},"duplicate-id"],
 ["duplicate canonicalKey",g=>{g.nodes[1]!.canonicalKey=g.nodes[0]!.canonicalKey;},"duplicate-canonical-key"],
 ["dangling edge endpoint",g=>{g.edges[0]!.targetId="missing";},"dangling-reference"],
 ["dangling membership",g=>{g.memberships[0]!.communityId="missing";},"dangling-reference"],
 ["dangling episode",g=>{g.evidence[0]!.episodeId="missing";},"dangling-reference"],
 ["dangling evidence list",g=>{g.edges[0]!.evidenceIds=["missing"];},"dangling-reference"],
 ["dangling evidence target",g=>{g.evidence[0]!.nodeId="missing";},"dangling-reference"],
 ["mismatched evidence backlink",g=>{g.evidence[0]!.edgeId=g.edges[1]!.id;},"invalid-provenance"],
 ["empty evidence list",g=>{g.edges[0]!.evidenceIds=[];},"invalid-provenance"],
 ["reversed valid interval",g=>{g.edges[0]!.validTo="2026-09-01T00:00:00.000Z";},"invalid-interval"],
 ["reversed tx interval",g=>{g.edges[0]!.txTo="2026-09-01T00:00:00.000Z";},"invalid-interval"],
 ["bad evidence offsets",g=>{g.evidence[0]!.offsets={start:100,end:2};},"invalid-provenance"],
 ["membership version",g=>{g.memberships[0]!.snapshotVersion++;},"membership-version"],
 ["duplicate community",g=>{g.communities.push(structuredClone(g.communities[0]!));},"duplicate-id"],
 ["dangling membership node",g=>{g.memberships[0]!.nodeId="missing";},"dangling-reference"],
 ["community version",g=>{g.communities[0]!.snapshotVersion++;},"membership-version"],
 ["unsupported community",g=>{g.communities[0]!.algorithm="leiden-snapshot";},"unsupported-community"],
 ["dangling parent",g=>{g.communities[0]!.parentId="missing";},"dangling-reference"],
 ["cyclic community",g=>{g.communities[0]!.parentId=g.communities[0]!.id;},"unsupported-community"],
 ["duplicate evidenceIds",g=>{g.edges[0]!.evidenceIds.push(g.edges[0]!.evidenceIds[0]!);},"invalid-provenance"],
 ["out of bounds offsets",g=>{g.evidence[0]!.offsets={start:0,end:100};},"invalid-provenance"],
 ["equal interval endpoints",g=>{g.edges[0]!.validTo=g.edges[0]!.validFrom;},"invalid-interval"],
];
describe("M3 R1 real module admission; M0 shape stays unchanged",()=>{
 for(const [name,change,code] of invalidCases)it(name,async()=>{
  const graph=fixture("F2"),source=await prepareProjectionSource(graph),request=requestFor(source);
  change(graph);
  expect(GraphDataSchema.safeParse(graph).success).toBe(true);
  const result=await projectGraph(graph,request);
  expect(result).toMatchObject({status:"invalid-input",issues:[{code}]});
  expect(await validateProjectionResult(graph,request,result)).toEqual({ok:true});
  expect(await validateProjectionResult(graph,request,{status:"invalid-input",issues:[{code:"shape",path:[]}]})).toMatchObject({ok:false});
 });
 it("accepts empty input and node graph cycles/multiple memberships",async()=>{
  const e=await prepareProjectionSource(empty());expect((await e.project(requestFor(e))).status).toBe("success");
  const g=fixture("F2");expect(g.nodes.find(n=>n.id==="s")!.pinned).toBe(false);
  const s=await prepareProjectionSource(g);expect((await s.project(requestFor(s,{expandedCommunityIds:["A","B"]}))).status).toBe("success");
 });
 it("valid UTF-16 offsets and unchanged time fields",async()=>{
  const g=fixture("F2");g.episodes[0]!.rawContent="a😀b";g.evidence[0]!.offsets={start:1,end:3};
  const source=await prepareProjectionSource(g);expect(source.contentDigest).toHaveLength(64);
 });
});

describe("M3 JSON admission and digest",()=>{
 const badValues:unknown[]=[undefined,NaN,Infinity,-Infinity,1n,()=>0,new Date(),new Map(),new Set(),Array(2),[undefined],{x:undefined}];
 for(const [i,value] of badValues.entries())it("rejects ambiguous JSON "+i,async()=>{
  const g=fixture("F3");g.nodes[0]!.metadata={value};
  const source=await prepareProjectionSource(fixture("F3"));
  expect(await projectGraph(g,requestFor(source))).toMatchObject({status:"invalid-input",issues:[{code:"shape"}]});
 });
 it("rejects cycle, symbols, accessors and array extra properties",()=>{
  class NonPlainArray extends Array<number> {}
  const cycle:Record<string,unknown>={};cycle.self=cycle;
  const symbol={ [Symbol("x")]:1 };const array=[1];Object.defineProperty(array,"extra",{value:2});
  let read=0;const accessor={get a(){read++;return 1;}};
  for(const value of [cycle,symbol,array,accessor,new NonPlainArray(1)])expect(()=>canonicalJson(value)).toThrow();
  expect(read).toBe(0);
 });
 it("normalizes -0 and object keys, not metadata array order; known Web SHA-256",async()=>{
  expect(canonicalJson({b:-0,a:1})).toBe('{"a":1,"b":0}');
  expect(canonicalJson(["b","a"])).not.toBe(canonicalJson(["a","b"]));
  expect(await sha256("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
 });
});
