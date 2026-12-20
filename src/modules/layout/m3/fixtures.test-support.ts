import {GraphDataSchema,type GraphData,type M3Intent,type M3ProjectionRequest,type M3ProjectionSuccess} from "@/contracts";
import examples from "../../../../docs/milestones/M3-contract/EXAMPLES.json";
import {createPolicyRegistry,prepareProjectedLayout,type PolicyRegistration,type PolicyRegistry,type LayoutHistory} from "./index";
import type {BackendFactory} from "../local/solver";
export const fixture=(name:"F2"|"F3"="F2")=>GraphDataSchema.parse(structuredClone(examples.fixtures[name]));
export const registration=():PolicyRegistration=>({key:"m3-v1",layoutVersion:1,config:{coordinate:{sourceId:"m3-test",seed:"seed",context:"m3",spawnRadius:.2,anchorRadius:10},local:{backendRevision:"m2-c02-7c8ec53",maxTicks:100,maxMs:2000,sliceMs:1,alphaDecay:.06},anchorRevision:"membership-v1"}});
export const moving:BackendFactory=async(nodes)=>({tick(){for(const n of nodes)if(n.fx===undefined)n.x+=.01;return {alpha:0,speed:0};},dispose(){}});
export async function setup(graph=fixture(),backend:BackendFactory=moving,registry?:PolicyRegistry){
  const reg=registry??await createPolicyRegistry([registration()]);const adapter=await prepareProjectedLayout(graph,reg,{backend});return {adapter,registry:reg};
}
export function requestFor(adapter:Awaited<ReturnType<typeof prepareProjectedLayout>>,registry:PolicyRegistry,intent:Partial<M3Intent>={}):M3ProjectionRequest{
  const e=registry.resolve("m3-v1");return {source:{sourceId:e.config.coordinate.sourceId,contentDigest:adapter.source.contentDigest},versions:{...adapter.source.versions,layoutVersion:e.layoutVersion},policy:{projectionRevision:"m3-projection-v1",layoutPolicyKey:e.key,layoutPolicyDigest:e.digest},intent:{selectedNodeId:null,focusNodeId:null,lod:1,expandedCommunityIds:[],excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[],contextLandmarkIds:[],budget:{device:"desktop",entities:180,drawnEdges:360,witnessEdges:360,labels:80},...intent}};
}
export async function projected(s:Awaited<ReturnType<typeof setup>>,intent:Partial<M3Intent>={}){const request=requestFor(s.adapter,s.registry,intent),p=await s.adapter.source.project(request);if(p.status!=="success")throw Error(JSON.stringify(p));return {request,projection:p as M3ProjectionSuccess};}
export async function commit(s:Awaited<ReturnType<typeof setup>>,intent:Partial<M3Intent>={},previous:LayoutHistory|null=null):Promise<LayoutHistory>{const p=await projected(s,intent),layout=await s.adapter.layout(p.request,p.projection,previous);if(layout.status!=="success")throw Error(JSON.stringify(layout));return {...p,layout};}
export function star():GraphData{
  const g=fixture();g.nodes=Array.from({length:14},(_,i)=>({...g.nodes[0]!,id:`n${i}`,canonicalKey:`k${i}`}));g.communities=[g.communities[0]!];g.memberships=g.nodes.map(n=>({nodeId:n.id,communityId:"A",score:1,snapshotVersion:1}));
  g.edges=Array.from({length:13},(_,i)=>({...g.edges[0]!,id:`e${i}`,sourceId:"n0",targetId:`n${i+1}`,evidenceIds:[`v${i}`]}));g.evidence=g.edges.map(e=>({...g.evidence[0]!,id:e.evidenceIds[0]!,edgeId:e.id}));return g;
}
