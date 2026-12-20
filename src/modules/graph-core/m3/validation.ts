import { M3ProjectionResultSchema, type M3ProjectionResult, type M3ProjectionSuccess, type M3DisplayRef } from "@/contracts";
import { canonicalJson } from "./json";
import { fail, issuesFrom, type ValidationResult } from "./errors";
import { unique, type RequestContext } from "./input";
import { assemble, candidates, refKey, summaryKey } from "./projection";

function equal(a: unknown,b: unknown,path:(string|number)[],code:"shape"|"identity-mismatch"|"dangling-reference" = "shape") {
  if (canonicalJson(a) !== canonicalJson(b)) fail(code,path);
}

/** Reference checks operate on the supplied result, not on a producer's success flag. */
function references(ctx: RequestContext, result: M3ProjectionSuccess) {
  const {ix,request:{intent}} = ctx;
  const graph = result.graph, facts = candidates(ctx);
  for (const key of ["nodes","edges","supernodes"] as const) unique(graph[key].map(n => n.id),["graph",key]);
  unique(graph.bridges.map(b => b.edgeId),["graph","bridges"]);
  unique(result.nodeReasons.map(r => r.nodeId),["nodeReasons"]);
  unique(result.summaries.map(s => s.id),["summaries"]);
  unique(result.witnessEdges.map(e => e.id),["witnessEdges"]);
  unique(result.labelTargets.map(refKey),["labelTargets"]);
  equal(result.intent,intent,["intent"],"identity-mismatch");
  for (const key of ["graphVersion","communityVersion","layoutVersion"] as const)
    equal(graph[key],ctx.identity.versions[key],["graph",key],"identity-mismatch");
  equal(graph.focusNodeId,intent.focusNodeId,["graph","focusNodeId"]);
  equal(graph.lod,intent.lod,["graph","lod"]);
  const nodes = new Set(graph.nodes.map(n => n.id)), supers = new Map(graph.supernodes.map(n => [n.id,n]));
  const edgeIds = new Set(graph.edges.map(e => e.id));
  const sourceSupers = new Map(facts.supernodes.map(n => [n.id,n]));
  const excludedNodes = new Set(intent.excludedNodeIds), excludedEdges = new Set(intent.excludedEdgeIds);
  graph.nodes.forEach((node,i) => {
    if (!ix.nodes.has(node.id)) fail("dangling-reference",["graph","nodes",i]);
    equal(node,ix.nodes.get(node.id),["graph","nodes",i]);
    if (excludedNodes.has(node.id) || !facts.reasons.has(node.id)) fail("shape",["graph","nodes",i]);
  });
  graph.supernodes.forEach((node,i) => {
    if (!sourceSupers.has(node.id)) fail("dangling-reference",["graph","supernodes",i]);
    equal(node,sourceSupers.get(node.id),["graph","supernodes",i]);
  });
  equal([...result.nodeReasons.map(r => r.nodeId)].sort(),[...nodes].sort(),["nodeReasons"]);
  result.nodeReasons.forEach((row,i) => {
    unique(row.reasons.map(canonicalJson),["nodeReasons",i,"reasons"]);
    equal(row.reasons,facts.reasons.get(row.nodeId),["nodeReasons",i,"reasons"]);
  });
  function original(edge: M3ProjectionSuccess["witnessEdges"][number], path:(string|number)[]) {
    if (!ix.edges.has(edge.id)) fail("dangling-reference",path);
    equal(edge,ix.edges.get(edge.id),path);
    if (excludedEdges.has(edge.id) || excludedNodes.has(edge.sourceId) || excludedNodes.has(edge.targetId)) fail("shape",path);
  }
  graph.edges.forEach((edge,i) => {
    original(edge,["graph","edges",i]);
    if (!nodes.has(edge.sourceId) || !nodes.has(edge.targetId)) fail("dangling-reference",["graph","edges",i]);
  });
  const bridgeExpected = intent.requiredBridges.map(b => ({...b,score:ix.edges.get(b.edgeId)!.weight}));
  equal(graph.bridges,bridgeExpected,["graph","bridges"]);
  const witnessEdges = new Map(result.witnessEdges.map(e => [e.id,e]));
  result.witnessEdges.forEach((e,i) => original(e,["witnessEdges",i]));
  const seen = new Set<string>();
  function displayExists(ref:M3DisplayRef,path:(string|number)[]) {
    if (!(ref.kind === "node" ? nodes.has(ref.id) : supers.has(ref.id))) fail("dangling-reference",path);
  }
  result.summaries.forEach((summary,i) => {
    displayExists(summary.source,["summaries",i,"source"]);
    displayExists(summary.target,["summaries",i,"target"]);
    if (summary.source.kind === "node" && summary.target.kind === "node" || refKey(summary.source) === refKey(summary.target))
      fail("shape",["summaries",i]);
    equal(summary.id,summaryKey(summary.source,summary.target,summary.relationType),["summaries",i,"id"]);
    summary.witnesses.forEach((w,j) => {
      const p = ["summaries",i,"witnesses",j];
      const edge = witnessEdges.get(w.edgeId);
      if (!edge) fail("dangling-reference",p);
      if (seen.has(w.edgeId) || edgeIds.has(w.edgeId)) fail("duplicate-id",p);
      seen.add(w.edgeId);
      equal(summary.relationType,edge.relationType,p);
      for (const side of ["source","target"] as const) {
        const ref = summary[side], nodeId = side === "source" ? edge.sourceId : edge.targetId;
        const mapping = side === "source" ? w.sourceMembership : w.targetMembership;
        if (ref.kind === "node") {
          if (mapping !== null || ref.id !== nodeId) fail("dangling-reference",p);
        } else {
          const community = supers.get(ref.id)!.communityId;
          if (nodes.has(nodeId) || !mapping || mapping.nodeId !== nodeId || mapping.communityId !== community ||
              mapping.snapshotVersion !== ix.graph.communityVersion ||
              !ix.memberships.get(nodeId)?.some(m => m.communityId === community && m.snapshotVersion === mapping.snapshotVersion))
            fail("dangling-reference",p);
        }
      }
    });
  });
  equal([...seen].sort(),[...witnessEdges.keys()].sort(),["witnessEdges"]);
  result.labelTargets.forEach((ref,i) => displayExists(ref,["labelTargets",i]));
  for (const id of facts.mandatory) if (!nodes.has(id)) fail("shape",["graph","nodes"]);
  for (const bridge of intent.requiredBridges) if (!edgeIds.has(bridge.edgeId)) fail("shape",["graph","edges"]);
  for (const id of facts.mandatoryLabels)
    if (!result.labelTargets.some(ref => ref.kind === "node" && ref.id === id)) fail("shape",["labelTargets"]);
  const count = {entities:graph.nodes.length+graph.supernodes.length,drawnEdges:graph.edges.length+result.summaries.length,
    witnessEdges:result.witnessEdges.length,labels:result.labelTargets.length};
  for (const key of ["entities","drawnEdges","witnessEdges","labels"] as const)
    if (count[key] > intent.budget[key]) fail("shape",["intent","budget",key]);
}

export function validateWithContext(ctx: RequestContext, raw: unknown, planned?: M3ProjectionResult): ValidationResult {
  try {
    canonicalJson(raw);
    const parsed = M3ProjectionResultSchema.safeParse(raw);
    if (!parsed.success) fail("shape",[]);
    const value = parsed.data;
    // Legacy nested shapes may strip fields; M3 may not silently admit canonical pollution.
    equal(raw,value,[]);
    if (value.status === "invalid-input") fail("shape",["status"]); // A valid request cannot claim invalid data.
    equal(value.identity,ctx.identity,["identity"],"identity-mismatch");
    if (value.status === "success") references(ctx,value);
    else {
      const facts = candidates(ctx);
      equal(value.capacity,ctx.request.intent.budget,["capacity"]);
      equal(value.required,facts.required,["required"]);
      if (!(["entities","drawnEdges","witnessEdges","labels"] as const).some(k => value.required[k] > value.capacity[k]))
        fail("shape",["required"]);
    }
    // Reconcile deterministic allocation, ordering and ALL omission counters, after independent R3/R4 checks.
    equal(value,planned ?? assemble(ctx),[]);
    return {ok:true};
  } catch (error) { return {ok:false,issues:issuesFrom(error)}; }
}
