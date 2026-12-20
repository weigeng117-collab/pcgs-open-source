import type { VisibleGraph } from "@/contracts";
import { generateMockGraph } from "@/modules/data-retrieval/mock-graph";
import { createSnapshot, type FoundationPolicy } from "@/modules/layout/basic/foundation";

export function fixture(sample: number, mobile: boolean) {
  const seed = `m2-local-${sample}`;
  const stored = generateMockGraph(1000, seed);
  const root = stored.nodes[sample === 0 ? 7 : 15]!;
  const children = stored.edges.filter(e => e.sourceId === root.id && !stored.nodes.find(n => n.id === e.targetId)!.pinned).slice(0,12).map(e => e.targetId);
  if (children.length !== 12) throw new Error("样本没有十二个真实可动邻居");
  const addedId = children[11]!;
  const selected = new Set([root.id,...children]);
  const cap = mobile ? 120 : 180;
  for (const n of stored.nodes) { if (selected.size >= cap) break; selected.add(n.id); }
  const nodes = stored.nodes.filter(n => selected.has(n.id)).map(n => ({...n,title:`测试节点 ${stored.nodes.indexOf(n)}`,summary:"合成验证数据，不含个人信息。"}));
  const full: VisibleGraph = {graphVersion:stored.graphVersion,communityVersion:stored.communityVersion,layoutVersion:1,focusNodeId:null,lod:1,nodes,edges:stored.edges.filter(e => selected.has(e.sourceId) && selected.has(e.targetId)),supernodes:[],bridges:[]};
  const initial: VisibleGraph = {...full,nodes:nodes.filter(n => n.id !== addedId),edges:full.edges.filter(e => e.sourceId !== addedId && e.targetId !== addedId)};
  const policy: FoundationPolicy = {sourceId:"local-generator-1000",seed,context:"explicit-lab-v1",previousTrust:"caller-attested",spawnRadius:0.8,anchorRadius:12};
  const baseline = createSnapshot(initial,null,policy,"2026-09-09T00:00:00.000Z");
  const landmarks = initial.nodes.filter(n => !children.includes(n.id)).map(n => n.id);
  return {stored:stored.nodes.length,full,initial,baseline,policy,activeIds:children,boundaryIds:[root.id],addedId,landmarks,cap};
}
