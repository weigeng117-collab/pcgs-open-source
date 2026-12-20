import { GraphDataSchema, type GraphData, type M3Intent, type M3ProjectionRequest } from "@/contracts";
import examples from "../../../../docs/milestones/M3-contract/EXAMPLES.json";
import { generateMockGraph } from "@/modules/data-retrieval/mock-graph";
import type { ProjectionSource } from "./index";

export const fixture = (name:"F2"|"F3"): GraphData => GraphDataSchema.parse(structuredClone(examples.fixtures[name]));
export function f1(): GraphData {
  const graph=generateMockGraph(1000,"m3-f1");
  const ids=new Set(["node-you","node-english","node-sea-english","node-sea-career","node-automation"]);
  graph.nodes=graph.nodes.filter(n=>ids.has(n.id));
  graph.edges=graph.edges.filter(e=>ids.has(e.sourceId)&&ids.has(e.targetId));
  const edgeIds=new Set(graph.edges.map(e=>e.id));
  graph.evidence=graph.evidence.filter(e=>e.edgeId!==null&&edgeIds.has(e.edgeId));
  graph.memberships=graph.memberships.filter(m=>ids.has(m.nodeId));
  const communities=new Set(graph.memberships.map(m=>m.communityId));
  graph.communities=graph.communities.filter(c=>communities.has(c.id));
  return graph;
}
export const empty = ():GraphData => ({graphVersion:1,communityVersion:1,nodes:[],edges:[],communities:[],memberships:[],episodes:[],evidence:[]});
export function requestFor(source:ProjectionSource, changes:Partial<M3Intent> = {}): M3ProjectionRequest {
  return {source:{sourceId:"synthetic-test",contentDigest:source.contentDigest},
    versions:{...source.versions,layoutVersion:1},
    // Test declarations only. This does not register or attest an 01 layout configuration.
    policy:{projectionRevision:"m3-projection-v1",layoutPolicyKey:"test-only-unregistered",layoutPolicyDigest:"1".repeat(64)},
    intent:{selectedNodeId:null,focusNodeId:null,expandedCommunityIds:[],lod:1,
      excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[],contextLandmarkIds:[],
      budget:{device:"desktop",entities:180,drawnEdges:360,witnessEdges:360,labels:80},...changes}};
}
