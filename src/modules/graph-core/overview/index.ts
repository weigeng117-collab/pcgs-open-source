import {OverviewSchema,type Overview,type GraphData,type LayoutPoint,type CameraState,type M3NavigationContext,type M3ProjectionSuccess} from '@/contracts';
import {prepareProjectionSource} from '../m3';
import {createSnapshot} from '@/modules/layout/basic/foundation';
type OverviewFocus={generation:number;context:M3NavigationContext;projection:M3ProjectionSuccess};
export async function prepareOverview(graph:GraphData,mode:Overview['mode'],sourceId:string){
 const source=await prepareProjectionSource(graph);
 const coordinate={...(mode==='demo'?{}:{placement:'global-anchor-v1' as const}),sourceId,seed:'m3-web-v1',context:'m3',spawnRadius:mode==='demo'?2.2:mode==='benchmark'?24:10,anchorRadius:mode==='demo'?12:mode==='benchmark'?72:32};
 const members=new Map<string,string[]>(),domains=new Map<string,{id:string;score:number}>();
 for(const m of graph.memberships){const list=members.get(m.nodeId)??[];list.push(m.communityId);members.set(m.nodeId,list);const prev=domains.get(m.nodeId);if(!prev||m.score>prev.score||(m.score===prev.score&&m.communityId<prev.id))domains.set(m.nodeId,{id:m.communityId,score:m.score});}
 const nodeAnchors=Object.fromEntries([...members].map(([id,keys])=>[id,[...new Set(keys)].sort().map(k=>JSON.stringify(['community',k]))]));
 const layout=createSnapshot({graphVersion:graph.graphVersion,communityVersion:graph.communityVersion,layoutVersion:1,focusNodeId:null,lod:0,nodes:graph.nodes,edges:graph.edges,supernodes:[],bridges:[]},null,{...coordinate,previousTrust:'unknown',nodeAnchors},'2026-09-17T00:00:00.000Z');
 const ordered=[...graph.nodes].sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.importance-a.importance||(a.id<b.id?-1:1));
 const ids=new Set(graph.nodes.map(n=>n.id));
 function project(frame:OverviewFocus|null,communityId:string|null,budget:number,revision:number,retained:ReadonlyMap<string,LayoutPoint>=new Map(),detail=3):Overview{
  if(communityId&&!graph.communities.some(c=>c.id===communityId))throw Error('未知领域');
  if(frame&&(frame.projection.identity.source.contentDigest!==source.contentDigest||frame.projection.identity.source.sourceId!==sourceId||frame.projection.identity.versions.graphVersion!==graph.graphVersion||frame.projection.identity.versions.communityVersion!==graph.communityVersion))throw Error('Overview/Focus版本或来源不匹配');
  const focus=new Map(frame?.projection.graph.nodes.map(n=>[n.id,frame.context.committedLayout.canonical.positions[n.id]!])??[]);
  if([...focus.keys()].some(id=>!ids.has(id)))throw Error('未知Focus ID');
  const intent=frame?.context.intent;
  const protectedIds=new Set([intent?.selectedNodeId,intent?.focusNodeId,...(intent?.contextLandmarkIds??[])].filter((id):id is string=>Boolean(id)));
  for(const bridge of frame?.projection.graph.bridges??[]){const edge=frame?.projection.graph.edges.find(e=>e.id===bridge.edgeId);if(edge){protectedIds.add(edge.sourceId);protectedIds.add(edge.targetId);}}
  const excluded=new Set(intent?.excludedNodeIds);
  if([...protectedIds].some(id=>excluded.has(id)))throw Error('保护节点与排除条件冲突');
  const matched=ordered.filter(n=>!excluded.has(n.id)&&(protectedIds.has(n.id)||!communityId||members.get(n.id)?.includes(communityId))); 
  if(protectedIds.size>budget)throw Error('总览预算不足以保护Focus');
  const focusedDomain=intent?.focusNodeId?domains.get(intent.focusNodeId)?.id:null;
  let domainCount=0;
  const eligible=matched.filter(n=>{if(protectedIds.has(n.id)||!focusedDomain||!members.get(n.id)?.includes(focusedDomain))return true;return ++domainCount<=[8,12,48,Infinity][detail]!;});
  const chosen=[...eligible.filter(n=>protectedIds.has(n.id)),...eligible.filter(n=>!protectedIds.has(n.id))].slice(0,budget);
  return OverviewSchema.parse({format:'overview-v1',mode,source:{sourceId,contentDigest:source.contentDigest},versions:{graph:graph.graphVersion,community:graph.communityVersion,layout:1,projection:1},requestId:`${sourceId}:${revision}:${frame?.generation??0}:${communityId??'*'}:${budget}:${detail}`,revision,detailLevel:detail,filter:{communityId},budget,total:graph.nodes.length,matched:matched.length,omitted:matched.length-chosen.length,protectedIds:[...protectedIds],nodes:chosen.map((n,renderIndex)=>({id:n.id,renderIndex,point:focus.get(n.id)??retained.get(n.id)??layout.positions[n.id]!,domain:domains.get(n.id)?.id??null,layer:protectedIds.has(n.id)?'focus':'overview'}))});
 }
 return {graph,sourceId,mode,coordinate,layout,project};
}
export type PreparedOverview=Awaited<ReturnType<typeof prepareOverview>>;
export function overviewCamera(points:Record<string,LayoutPoint>,width:number,height:number):CameraState{
 const all=Object.values(points);if(!all.length)return {position:{x:0,y:0,z:70},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}};
 const center={x:0,y:0,z:0};for(const p of all){center.x+=p.x/all.length;center.y+=p.y/all.length;center.z+=p.z/all.length;}
 const radius=Math.max(10,...all.map(p=>Math.hypot(p.x-center.x,p.y-center.y,p.z-center.z)));
 const d=radius/(Math.tan(46*Math.PI/360)*Math.min(1,width/Math.max(height,1)))*1.35;
 return {position:{x:center.x,y:center.y,z:center.z+d},target:center,up:{x:0,y:1,z:0}};
}
