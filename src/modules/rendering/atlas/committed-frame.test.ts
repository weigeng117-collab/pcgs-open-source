import {expect,it} from 'vitest';
import {GraphDataSchema,type M3Intent} from '@/contracts';
import {createContextSession,type SessionState} from '@/modules/interaction/m3';
import examples from '../../../../docs/milestones/M3-contract/EXAMPLES.json';
import {createFrameRetainer} from './committed-frame';
import {initialCamera} from './data';

it('retains renderer structure through real session progress without changing snapshot isolation',async()=>{
  const retain=createFrameRetainer(),notifications:SessionState[]=[],raw:SessionState[]=[];
  const session=await createContextSession({graph:GraphDataSchema.parse(examples.fixtures.F3),policyKey:'test',policies:[{key:'test',layoutVersion:1,config:{coordinate:{sourceId:'F3',seed:'seed',context:'m3',spawnRadius:.2,anchorRadius:10},local:{backendRevision:'m2-c02-7c8ec53',maxTicks:100,maxMs:2000,sliceMs:1,alphaDecay:.06},anchorRevision:'membership-v1'}}],camera:async input=>{
    for(let i=0;i<12;i++)expect(input.progress(input.identity,input.camera)).toBe(true);
    return {identity:input.identity,camera:input.camera};
  }});
  const intent:M3Intent={selectedNodeId:null,focusNodeId:null,expandedCommunityIds:[],lod:1,excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[],contextLandmarkIds:[],budget:{device:'desktop',entities:180,drawnEdges:360,witnessEdges:360,labels:80}};
  session.subscribe(state=>{raw.push(state);notifications.push(retain(state));});
  try{
    expect((await session.navigate(intent,initialCamera)).status).toBe('committed');
    const first=notifications.at(-1)!.committed;notifications.length=0;raw.length=0;
    expect((await session.navigate(intent,initialCamera)).status).toBe('committed');
    const previews=notifications.filter(n=>n.pending?.previewCamera);
    expect(previews).toHaveLength(12);
    for(const preview of previews)expect(preview.committed).toBe(first);
    expect(new Set(raw.filter(n=>n.pending?.previewCamera).map(n=>n.committed)).size).toBe(12);
    expect(notifications.at(-1)!.committed).not.toBe(first);
    const isolated=session.read();isolated.committed!.context.camera.position.x=9876;
    expect(session.read().committed!.context.camera.position.x).not.toBe(9876);
    const another=createFrameRetainer();expect(another(isolated).committed).toBe(isolated.committed);
  }finally{await session.dispose();}
});
