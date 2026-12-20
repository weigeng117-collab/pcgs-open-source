import {expect,it,vi} from "vitest";
import {GraphDataSchema,type CameraState,type M3Intent} from "@/contracts";
import {createContextSession,type CameraResolver,type SessionOptions,type Outcome} from "./index";
import examples from "../../../../docs/milestones/M3-contract/EXAMPLES.json";
const camera=(z=20):CameraState=>({position:{x:0,y:0,z},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}});
const intent=():M3Intent=>({selectedNodeId:null,focusNodeId:null,expandedCommunityIds:[],lod:1,excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[],contextLandmarkIds:[],budget:{device:"desktop",entities:180,drawnEdges:360,witnessEdges:360,labels:80}});
const options=():SessionOptions=>({graph:GraphDataSchema.parse(structuredClone(examples.fixtures.F3)),policyKey:"test",policies:[{key:"test",layoutVersion:1,config:{coordinate:{sourceId:"F3",seed:"seed",context:"m3",spawnRadius:.2,anchorRadius:10},local:{backendRevision:"m2-c02-7c8ec53",maxTicks:100,maxMs:2000,sliceMs:1,alphaDecay:.06},anchorRevision:"membership-v1"}}]});
function accepted(o:Outcome){expect(o.status).toBe("committed");if(o.status!=="committed")throw Error(JSON.stringify(o));return o.frame;}
it("resolver receives genuine candidate copies and only navigate computes a saved target",async()=>{
  const captures:Omit<Parameters<CameraResolver>[0],"signal">[]=[],transition=vi.fn(async(x:{identity:Parameters<CameraResolver>[0]["identity"];camera:CameraState})=>({identity:x.identity,camera:x.camera}));
  const s=await createContextSession({...options(),camera:transition,resolveCamera:async x=>{captures.push(structuredClone({...x,signal:undefined}));x.projection.graph.supernodes.length=0;x.layout.supernodePositions.A!.x=999;x.intent.lod=3;return camera(31);}});
  try{const a=accepted(await s.navigate(intent(),camera()));expect(a.context.camera).toEqual(camera(31));expect(a.projection.graph.supernodes).toHaveLength(3);expect(a.context.committedLayout).toEqual(captures[0]!.layout);expect(a.context.intent.lod).toBe(1);expect(captures[0]!.identity).toEqual(a.projection.identity);expect(captures[0]!.projection).toEqual(a.projection);accepted(await s.restore(a.context));accepted(await s.back());expect(captures).toHaveLength(1);expect(transition).toHaveBeenCalledTimes(3);}
  finally{await s.dispose();}
});
it.each(["extra","point-extra","nonfinite","geometry","reject"])("resolver %s cannot start animation or commit",async mode=>{
  const transition=vi.fn(),s=await createContextSession({...options(),camera:transition,resolveCamera:async()=>{const c=camera();if(mode==="reject")throw Error("controlled");if(mode==="extra")Object.assign(c,{extra:true});if(mode==="point-extra")Object.assign(c.position,{extra:true});if(mode==="nonfinite")c.position.x=NaN;if(mode==="geometry")c.up={x:0,y:0,z:0};return c;}});
  try{expect(await s.navigate(intent(),camera())).toEqual({status:"failed",code:"camera-failed"});expect(transition).not.toHaveBeenCalled();expect(s.read()).toMatchObject({committed:null,backDepth:0,resources:{receipts:0,references:0}});}finally{await s.dispose();}
});
it.each(["resolve","reject"])("cancelled resolver late %s cannot animate or replace newer generation",async how=>{
  let resolve!:(c:CameraState)=>void,reject!:(e:Error)=>void,entered=false;
  const delayed=new Promise<CameraState>((a,b)=>{resolve=a;reject=b;}),transition=vi.fn(async(x:{identity:Parameters<CameraResolver>[0]["identity"];camera:CameraState})=>({identity:x.identity,camera:x.camera}));
  const s=await createContextSession({...options(),camera:transition,resolveCamera:async x=>{if(x.generation===1){entered=true;return delayed;}return camera(40);}});
  try{const old=s.navigate(intent(),camera());await vi.waitFor(()=>expect(entered).toBe(true));const next=accepted(await s.navigate(intent(),camera()));if(how==="resolve")resolve(camera(60));else reject(Error("late"));expect(await old).toEqual({status:"cancelled"});expect(transition).toHaveBeenCalledTimes(1);expect(s.read().committed).toEqual(next);}finally{await s.dispose();}
});
it("generation reentry after resolving prevents obsolete animation",async()=>{
  const transition=vi.fn(),s=await createContextSession({...options(),camera:transition,resolveCamera:async()=>camera(30)});
  s.subscribe(state=>{if(state.pending?.stage==="camera")s.cancel();});
  try{expect(await s.navigate(intent(),camera())).toEqual({status:"cancelled"});expect(transition).not.toHaveBeenCalled();}finally{await s.dispose();}
});
