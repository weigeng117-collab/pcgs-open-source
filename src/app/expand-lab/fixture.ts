import {GraphDataSchema,type M3Intent} from "@/contracts";
import {generateMockGraph} from "@/modules/data-retrieval/mock-graph";
import examples from "../../../docs/milestones/M3-contract/EXAMPLES.json";
export type Sample="F2"|"F3"|"typed"|"1k";
export function viewportBudget(mobile:boolean):M3Intent["budget"]{return {device:mobile?"mobile":"desktop",entities:mobile?120:180,drawnEdges:360,witnessEdges:360,labels:mobile?35:80};}
export function fixture(sample:Sample,mobile:boolean){
  const graph=sample==="1k"?generateMockGraph(1000,"pcg-v0.1"):GraphDataSchema.parse(structuredClone(examples.fixtures[sample==="F2"?"F2":"F3"]));
  if(sample==="typed"){const c=graph.communities.find(c=>c.id==="A")!;c.id="a";for(const m of graph.memberships)if(m.communityId==="A")m.communityId="a";}
  const required=sample==="1k"?graph.edges.filter(e=>e.sourceId==="node-sea-english"&&e.targetId==="node-sea-career").map(e=>({edgeId:e.id,sourceCommunityId:"community-english",targetCommunityId:"community-sea-career"})):[];
  const intent:M3Intent={selectedNodeId:null,focusNodeId:null,expandedCommunityIds:[],lod:1,excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:required,contextLandmarkIds:sample==="F2"?["r"]:sample==="typed"?["a"]:sample==="1k"?["node-english","node-sea-english","node-sea-career"]:[],budget:viewportBudget(mobile)};
  return {graph,intent};
}
