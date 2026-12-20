import {describe,it,expect} from 'vitest';
import {OverviewSchema,M3BudgetSchema} from '@/contracts';
import {generateMockGraph} from '@/modules/data-retrieval/mock-graph';
import {prepareOverview} from './index';
describe('Overview v1 independent identity and scale',()=>{
 for(const size of [1000,5000,10000] as const)it(`${size} canonical identities, deterministic coordinates and honest budgets`,async()=>{
  const graph=generateMockGraph(size,'overview-test'),source=await prepareOverview(graph,'benchmark','benchmark-test'),p=source.project(null,null,1000,1);
  expect(p.total).toBe(size);expect(p.nodes).toHaveLength(1000);expect(p.omitted).toBe(size-1000);expect(new Set(p.nodes.map(n=>n.id)).size).toBe(1000);expect(p.nodes.every(n=>graph.nodes.some(g=>g.id===n.id))).toBe(true);
  const q=source.project(null,'community-english',1000,2);expect(q.nodes.every(n=>graph.memberships.some(m=>m.nodeId===n.id&&m.communityId==='community-english'))).toBe(true);
  expect(OverviewSchema.safeParse({...p,nodes:[...p.nodes,p.nodes[0]]}).success).toBe(false);expect(OverviewSchema.safeParse({...p,versions:{...p.versions,projection:2}}).success).toBe(false);
  expect(M3BudgetSchema.safeParse({device:'mobile',entities:1000,drawnEdges:100,witnessEdges:100,labels:10}).success).toBe(false);
 });
});

it('protects canonical selection through filtering and rejects stale source handoff',async()=>{
 const {createContextSession}=await import('@/modules/interaction/m3');
 const graph=generateMockGraph(1000,'overview-handoff'),overview=await prepareOverview(graph,'benchmark','handoff');
 const session=await createContextSession({graph,policyKey:'test-overview',policies:[{key:'test-overview',layoutVersion:1,config:{coordinate:overview.coordinate,local:{backendRevision:'m2-c02-7c8ec53',maxTicks:600,maxMs:10000,sliceMs:8,alphaDecay:.06},anchorRevision:'membership-v1'}}]});
 const result=await session.navigate({selectedNodeId:'node-english',focusNodeId:'node-english',expandedCommunityIds:[],lod:2,excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[],contextLandmarkIds:['node-english'],budget:{device:'mobile',entities:120,drawnEdges:180,witnessEdges:180,labels:35}},{position:{x:0,y:0,z:100},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}});
 expect(result.status).toBe('committed');if(result.status!=='committed')throw Error('navigation failed');
 const near=overview.project(result.frame,null,1000,1,new Map(),3),far=overview.project(result.frame,null,1000,2,new Map(),1);
 expect(near.nodes.length).toBeGreaterThan(far.nodes.length);expect(new Set(near.nodes.map(n=>n.id)).size).toBe(near.nodes.length);
 const filtered=overview.project(result.frame,'community-finance',1000,3);expect(filtered.protectedIds).toContain('node-english');expect(filtered.nodes.filter(n=>n.id==='node-english')).toHaveLength(1);
 for(const [id,point] of Object.entries(result.frame.context.committedLayout.canonical.positions))expect(point).toEqual(overview.layout.positions[id]);
 expect(near.nodes.filter(n=>n.layer==='focus').map(n=>n.id).sort()).toEqual([...near.protectedIds].sort());
 const excluded=structuredClone(result.frame);const background=near.nodes.find(n=>!near.protectedIds.includes(n.id))!.id;excluded.context.intent.excludedNodeIds=[background];expect(overview.project(excluded,null,1000,5).nodes.some(n=>n.id===background)).toBe(false);excluded.context.intent.excludedNodeIds=['node-english'];expect(()=>overview.project(excluded,null,1000,6)).toThrow('保护节点与排除条件冲突');
 const next=await session.navigate({...result.frame.context.intent,selectedNodeId:'node-sea-english',focusNodeId:'node-sea-english',contextLandmarkIds:['node-english','node-sea-english']},result.frame.context.camera);
 expect(next.status).toBe('committed');if(next.status==='committed'){for(const [id,point] of Object.entries(next.frame.context.committedLayout.canonical.positions))expect(point).toEqual(overview.layout.positions[id]);expect(next.frame.context.committedLayout.motion).toEqual({mode:'static',reason:'no-active',localSize:0});}
 expect((await session.back()).status).toBe('committed');
 const stale=structuredClone(result.frame);stale.projection.identity.versions.graphVersion++;expect(()=>overview.project(stale,null,1000,4)).toThrow('版本');
 await session.dispose();
});
