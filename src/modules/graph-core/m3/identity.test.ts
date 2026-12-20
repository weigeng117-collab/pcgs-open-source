import { describe,expect,it } from "vitest";
import { prepareProjectionSource, projectGraph } from "./index";
import { fixture,requestFor } from "./fixtures";
import { freezeJson } from "./json";

describe("R2 identity and detached ownership",()=>{
 it("input and output mutations never alter a prepared source; capture happens before await",async()=>{
  const graph=fixture("F3"),before=structuredClone(graph);
  const preparing=prepareProjectionSource(graph);graph.nodes[0]!.metadata.x=123;
  const source=await preparing,request=requestFor(source),pending=source.project(request);
  request.intent.focusNodeId="a";
  const result=await pending;expect(result.status).toBe("success");
  if(result.status!=="success")return;
  expect(result.intent.focusNodeId).toBeNull();result.witnessEdges[0]!.metadata.x=999;
  const pristine=await prepareProjectionSource(freezeJson(before));
  expect(pristine.contentDigest).toBe(source.contentDigest);
  expect(await source.project(requestFor(source))).toEqual(await pristine.project(requestFor(pristine)));
  const changed=await prepareProjectionSource(graph);expect(changed.contentDigest).not.toBe(source.contentDigest);
  expect(await projectGraph(graph,requestFor(source))).toMatchObject({status:"invalid-input",issues:[{code:"identity-mismatch"}]});
 });
 it("same versions/different content or source cannot validate old result",async()=>{
  const graph=fixture("F3"),source=await prepareProjectionSource(graph),request=requestFor(source);
  const result=await source.project(request);
  const differentSource=structuredClone(request);differentSource.source.sourceId="other";
  expect(await source.validate(differentSource,result)).toMatchObject({ok:false});
  graph.edges[0]!.weight=.8;const changed=await prepareProjectionSource(graph);
  expect(await changed.project(request)).toMatchObject({status:"invalid-input",issues:[{code:"identity-mismatch"}]});
  request.source.contentDigest="0".repeat(64);expect((await source.project(request)).status).toBe("invalid-input");
 });
 it("randomized input array orders preserve identity, selection, witnesses and omission counts",async()=>{
  let state=314159;const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/2**32;};
  function shuffle<T>(a:T[]){for(let i=a.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[a[i],a[j]]=[a[j]!,a[i]!];}}
  const g=fixture("F2"),source=await prepareProjectionSource(g);
  const initial=requestFor(source,{expandedCommunityIds:["A","B"],contextLandmarkIds:["r"],budget:{device:"desktop",entities:3,drawnEdges:1,witnessEdges:1,labels:1}});
  const expected=await source.project(initial);
  for(let i=0;i<12;i++){
   const graph=structuredClone(g);
   for(const key of ["nodes","edges","memberships","communities","episodes","evidence"] as const)shuffle(graph[key] as unknown[]);
   const other=await prepareProjectionSource(graph),r=structuredClone(initial);shuffle(r.intent.expandedCommunityIds);
   expect(other.contentDigest).toBe(source.contentDigest);expect(await other.project(r)).toEqual(expected);
  }
 });
 for(const field of ["expandedCommunityIds","excludedNodeIds","excludedEdgeIds","contextLandmarkIds","requiredBridges"] as const)
 it("duplicate intent list is rejected "+field,async()=>{
  const source=await prepareProjectionSource(fixture("F2")),r=requestFor(source);
  if(field==="requiredBridges")r.intent.requiredBridges=[{edgeId:"e2",sourceCommunityId:"A",targetCommunityId:"B"},{edgeId:"e2",sourceCommunityId:"B",targetCommunityId:"A"}];
  else r.intent[field]=field==="expandedCommunityIds"?["A","A"]:field==="excludedEdgeIds"?["e1","e1"]:["a","a"];
  expect(await source.project(r)).toMatchObject({status:"invalid-input",issues:[{code:"duplicate-id"}]});
 });
 it("layout policy is opaque identity only, not an 01 registration attestation",async()=>{
  const source=await prepareProjectionSource(fixture("F3")),r=requestFor(source),old=await source.project(r);
  r.policy.layoutPolicyKey="another-unregistered-declaration";
  const next=await source.project(r);expect(next.status).toBe("success");expect(next).not.toEqual(old);
  expect(await source.validate(r,old)).toMatchObject({ok:false});
 });
 it("rejects unknown references, mispaired bridge, bridge exclusions and versions",async()=>{
  const source=await prepareProjectionSource(fixture("F2"));
  const mutations=[(r:ReturnType<typeof requestFor>)=>{r.intent.selectedNodeId="missing";},
   (r:ReturnType<typeof requestFor>)=>{r.intent.excludedEdgeIds=["missing"];},
   (r:ReturnType<typeof requestFor>)=>{r.intent.requiredBridges=[{edgeId:"e2",sourceCommunityId:"R",targetCommunityId:"B"}];},
   (r:ReturnType<typeof requestFor>)=>{r.versions.communityVersion++;},
   (r:ReturnType<typeof requestFor>)=>{r.intent.requiredBridges=[{edgeId:"e2",sourceCommunityId:"A",targetCommunityId:"B"}];r.intent.excludedEdgeIds=["e2"];}];
  for(const mutate of mutations){const r=requestFor(source);mutate(r);expect((await source.project(r)).status).toBe("invalid-input");}
 });
});
