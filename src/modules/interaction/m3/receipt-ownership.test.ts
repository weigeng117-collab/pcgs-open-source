import {expect,it,vi} from "vitest";
import {GraphDataSchema,type M3ProjectionRequest} from "@/contracts";
import {createPolicyRegistry,prepareProjectedLayout} from "@/modules/layout/m3";
import examples from "../../../../docs/milestones/M3-contract/EXAMPLES.json";

it("MASTER boundary: uncoordinated shared registry release invalidates equal content (unsupported mode)",async()=>{
  // Only Date is controlled to reproduce legitimate equal-content issuance in one millisecond.
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(new Date("2026-09-09T00:00:00Z"));
  const registry=await createPolicyRegistry([{key:"ownership-test",layoutVersion:1,config:{coordinate:{sourceId:"F3",seed:"stable",context:"m3",spawnRadius:.2,anchorRadius:10},local:{backendRevision:"m2-c02-7c8ec53",maxTicks:100,maxMs:2000,sliceMs:1,alphaDecay:.06},anchorRevision:"membership-v1"}}]);
  const graph=GraphDataSchema.parse(structuredClone(examples.fixtures.F3));
  const a=await prepareProjectedLayout(graph,registry),b=await prepareProjectedLayout(graph,registry);
  try{
    const policy=registry.resolve("ownership-test");
    const request:M3ProjectionRequest={source:{sourceId:"F3",contentDigest:a.source.contentDigest},versions:{...a.source.versions,layoutVersion:1},policy:{projectionRevision:"m3-projection-v1",layoutPolicyKey:policy.key,layoutPolicyDigest:policy.digest},intent:{selectedNodeId:null,focusNodeId:null,expandedCommunityIds:[],lod:1,excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[],contextLandmarkIds:[],budget:{device:"desktop",entities:180,drawnEdges:360,witnessEdges:360,labels:80}}};
    const projection=await a.source.project(request);expect(projection.status).toBe("success");if(projection.status!=="success")throw Error("production projection failed");
    const uncommitted=await a.layout(request,projection),retained=await b.layout(request,projection);
    expect(uncommitted.status).toBe("success");expect(retained.status).toBe("success");expect(uncommitted).toEqual(retained);expect(registry.stats().receipts).toBe(1);
    expect(await b.validate(request,projection,retained)).toEqual({ok:true});
    // Public API cannot express that only A relinquishes its reference while B still owns one.
    await registry.release(uncommitted);
    expect((await b.validate(request,projection,retained)).ok).toBe(false);
  }finally{a.dispose();b.dispose();registry.dispose();vi.useRealTimers();}
});
