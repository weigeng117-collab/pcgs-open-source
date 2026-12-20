import {describe,it,expect} from "vitest";
import {GraphDataSchema,M3IntentSchema} from "@/contracts";
import {generateMockGraph} from "@/modules/data-retrieval/mock-graph";
import {atlasData,initialIntent,route} from "./data";
describe("atlas reference subset",()=>{
  it("keeps existing canonical edges and original provenance without invented connections",()=>{
    const source=generateMockGraph(1000,"pcg-v0.1"),data=GraphDataSchema.parse(atlasData());
    expect(data.nodes).toHaveLength(96);
    for(const edge of data.edges){expect(source.edges.find(e=>e.id===edge.id)).toEqual(edge);expect(data.nodes.some(n=>n.id===edge.sourceId)).toBe(true);expect(data.nodes.some(n=>n.id===edge.targetId)).toBe(true);}
    expect(data.episodes).toEqual(source.episodes);
    for(const evidence of data.evidence)expect(source.evidence.find(e=>e.id===evidence.id)).toEqual(evidence);
  });
  it("preserves the entire representative directed route and shared membership",()=>{
    const data=atlasData();for(let i=1;i<route.length;i++)expect(data.edges.some(e=>e.sourceId===route[i-1]&&e.targetId===route[i])).toBe(true);
    expect(data.memberships.filter(m=>m.nodeId==="node-sea-english").map(m=>m.communityId)).toEqual(["community-english","community-sea-career"]);
  });
  it("uses the existing mobile-safe contract caps without depending on viewport globals",()=>{
    const intent=M3IntentSchema.parse(initialIntent());expect(intent.budget.entities).toBeLessThanOrEqual(120);expect(intent.budget.labels).toBeLessThanOrEqual(35);expect(intent.requiredBridges[0]?.edgeId).toBe("edge-00002");
  });
});
