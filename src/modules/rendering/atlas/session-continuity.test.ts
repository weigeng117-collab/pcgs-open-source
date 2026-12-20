import {expect,it} from 'vitest';
import {GraphDataSchema,type M3Intent,type CameraState,type GraphData} from '@/contracts';
import examples from '../../../../docs/milestones/M3-contract/EXAMPLES.json';
import type {SessionOptions} from '@/modules/interaction/m3';
import {createAtlasSession,rebaseNavigation} from './session-continuity';
const graph=()=>GraphDataSchema.parse(structuredClone(examples.fixtures.F2));
const camera=(z:number):CameraState=>({position:{x:0,y:0,z},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}});
const intent=(id:string|null):M3Intent=>({selectedNodeId:id,focusNodeId:id,contextLandmarkIds:id?[id]:[],expandedCommunityIds:[],excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[],lod:1,budget:{device:'desktop',entities:180,drawnEdges:360,witnessEdges:360,labels:80}});
const options=(g=graph()):SessionOptions&{graph:GraphData}=>({graph:g,historyLimit:4,preserveDepartureCamera:true,policyKey:'continuity',policies:[{key:'continuity',layoutVersion:1,config:{coordinate:{sourceId:'synthetic-continuity',seed:'seed',context:'m3',spawnRadius:.2,anchorRadius:10},local:{backendRevision:'m2-c02-7c8ec53',maxTicks:100,maxMs:2000,sliceMs:1,alphaDecay:.06},anchorRevision:'membership-v1'}}],backend:async nodes=>({tick(){for(const n of nodes)if(n.fx===undefined)n.x+=.01;return {alpha:0,speed:0};},dispose(){}})});
it('preserves departure cameras and Back targets while generating fresh receipts for the updated source',async()=>{
 const old=await createAtlasSession(options());let next:Awaited<ReturnType<typeof createAtlasSession>>|undefined;
 try{
  await old.navigate(intent('s'),camera(20));await old.navigate(intent('r'),camera(31));const points=old.checkpoint(camera(42));expect(points.map(p=>p.camera.position.z)).toEqual([31,42]);
  const updated=graph();updated.graphVersion++;updated.nodes[0]!.title+=' updated';next=await createAtlasSession(options(updated),points);const state=next.read();expect(state.backDepth).toBe(1);expect(state.committed!.context.camera).toEqual(camera(42));expect(state.committed!.projection.identity.source.contentDigest).not.toBe(old.read().committed!.projection.identity.source.contentDigest);
  const back=await next.back();expect(back.status).toBe('committed');expect(next.read().committed!.context.intent.selectedNodeId).toBe('s');expect(next.read().committed!.context.camera).toEqual(camera(31));expect(next.read().committed!.projection.identity.versions.graphVersion).toBe(updated.graphVersion);expect(next.read().resources.receipts).toBe(1);expect(next.checkpoint(camera(31))).toHaveLength(1);
 }finally{await old.dispose();await next?.dispose();}
});
it('prunes deleted historical identities and sanitizes the current intent without retaining source/layout data',()=>{
 const g=graph(),points=[{intent:intent('gone'),camera:camera(10)},{intent:intent('s'),camera:camera(20)},{intent:{...intent('gone'),expandedCommunityIds:['missing'],excludedEdgeIds:['missing']},camera:camera(30)}];
 const result=rebaseNavigation(points,g);expect(result).toHaveLength(2);expect(result[1]!.intent).toMatchObject({selectedNodeId:null,focusNodeId:null,expandedCommunityIds:[],excludedEdgeIds:[],contextLandmarkIds:[]});expect(result[1]!.camera).toEqual(camera(30));expect(Object.keys(result[0]!).sort()).toEqual(['camera','intent']);expect(points[2]!.intent.selectedNodeId).toBe('gone');
});
it('cancelled/failed work never enters checkpoints and pruning releases retained receipt ownership',async()=>{
 const s=await createAtlasSession(options());try{await s.navigate(intent('s'),camera(20));const pending=s.navigate(intent('r'),camera(30));s.cancel();expect((await pending).status).toBe('cancelled');expect(s.checkpoint(camera(20))).toHaveLength(1);expect((await s.navigate(intent('missing'),camera(30))).status).toBe('failed');expect(s.checkpoint(camera(20))).toHaveLength(1);await s.navigate(intent('r'),camera(30));await s.discardOldest(1);expect(s.checkpoint(camera(30))).toHaveLength(1);expect(s.read().resources.receipts).toBe(1);}finally{await s.dispose();}
});
it('abort cancels an in-flight rebase and leaves the input checkpoint intact',async()=>{
 const controller=new AbortController(),points=[{intent:intent('s'),camera:camera(20)},{intent:intent('r'),camera:camera(30)}];let entered=false;
 const job=createAtlasSession({...options(),gate:async(stage,g,signal)=>{if(stage==='projection'&&g===2){entered=true;await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));}}},points,controller.signal);
 while(!entered)await new Promise(resolve=>setTimeout(resolve,1));controller.abort();await expect(job).rejects.toThrow('校验失败');expect(points.map(p=>p.camera.position.z)).toEqual([20,30]);
});
