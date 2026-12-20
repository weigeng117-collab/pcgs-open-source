import type {CameraState,GraphData,M3Intent} from '@/contracts';
import {createContextSession,type ContextSession,type SessionOptions} from '@/modules/interaction/m3';

export type NavigationPoint={intent:M3Intent;camera:CameraState};
export type AtlasSession=ContextSession&{checkpoint(camera:CameraState):NavigationPoint[]};

/** Private renderer checkpoint: no source text, projection, layout receipt,
 * signing handle or persisted/cross-device history is transferred. */
export function rebaseNavigation(points:readonly NavigationPoint[],graph:GraphData,limit=64):NavigationPoint[]{
 const nodes=new Set(graph.nodes.map(n=>n.id)),edges=new Map(graph.edges.map(e=>[e.id,e])),communities=new Set(graph.communities.map(c=>c.id));
 const membership=new Set(graph.memberships.map(m=>JSON.stringify([m.nodeId,m.communityId])));
 return points.slice(-(limit+1)).flatMap((point,index,array)=>{
  const intent=structuredClone(point.intent),missing=(intent.selectedNodeId&&!nodes.has(intent.selectedNodeId))||(intent.focusNodeId&&!nodes.has(intent.focusNodeId));
  if(missing&&index<array.length-1)return [];
  if(intent.selectedNodeId&&!nodes.has(intent.selectedNodeId))intent.selectedNodeId=null;
  if(intent.focusNodeId&&!nodes.has(intent.focusNodeId))intent.focusNodeId=null;
  intent.contextLandmarkIds=intent.contextLandmarkIds.filter(id=>nodes.has(id));
  intent.excludedNodeIds=intent.excludedNodeIds.filter(id=>nodes.has(id));
  intent.excludedEdgeIds=intent.excludedEdgeIds.filter(id=>edges.has(id));
  intent.expandedCommunityIds=intent.expandedCommunityIds.filter(id=>communities.has(id));
  intent.requiredBridges=intent.requiredBridges.filter(b=>{const e=edges.get(b.edgeId);return Boolean(e&&membership.has(JSON.stringify([e.sourceId,b.sourceCommunityId]))&&membership.has(JSON.stringify([e.targetId,b.targetCommunityId])));});
  return [{intent,camera:structuredClone(point.camera)}];
 });
}

/** Rebuilds a bounded path by normal validated navigation against the new
 * graph. Core Session/contract and immutable receipt ownership stay unchanged. */
export async function createAtlasSession(options:SessionOptions&{graph:GraphData},checkpoint:readonly NavigationPoint[]=[],signal?:AbortSignal):Promise<AtlasSession>{
 let replaying=checkpoint.length>0,points:NavigationPoint[]=[],committedGeneration:number|undefined,replayCamera:CameraState|undefined;
 const departures=new Map<number,CameraState>();
 const core=await createContextSession({...options,
  resolveCamera:input=>replaying?Promise.resolve(structuredClone(replayCamera??input.requestedCamera)):options.resolveCamera?options.resolveCamera(input):Promise.resolve(input.requestedCamera),
  camera:input=>replaying?Promise.resolve({identity:input.identity,camera:input.camera}):options.camera?options.camera(input):Promise.resolve({identity:input.identity,camera:input.camera}),
 });
 const abort=()=>core.cancel();signal?.addEventListener('abort',abort,{once:true});
 const unsubscribe=core.subscribe(state=>{
  const frame=state.committed;if(!frame)return;
  if(frame.generation===committedGeneration){if(points.length>state.backDepth+1)points=points.slice(-(state.backDepth+1));return;}
  const point={intent:structuredClone(frame.context.intent),camera:structuredClone(frame.context.camera)};
  if(state.backDepth===points.length&&points.length){const camera=departures.get(frame.generation);if(camera)points[points.length-1]!.camera=structuredClone(camera);points.push(point);}
  else {points=points.slice(0,state.backDepth);points.push(point);}
  committedGeneration=frame.generation;
 });
 const navigate:ContextSession['navigate']=(intent,camera)=>{const job=core.navigate(intent,camera),generation=core.read().generation;departures.set(generation,structuredClone(camera));return job.finally(()=>departures.delete(generation));};
 try{
  if(signal?.aborted)throw Error('返回路径更新已取消');
  const rebased=rebaseNavigation(checkpoint,options.graph,options.historyLimit??16);
  for(let i=0;i<rebased.length;i++){
   if(signal?.aborted)throw Error('返回路径更新已取消');
   const point=rebased[i]!;
   // The next entry's departure camera belongs to that next navigation, not
   // the historical point. During replay each checkpoint has its own camera.
   replayCamera=point.camera;const outcome=await core.navigate(point.intent,i>0?rebased[i-1]!.camera:point.camera);
   if(outcome.status!=='committed')throw Error('返回路径在新图谱上校验失败');
  }
  replaying=false;
 }catch(e){signal?.removeEventListener('abort',abort);unsubscribe();await core.dispose();throw e;}
 signal?.removeEventListener('abort',abort);
 return Object.freeze({...core,navigate,
  checkpoint(camera:CameraState){const snapshot=structuredClone(points);if(snapshot.length)snapshot[snapshot.length-1]!.camera=structuredClone(camera);return snapshot;},
  dispose(){unsubscribe();departures.clear();return core.dispose();},
 });
}
