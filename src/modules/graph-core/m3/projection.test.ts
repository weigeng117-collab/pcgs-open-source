import { describe,expect,it } from "vitest";
import { M3ProjectionResultSchema, type M3ProjectionSuccess } from "@/contracts";
import { prepareProjectionSource, type ProjectionSource } from "./index";
import { fixture, f1, empty, requestFor } from "./fixtures";

async function success(source:ProjectionSource,changes:Parameters<typeof requestFor>[1]={}) {
 const request=requestFor(source,changes),result=await source.project(request);
 if(result.status!=="success")throw new Error(JSON.stringify(result));
 expect(await source.validate(request,result)).toEqual({ok:true});
 return {request,result};
}
describe("M3 projection F1-F3 and exclusions",()=>{
 it("F1 keeps five canonical identities, six memberships and required real bridge",async()=>{
  const graph=f1();expect(graph.memberships).toHaveLength(6);const source=await prepareProjectionSource(graph);
  const {result}=await success(source,{expandedCommunityIds:graph.communities.map(c=>c.id),requiredBridges:[{edgeId:"edge-00002",sourceCommunityId:"community-english",targetCommunityId:"community-sea-career"}]});
  expect(result.graph.nodes).toHaveLength(5);expect(result.graph.edges).toHaveLength(4);
  expect(result.graph.bridges[0]).toMatchObject({edgeId:"edge-00002"});
  for(const e of result.graph.edges)expect(e).toEqual(graph.edges.find(x=>x.id===e.id));
 });
 it("T1 non-pinned shared node survives collapse by B then bridge, and landmark is explicit",async()=>{
  const source=await prepareProjectionSource(fixture("F2"));
  const a=await success(source,{expandedCommunityIds:["A","B"],contextLandmarkIds:["r"]});
  expect(a.result.nodeReasons.find(r=>r.nodeId==="s")!.reasons).toEqual([{kind:"expanded",communityId:"A"},{kind:"expanded",communityId:"B"}]);
  const b=await success(source,{expandedCommunityIds:["B"],contextLandmarkIds:["r"]});
  expect(b.result.graph.nodes.filter(n=>n.id==="s")).toHaveLength(1);
  expect(b.result.nodeReasons.find(r=>r.nodeId==="s")!.reasons).toEqual([{kind:"expanded",communityId:"B"}]);
  expect(b.result.graph.nodes.some(n=>n.id==="r")).toBe(true);
  const c=await success(source,{requiredBridges:[{edgeId:"e2",sourceCommunityId:"A",targetCommunityId:"B"}]});
  expect(c.result.graph.nodes.map(n=>n.id)).toEqual(["b","s"]);
  expect(c.result.nodeReasons.find(r=>r.nodeId==="s")!.reasons).toEqual([{kind:"required-bridge",edgeId:"e2"}]);
 });
 it("T2/T3 entirely collapsed F3 has two evidence-backed summaries, never a path",async()=>{
  const source=await prepareProjectionSource(fixture("F3"));
  const {result}=await success(source);
  expect(result.graph.nodes).toEqual([]);expect(result.graph.edges).toEqual([]);
  expect(result.graph.supernodes.map(n=>n.id)).toEqual(["A","B","C"]);
  expect(result.summaries).toHaveLength(2);expect(result.witnessEdges).toHaveLength(2);
  expect(result.summaries[0]!.witnesses[0]).toEqual({edgeId:"e1",sourceMembership:{nodeId:"a",communityId:"A",snapshotVersion:1},targetMembership:{nodeId:"b1",communityId:"B",snapshotVersion:1}});
  expect(result.witnessEdges[0]!.targetId).not.toBe(result.witnessEdges[1]!.sourceId);
  expect(result).not.toHaveProperty("path");expect(result.summaries[0]).not.toHaveProperty("causal");
 });
 it("visible-to-hidden summary uses null mapping on its canonical side",async()=>{
  const source=await prepareProjectionSource(fixture("F3"));
  const {result}=await success(source,{focusNodeId:"a"});
  expect(result.summaries[0]!.source).toEqual({kind:"node",id:"a"});
  expect(result.summaries[0]!.witnesses[0]!.sourceMembership).toBeNull();
 });
 it("chooses one lexicographic real membership, never duplicates shared edge weight",async()=>{
  const source=await prepareProjectionSource(fixture("F2"));
  const {result}=await success(source);
  // a and s both represented by A: e1 is internal, not a fake exterior self-link.
  expect(result.witnessEdges.map(e=>e.id)).toEqual(["e2","e3"]);
  expect(result.summaries.flatMap(s=>s.witnesses).filter(w=>w.edgeId==="e2")).toHaveLength(1);
 });
 it("preserves opposite direction and separate relation groups",async()=>{
  const g=fixture("F3");
  g.edges[1]!.sourceId="b1";g.edges[1]!.targetId="a";g.edges[1]!.relationType="supports";
  const source=await prepareProjectionSource(g);const {result}=await success(source);
  expect(result.summaries.map(s=>[s.source.id,s.target.id,s.relationType])).toEqual([["A","B","related_to"],["B","A","supports"]]);
 });
 it("typed node A and supernode A coexist without namespace guessing",async()=>{
  const g=fixture("F3");g.nodes.find(n=>n.id==="a")!.id="A";
  g.memberships.find(m=>m.nodeId==="a")!.nodeId="A";g.edges[0]!.sourceId="A";
  const source=await prepareProjectionSource(g);const {result}=await success(source,{focusNodeId:"A"});
  expect(result.graph.nodes.map(n=>n.id)).toContain("A");expect(result.graph.supernodes.map(n=>n.id)).toContain("A");
  expect(result.labelTargets).toContainEqual({kind:"node",id:"A"});expect(result.labelTargets).toContainEqual({kind:"supernode",id:"A"});
 });
 it("empty source and zero budgets are a valid empty success",async()=>{
  const source=await prepareProjectionSource(empty());
  const {result}=await success(source,{budget:{device:"mobile",entities:0,drawnEdges:0,witnessEdges:0,labels:0}});
  expect(result.graph.nodes).toEqual([]);expect(result.graph.supernodes).toEqual([]);
  expect(result.omittedByBudget).toEqual({nodes:0,supernodes:0,drawnEdges:0,labels:0});
 });
 it("F4 dates/provenance are preserved without as-of selection",async()=>{
  const g=fixture("F3");
  g.edges[0]!.validTo="2026-09-10T00:00:00.000Z";g.edges[1]!.validFrom="2036-09-09T00:00:00.000Z";
  const source=await prepareProjectionSource(g);const {result}=await success(source);
  expect(result.witnessEdges).toEqual(g.edges);
 });
 for(const field of ["focusNodeId","selectedNodeId","contextLandmarkIds","requiredBridges"] as const)
 it("T9 exclusion overrides mandatory "+field,async()=>{
  const source=await prepareProjectionSource(fixture("F2"));
  const changes={excludedNodeIds:["s"],[field]:field==="contextLandmarkIds"?["s"]:field==="requiredBridges"?[{edgeId:"e2",sourceCommunityId:"A",targetCommunityId:"B"}]:"s"};
  const request=requestFor(source,changes);const result=await source.project(request);
  expect(result).toMatchObject({status:"invalid-input",issues:[{code:"excluded-required"}]});
  expect(await source.validate(request,result)).toEqual({ok:true});
 });
 it("excludes optional edge/node without bringing it back via summaries",async()=>{
  const source=await prepareProjectionSource(fixture("F3"));const {result}=await success(source,{excludedNodeIds:["b1"],excludedEdgeIds:["e2"]});
  expect(result.summaries).toEqual([]);expect(result.witnessEdges).toEqual([]);
 });
});

describe("R4 mandatory costs, atomic summary groups and all omission counters",()=>{
 it("F2 two mandatory endpoints/cap one conflicts; cap two succeeds",async()=>{
  const source=await prepareProjectionSource(fixture("F2"));
  const request=requestFor(source,{focusNodeId:"b",requiredBridges:[{edgeId:"e2",sourceCommunityId:"A",targetCommunityId:"B"}],budget:{device:"mobile",entities:1,drawnEdges:1,witnessEdges:0,labels:1}});
  const conflict=await source.project(request);
  expect(conflict).toMatchObject({status:"budget-conflict",required:{entities:2,drawnEdges:1,witnessEdges:0,labels:1}});
  expect(await source.validate(request,conflict)).toEqual({ok:true});
  request.intent.budget.entities=2;expect((await source.project(request)).status).toBe("success");
 });
 it("mandatory focus/selection labels count unique canonical identities",async()=>{
  const source=await prepareProjectionSource(fixture("F2"));
  const r=requestFor(source,{focusNodeId:"s",selectedNodeId:"b",budget:{device:"desktop",entities:5,drawnEdges:3,witnessEdges:3,labels:1}});
  expect(await source.project(r)).toMatchObject({status:"budget-conflict",required:{labels:2}});
  r.intent.selectedNodeId="s";expect((await source.project(r)).status).toBe("success");
 });
 it("counts denied supernodes, node candidates, real edges and labels separately",async()=>{
  const source=await prepareProjectionSource(fixture("F2"));
  const {result}=await success(source,{expandedCommunityIds:["A","B"],budget:{device:"desktop",entities:1,drawnEdges:0,witnessEdges:0,labels:0}});
  expect(result.graph.supernodes.map(n=>n.id)).toEqual(["R"]);
  expect(result.omittedByBudget).toEqual({nodes:3,supernodes:0,drawnEdges:0,labels:1});
  const {result:folded}=await success(source,{budget:{device:"desktop",entities:0,drawnEdges:0,witnessEdges:0,labels:0}});
  expect(folded.omittedByBudget.supernodes).toBe(3);
  const {result:edges}=await success(source,{expandedCommunityIds:["A","B","R"],budget:{device:"desktop",entities:10,drawnEdges:1,witnessEdges:0,labels:0}});
  expect(edges.omittedByBudget).toEqual({nodes:0,supernodes:0,drawnEdges:2,labels:4});
 });
 it("summary witness cap omits a whole group, not one edge out of it",async()=>{
  const g=fixture("F3");g.edges[1]!.sourceId="a";g.edges[1]!.targetId="b2";
  const source=await prepareProjectionSource(g);
  const {result}=await success(source,{budget:{device:"mobile",entities:3,drawnEdges:2,witnessEdges:1,labels:0}});
  expect(result.summaries).toEqual([]);expect(result.witnessEdges).toEqual([]);expect(result.omittedByBudget.drawnEdges).toBe(1);
 });
});

describe("independent supplied-output R3/R4 validators",()=>{
 const mutations:Array<[string,(r:M3ProjectionSuccess)=>void]>=[
  ["wrong membership",r=>{r.summaries[0]!.witnesses[0]!.sourceMembership!.communityId="B";}],
  ["wrong mapping version",r=>{r.summaries[0]!.witnesses[0]!.targetMembership!.snapshotVersion++;}],
  ["duplicate witness",r=>{r.summaries[0]!.witnesses.push(structuredClone(r.summaries[0]!.witnesses[0]!));}],
  ["unknown witness",r=>{r.summaries[0]!.witnesses[0]!.edgeId="absent";}],
  ["reversed source",r=>{r.summaries[0]!.source={kind:"supernode",id:"B"};}],
  ["wrong relation",r=>{r.summaries[0]!.relationType="causes";}],
  ["modified original edge",r=>{r.witnessEdges[0]!.weight=.9;}],
  ["extra witness edge",r=>{r.witnessEdges.push({...r.witnessEdges[0]!,id:"extra"});}],
  ["duplicate summary",r=>{r.summaries.push(structuredClone(r.summaries[0]!));}],
  ["wrong memberCount",r=>{r.graph.supernodes[0]!.memberCount++;}],
  ["wrong typed label",r=>{r.labelTargets.push({kind:"node",id:"A"});}],
  ["wrong omissions",r=>{r.omittedByBudget.supernodes++;}],
  ["wrong identity",r=>{r.identity.requestDigest="0".repeat(64);}],
  ["wrong policy",r=>{r.identity.policy.layoutPolicyDigest="0".repeat(64);}],
  ["same witness in raw and summary",r=>{r.graph.edges.push(structuredClone(r.witnessEdges[0]!));}],
 ];
 for(const [name,change] of mutations)it("rejects schema-valid "+name,async()=>{
  const source=await prepareProjectionSource(fixture("F3"));const {request,result}=await success(source);
  change(result);expect(M3ProjectionResultSchema.safeParse(result).success).toBe(true);
  expect(await source.validate(request,result)).toMatchObject({ok:false});
 });
 it("rejects missing mandatory and false reasons rather than trusting producer",async()=>{
  const source=await prepareProjectionSource(fixture("F2"));const {request,result}=await success(source,{expandedCommunityIds:["A","B"],contextLandmarkIds:["r"]});
  result.nodeReasons.find(r=>r.nodeId==="s")!.reasons=[{kind:"focus"}];
  expect(await source.validate(request,result)).toMatchObject({ok:false});
  const other=await success(source,{focusNodeId:"s"});other.result.graph.nodes=[];other.result.nodeReasons=[];
  expect(await source.validate(other.request,other.result)).toMatchObject({ok:false});
 });
 it("rejects fake budget conflict and fabricated invalid-input result",async()=>{
  const source=await prepareProjectionSource(fixture("F3"));const {request,result}=await success(source);
  const fake={status:"budget-conflict",identity:result.identity,capacity:request.intent.budget,required:{entities:181,drawnEdges:0,witnessEdges:0,labels:0}};
  expect(M3ProjectionResultSchema.safeParse(fake).success).toBe(true);
  expect(await source.validate(request,fake)).toMatchObject({ok:false});
  expect(await source.validate(request,{status:"invalid-input",issues:[{code:"shape",path:[]}]})).toMatchObject({ok:false});
 });
});
