import type { M3DisplayRef, M3ProjectionResult, M3ProjectionSuccess, M3SummaryEdge, M3VisibleReason, SuperNode } from "@/contracts";
import { canonicalJson, compare } from "./json";
import type { RequestContext } from "./input";

export const refKey = (ref: M3DisplayRef): string => JSON.stringify([ref.kind,ref.id]);
export const summaryKey = (source: M3DisplayRef, target: M3DisplayRef, relation: string): string =>
  JSON.stringify([source.kind,source.id,target.kind,target.id,relation]);

/** Shared deterministic candidate facts; no budget truncation or graph mutation here. */
export function candidates(ctx: RequestContext) {
  const { ix, request: { intent } } = ctx;
  const excluded = new Set(intent.excludedNodeIds), expanded = new Set(intent.expandedCommunityIds);
  const reasons = new Map<string,M3VisibleReason[]>();
  function add(id: string, reason: M3VisibleReason) {
    const values = reasons.get(id) ?? [];
    values.push(reason); reasons.set(id,values);
  }
  if (intent.focusNodeId !== null) add(intent.focusNodeId,{kind:"focus"});
  if (intent.selectedNodeId !== null) add(intent.selectedNodeId,{kind:"selection"});
  for (const id of intent.contextLandmarkIds) add(id,{kind:"context-landmark"});
  for (const bridge of intent.requiredBridges) {
    const edge = ix.edges.get(bridge.edgeId)!;
    for (const id of new Set([edge.sourceId,edge.targetId])) add(id,{kind:"required-bridge",edgeId:edge.id});
  }
  const mandatory = new Set(reasons.keys());
  const members = new Map<string,string[]>();
  for (const m of ix.graph.memberships) {
    if (excluded.has(m.nodeId)) continue;
    const values = members.get(m.communityId) ?? [];
    values.push(m.nodeId); members.set(m.communityId,values);
    if (expanded.has(m.communityId)) add(m.nodeId,{kind:"expanded",communityId:m.communityId});
  }
  for (const values of reasons.values()) values.sort((a,b) => compare(canonicalJson(a),canonicalJson(b)));
  const supernodes: SuperNode[] = [];
  for (const community of ix.graph.communities) {
    if (expanded.has(community.id)) continue;
    const ids = members.get(community.id);
    if (!ids?.length) continue;
    supernodes.push({id:community.id,communityId:community.id,title:community.name,memberCount:ids.length,
      importance:ids.reduce((max,id) => Math.max(max,ix.nodes.get(id)!.importance),0)});
  }
  supernodes.sort((a,b) => b.importance-a.importance || compare(a.id,b.id));
  const optionalNodes = [...reasons.keys()].filter(id => !mandatory.has(id))
    .sort((a,b) => ix.nodes.get(b)!.importance-ix.nodes.get(a)!.importance || compare(a,b));
  const mandatoryLabels = [...new Set([intent.focusNodeId,intent.selectedNodeId].filter((id): id is string => id !== null))].sort(compare);
  const required = {entities:mandatory.size,drawnEdges:intent.requiredBridges.length,witnessEdges:0,labels:mandatoryLabels.length};
  return { reasons,mandatory,optionalNodes,supernodes,mandatoryLabels,required };
}

export function assemble(ctx: RequestContext): Exclude<M3ProjectionResult,{status:"invalid-input"}> {
  const {ix,request:{intent},identity} = ctx;
  const facts = candidates(ctx), cap = intent.budget;
  if ((["entities","drawnEdges","witnessEdges","labels"] as const).some(k => facts.required[k] > cap[k]))
    return structuredClone({status:"budget-conflict",identity,capacity:cap,required:facts.required});
  const nodeIds = new Set(facts.mandatory);
  const supernodes: SuperNode[] = [];
  for (const node of facts.supernodes) if (nodeIds.size+supernodes.length < cap.entities) supernodes.push(node);
  for (const id of facts.optionalNodes) if (nodeIds.size+supernodes.length < cap.entities) nodeIds.add(id);
  const omitted = {nodes:facts.reasons.size-nodeIds.size,supernodes:facts.supernodes.length-supernodes.length,drawnEdges:0,labels:0};
  const requiredEdges = new Set(intent.requiredBridges.map(b => b.edgeId));
  const edges = intent.requiredBridges.map(b => ix.edges.get(b.edgeId)!);
  const excluded = new Set(intent.excludedNodeIds), excludedEdges = new Set(intent.excludedEdgeIds);
  const eligible = ix.graph.edges.filter(e => !excluded.has(e.sourceId) && !excluded.has(e.targetId) && !excludedEdges.has(e.id));
  const optionalEdges = eligible.filter(e => nodeIds.has(e.sourceId) && nodeIds.has(e.targetId) && !requiredEdges.has(e.id))
    .sort((a,b) => b.weight-a.weight || compare(a.id,b.id));
  for (const edge of optionalEdges) {
    if (edges.length < cap.drawnEdges) edges.push(edge);
    else omitted.drawnEdges++;
  }
  const shownCommunities = new Set(supernodes.map(n => n.communityId));
  function endpoint(id: string): {ref:M3DisplayRef; membership:M3SummaryEdge["witnesses"][number]["sourceMembership"]} | null {
    if (nodeIds.has(id)) return {ref:{kind:"node",id},membership:null};
    const m = ix.memberships.get(id)?.find(m => shownCommunities.has(m.communityId));
    return m ? {ref:{kind:"supernode",id:m.communityId},membership:{nodeId:id,communityId:m.communityId,snapshotVersion:m.snapshotVersion}} : null;
  }
  const groups = new Map<string,M3SummaryEdge>();
  for (const edge of eligible) {
    if (nodeIds.has(edge.sourceId) && nodeIds.has(edge.targetId)) continue;
    const source = endpoint(edge.sourceId), target = endpoint(edge.targetId);
    if (!source || !target || refKey(source.ref) === refKey(target.ref)) continue;
    const id = summaryKey(source.ref,target.ref,edge.relationType);
    const summary = groups.get(id) ?? {id,kind:"summary",source:source.ref,target:target.ref,relationType:edge.relationType,witnesses:[]};
    summary.witnesses.push({edgeId:edge.id,sourceMembership:source.membership,targetMembership:target.membership});
    groups.set(id,summary);
  }
  const summaries: M3SummaryEdge[] = [];
  const witnessIds = new Set<string>();
  for (const group of [...groups.values()].sort((a,b) => compare(a.id,b.id))) {
    group.witnesses.sort((a,b) => compare(a.edgeId,b.edgeId));
    if (edges.length+summaries.length < cap.drawnEdges && witnessIds.size+group.witnesses.length <= cap.witnessEdges) {
      summaries.push(group);
      group.witnesses.forEach(w => witnessIds.add(w.edgeId));
    } else omitted.drawnEdges++;
  }
  const labels: M3DisplayRef[] = facts.mandatoryLabels.map(id => ({kind:"node",id}));
  const mandatoryLabelSet = new Set(labels.map(refKey));
  const labelCandidates = [
    ...[...nodeIds].map(id => ({ref:{kind:"node" as const,id},importance:ix.nodes.get(id)!.importance})),
    ...supernodes.map(n => ({ref:{kind:"supernode" as const,id:n.id},importance:n.importance})),
  ].filter(v => !mandatoryLabelSet.has(refKey(v.ref)))
    .sort((a,b) => b.importance-a.importance || compare(a.ref.kind,b.ref.kind) || compare(a.ref.id,b.ref.id));
  for (const candidate of labelCandidates) {
    if (labels.length < cap.labels) labels.push(candidate.ref);
    else omitted.labels++;
  }
  const sortedIds = [...nodeIds].sort(compare);
  const result: M3ProjectionSuccess = {
    status:"success",identity,intent,
    graph:{...identity.versions,focusNodeId:intent.focusNodeId,lod:intent.lod,
      nodes:sortedIds.map(id => ix.nodes.get(id)!),edges:edges.sort((a,b) => compare(a.id,b.id)),
      supernodes:supernodes.sort((a,b) => compare(a.id,b.id)),
      bridges:intent.requiredBridges.map(b => ({...b,score:ix.edges.get(b.edgeId)!.weight}))},
    nodeReasons:sortedIds.map(nodeId => ({nodeId,reasons:facts.reasons.get(nodeId)!})),
    summaries,witnessEdges:[...witnessIds].sort(compare).map(id => ix.edges.get(id)!),
    labelTargets:labels,omittedByBudget:omitted,
  };
  return structuredClone(result);
}
