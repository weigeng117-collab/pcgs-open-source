import {expect,it} from "vitest";
import {GraphDataSchema,type CameraState,type M3Intent} from "@/contracts";
import {createContextSession,type Outcome,type SessionOptions} from "./index";
import examples from "../../../../docs/milestones/M3-contract/EXAMPLES.json";

const camera=(z=20):CameraState=>({position:{x:0,y:0,z},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}});
const intent=():M3Intent=>({selectedNodeId:null,focusNodeId:null,expandedCommunityIds:[],lod:1,excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[],contextLandmarkIds:[],budget:{device:"desktop",entities:180,drawnEdges:360,witnessEdges:360,labels:80}});
const options=():SessionOptions=>({graph:GraphDataSchema.parse(structuredClone(examples.fixtures.F3)),policyKey:"test",policies:[{key:"test",layoutVersion:1,config:{coordinate:{sourceId:"F3",seed:"seed",context:"m3",spawnRadius:.2,anchorRadius:10},local:{backendRevision:"m2-c02-7c8ec53",maxTicks:100,maxMs:2000,sliceMs:1,alphaDecay:.06},anchorRevision:"membership-v1"}}]});
function accepted(out:Outcome){expect(out.status).toBe("committed");if(out.status!=="committed")throw Error(JSON.stringify(out));return out.frame;}

it.each(["invalid-input","camera-failed"] as const)("published %s outcome survives cancel/new navigate/dispose reentry",async code=>{
  for(const action of ["cancel","navigate","dispose"] as const){
    let failCamera=false;
    const s=await createContextSession({...options(),camera:async x=>{if(failCamera){failCamera=false;throw Error("controlled camera failure");}return {identity:x.identity,camera:x.camera};}});
    try{
      const baseline=accepted(await s.navigate(intent(),camera()));
      let next:Promise<Outcome>|undefined,cleanup:Promise<void>|undefined,notifications=0;
      s.subscribe(state=>{if(state.error){notifications++;if(action==="cancel")s.cancel();else if(action==="dispose")cleanup=s.dispose();else next=s.navigate(intent(),camera(30));}});
      const bad=camera(25);if(code==="invalid-input")bad.up={x:0,y:0,z:0};else failCamera=true;
      expect(await s.navigate(intent(),bad)).toEqual({status:"failed",code});
      expect(notifications).toBe(1);
      if(action==="navigate"){
        expect(next).toBeDefined();const newer=accepted(await next!);
        expect(newer.context.camera).toEqual(camera(30));
        expect(s.read()).toMatchObject({committed:newer,backDepth:1,pending:null,error:null});
        expect(accepted(await s.back()).context).toEqual(baseline.context);
      }else if(action==="dispose"){
        expect(cleanup).toBeDefined();await cleanup;
        expect(s.read()).toMatchObject({disposed:true,committed:null,backDepth:0,pending:null,error:null,resources:{receipts:0,references:0,jobs:0}});
      }else expect(s.read()).toMatchObject({committed:baseline,backDepth:0,pending:null,error:null,resources:{references:1,receipts:1}});
    }finally{await s.dispose();}
  }
});

it("old failed promise cannot borrow a different failure from a reentrant request",async()=>{
  const s=await createContextSession({...options(),camera:async()=>{throw Error("controlled failure");}});let newer:Promise<Outcome>|undefined;
  s.subscribe(state=>{if(state.error==="camera-failed"&&!newer){
    // This cyclic input fails synchronously in dispatch, before the old emit returns.
    const cyclic=camera();Object.assign(cyclic,{cycle:cyclic});
    newer=Promise.resolve({status:"cancelled"});newer=s.navigate(intent(),cyclic);
  }});
  try{expect(await s.navigate(intent(),camera())).toEqual({status:"failed",code:"camera-failed"});expect(await newer).toEqual({status:"failed",code:"invalid-input"});expect(s.read()).toMatchObject({generation:2,error:"invalid-input",committed:null,pending:null});}
  finally{await s.dispose();}
});

it.each(["camera","position","target","up"] as const)("extra field at %s is explicitly rejected before any candidate or history publication",async at=>{
  const s=await createContextSession(options());
  try{
    const baseline=accepted(await s.navigate(intent(),camera()));
    const bad=camera(30);Object.assign(at==="camera"?bad:bad[at],{extra:{nested:["must not be stripped"]}});
    let stages=0;s.subscribe(state=>{if(state.pending)stages++;});
    expect(await s.navigate(intent(),bad)).toEqual({status:"failed",code:"invalid-input"});
    const saved=structuredClone(baseline.context);saved.camera=bad;
    expect(await s.restore(saved)).toEqual({status:"failed",code:"invalid-input"});
    expect(stages).toBe(0);
    expect(s.read()).toMatchObject({committed:baseline,backDepth:0,pending:null,resources:{references:1,receipts:1}});
    expect(Object.hasOwn(at==="camera"?bad:bad[at],"extra")).toBe(true);
    expect(accepted(await s.restore(baseline.context)).context).toEqual(baseline.context);
    expect(accepted(await s.back()).context).toEqual(baseline.context);
  }finally{await s.dispose();}
});

it("valid full context remains lossless through navigate, restore and Back",async()=>{
  const s=await createContextSession(options());
  try{
    const i=intent();i.lod=2;i.budget={device:"mobile",entities:50,drawnEdges:60,witnessEdges:70,labels:8};
    const c:CameraState={position:{x:3,y:4,z:25},target:{x:1,y:2,z:3},up:{x:0,y:1,z:0}};
    const first=accepted(await s.navigate(i,c));expect(first.context.intent).toEqual(i);expect(first.context.camera).toEqual(c);
    const second=accepted(await s.navigate(intent(),camera(35)));
    const restored=accepted(await s.restore(first.context));expect(restored.context).toEqual(first.context);
    expect(accepted(await s.back()).context).toEqual(second.context);
    expect(accepted(await s.back()).context).toEqual(first.context);
    expect(await s.back()).toEqual({status:"no-op"});expect(s.read().backDepth).toBe(0);
  }finally{await s.dispose();}
});
