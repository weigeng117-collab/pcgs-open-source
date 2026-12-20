import {expect,it} from "vitest";
import {GraphDataSchema,type CameraState,type M3Intent} from "@/contracts";
import {createContextSession,type ContextSession} from "./index";
import examples from "../../../../docs/milestones/M3-contract/EXAMPLES.json";

it("C06 gap: camera hook has no candidate geometry and cannot resolve a different valid target",async()=>{
  const camera:CameraState={position:{x:0,y:0,z:20},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}};
  const intent:M3Intent={selectedNodeId:null,focusNodeId:null,expandedCommunityIds:[],lod:1,excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[],contextLandmarkIds:[],budget:{device:"desktop",entities:180,drawnEdges:360,witnessEdges:360,labels:80}};
  let called=false,keys:string[]=[],pendingKeys:string[]=[],committedAtHook:unknown="not-called";
  const s:ContextSession=await createContextSession({graph:GraphDataSchema.parse(structuredClone(examples.fixtures.F3)),policyKey:"test",policies:[{key:"test",layoutVersion:1,config:{coordinate:{sourceId:"F3",seed:"seed",context:"m3",spawnRadius:.2,anchorRadius:10},local:{backendRevision:"m2-c02-7c8ec53",maxTicks:100,maxMs:2000,sliceMs:1,alphaDecay:.06},anchorRevision:"membership-v1"}}],camera:async input=>{
    called=true;
    keys=Object.keys(input).sort();committedAtHook=s.read().committed;
    pendingKeys=Object.keys(s.read().pending!).sort();
    return {identity:input.identity,camera:{...input.camera,position:{...input.camera.position,z:21}}};
  }});
  try{expect(await s.navigate(intent,camera)).toEqual({status:"failed",code:"camera-failed"});expect(called).toBe(true);expect(keys).toEqual(["camera","generation","identity","progress","signal"]);expect(pendingKeys).toEqual(["generation","identity","previewCamera","stage"]);expect(committedAtHook).toBeNull();expect(s.read().committed).toBeNull();expect(s.read().resources.receipts).toBe(0);}
  finally{await s.dispose();}
});
