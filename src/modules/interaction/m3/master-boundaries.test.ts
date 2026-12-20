import {expect,it} from "vitest";
import {createContextSession,type SessionOptions} from "./index";
import {GraphDataSchema,type CameraState,type M3Intent} from "@/contracts";
import examples from "../../../../docs/milestones/M3-contract/EXAMPLES.json";

const camera=():CameraState=>({position:{x:0,y:0,z:20},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}});
const intent=():M3Intent=>({selectedNodeId:null,focusNodeId:null,expandedCommunityIds:[],lod:1,excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[],contextLandmarkIds:[],budget:{device:"desktop",entities:180,drawnEdges:360,witnessEdges:360,labels:80}});
const options=():SessionOptions=>({graph:GraphDataSchema.parse(structuredClone(examples.fixtures.F3)),policyKey:"test",policies:[{key:"test",layoutVersion:1,config:{coordinate:{sourceId:"F3",seed:"seed",context:"m3",spawnRadius:.2,anchorRadius:10},local:{backendRevision:"m2-c02-7c8ec53",maxTicks:100,maxMs:2000,sliceMs:1,alphaDecay:.06},anchorRevision:"membership-v1"}}]});

it("MASTER: synchronous error observer cannot erase the returned failure code",async()=>{
  const s=await createContextSession(options());
  s.subscribe(state=>{if(state.error)s.cancel();});
  try {const bad=camera();bad.up={x:0,y:0,z:0};expect(await s.navigate(intent(),bad)).toEqual({status:"failed",code:"invalid-input"});}
  finally {await s.dispose();}
});

it("MASTER: every published context is restorable or lossy camera input is rejected before commit",async()=>{
  const s=await createContextSession(options());
  try {
    const c=camera();Object.assign(c,{extra:"not part of CameraState"});
    const out=await s.navigate(intent(),c);
    if(out.status==="failed"){expect(out.code).toBe("invalid-input");expect(s.read().committed).toBeNull();return;}
    expect(out.status).toBe("committed");if(out.status!=="committed")return;
    expect((await s.restore(out.frame.context)).status).toBe("committed");
  } finally {await s.dispose();}
});
