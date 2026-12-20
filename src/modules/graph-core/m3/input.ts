import { GraphDataSchema, M3ProjectionRequestSchema, type GraphData, type M3ProjectionIdentity, type M3ProjectionRequest } from "@/contracts";
import { canonicalJson, compare, freezeJson, normalizeRequest, sha256 } from "./json";
import { fail } from "./errors";

// Internal indices never escape the prepared-source closure.
export function indexGraph(graph: GraphData) {
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  const edges = new Map(graph.edges.map(e => [e.id, e]));
  const communities = new Map(graph.communities.map(c => [c.id, c]));
  const memberships = new Map<string, GraphData["memberships"]>();
  for (const membership of graph.memberships) {
    const list = memberships.get(membership.nodeId) ?? [];
    list.push(membership);
    memberships.set(membership.nodeId, list);
  }
  for (const list of memberships.values()) list.sort((a,b) => compare(a.communityId,b.communityId));
  return { graph, nodes, edges, communities, memberships };
}
export type GraphIndex = ReturnType<typeof indexGraph>;
export function unique(values: readonly string[], path: (string | number)[]): void {
  const seen = new Set<string>();
  values.forEach((value, i) => {
    if (seen.has(value)) fail("duplicate-id", [...path, i]);
    seen.add(value);
  });
}
export function readGraph(raw: unknown): GraphData {
  canonicalJson(raw);
  const parsed = GraphDataSchema.safeParse(raw);
  if (!parsed.success) fail("shape", parsed.error.issues[0]!.path.map(k => typeof k === "number" ? k : String(k)));
  // Zod copies shapes but metadata unknown values require a detached deep copy.
  const graph = structuredClone(parsed.data);
  for (const key of ["nodes", "edges", "communities", "episodes", "evidence"] as const)
    unique(graph[key].map(v => v.id), [key]);
  const keys = new Set<string>();
  graph.nodes.forEach((node,i) => {
    if (keys.has(node.canonicalKey)) fail("duplicate-canonical-key", ["nodes",i,"canonicalKey"]);
    keys.add(node.canonicalKey);
  });
  unique(graph.memberships.map(m => JSON.stringify([m.nodeId,m.communityId,m.snapshotVersion])), ["memberships"]);
  const ix = indexGraph(graph);
  const episodes = new Map(graph.episodes.map(e => [e.id,e]));
  const evidence = new Map(graph.evidence.map(e => [e.id,e]));
  graph.communities.forEach((c,i) => {
    if (c.parentId !== null && !ix.communities.has(c.parentId)) fail("dangling-reference",["communities",i,"parentId"]);
    if (c.snapshotVersion !== graph.communityVersion) fail("membership-version",["communities",i,"snapshotVersion"]);
    if (c.parentId !== null || c.level !== 0 || c.algorithm === "leiden-snapshot")
      fail("unsupported-community",["communities",i]);
  });
  graph.memberships.forEach((m,i) => {
    if (!ix.nodes.has(m.nodeId) || !ix.communities.has(m.communityId)) fail("dangling-reference",["memberships",i]);
    if (m.snapshotVersion !== graph.communityVersion) fail("membership-version",["memberships",i,"snapshotVersion"]);
  });
  graph.edges.forEach((e,i) => {
    if (!ix.nodes.has(e.sourceId) || !ix.nodes.has(e.targetId)) fail("dangling-reference",["edges",i]);
    for (const [from,to] of [["validFrom","validTo"],["txFrom","txTo"]] as const)
      if (e[to] !== null && Date.parse(e[to]) <= Date.parse(e[from])) fail("invalid-interval",["edges",i,to]);
    if (!e.evidenceIds.length || new Set(e.evidenceIds).size !== e.evidenceIds.length)
      fail("invalid-provenance",["edges",i,"evidenceIds"]);
    for (const id of e.evidenceIds) {
      if (!evidence.has(id)) fail("dangling-reference",["edges",i,"evidenceIds"]);
      if (evidence.get(id)!.edgeId !== e.id) fail("invalid-provenance",["edges",i,"evidenceIds"]);
    }
  });
  graph.evidence.forEach((e,i) => {
    const episode = episodes.get(e.episodeId);
    if (!episode || e.nodeId !== null && !ix.nodes.has(e.nodeId) || e.edgeId !== null && !ix.edges.has(e.edgeId))
      fail("dangling-reference",["evidence",i]);
    if (e.edgeId !== null && !ix.edges.get(e.edgeId)!.evidenceIds.includes(e.id))
      fail("invalid-provenance",["evidence",i,"edgeId"]);
    if (e.offsets && !(e.offsets.start < e.offsets.end && e.offsets.end <= episode.rawContent.length))
      fail("invalid-provenance",["evidence",i,"offsets"]);
  });
  // Match content identity's set semantics on our detached copy, after integrity checks.
  for (const edge of graph.edges) edge.evidenceIds.sort(compare);
  return freezeJson(graph);
}

export type RequestContext = {
  ix: GraphIndex; request: M3ProjectionRequest; identity: M3ProjectionIdentity;
};
export async function readRequest(ix: GraphIndex, contentDigest: string, raw: unknown): Promise<RequestContext> {
  canonicalJson(raw);
  const parsed = M3ProjectionRequestSchema.safeParse(raw);
  if (!parsed.success) fail("shape",parsed.error.issues[0]!.path.map(k => typeof k === "number" ? k : String(k)));
  const r = parsed.data;
  if (r.source.contentDigest !== contentDigest) fail("identity-mismatch",["source","contentDigest"]);
  if (r.versions.graphVersion !== ix.graph.graphVersion || r.versions.communityVersion !== ix.graph.communityVersion)
    fail("identity-mismatch",["versions"]);
  // Policy key/digest/layoutVersion are opaque matching data here, NOT a registration attestation.
  // The future 01 adapter must resolve its own trusted immutable policy registry.
  for (const key of ["expandedCommunityIds","excludedNodeIds","excludedEdgeIds","contextLandmarkIds"] as const) {
    unique(r.intent[key],["intent",key]);
    const index = key === "expandedCommunityIds" ? ix.communities : key === "excludedEdgeIds" ? ix.edges : ix.nodes;
    r.intent[key].forEach((id,i) => { if (!index.has(id)) fail("dangling-reference",["intent",key,i]); });
  }
  unique(r.intent.requiredBridges.map(b => b.edgeId),["intent","requiredBridges"]);
  const excluded = new Set(r.intent.excludedNodeIds), excludedEdges = new Set(r.intent.excludedEdgeIds);
  for (const key of ["focusNodeId","selectedNodeId"] as const) {
    const id = r.intent[key];
    if (id !== null && !ix.nodes.has(id)) fail("dangling-reference",["intent",key]);
    if (id !== null && excluded.has(id)) fail("excluded-required",["intent",key]);
  }
  r.intent.contextLandmarkIds.forEach((id,i) => { if (excluded.has(id)) fail("excluded-required",["intent","contextLandmarkIds",i]); });
  r.intent.requiredBridges.forEach((bridge,i) => {
    const edge = ix.edges.get(bridge.edgeId);
    if (!edge || !ix.communities.has(bridge.sourceCommunityId) || !ix.communities.has(bridge.targetCommunityId))
      fail("dangling-reference",["intent","requiredBridges",i]);
    if (bridge.sourceCommunityId === bridge.targetCommunityId ||
        !ix.memberships.get(edge.sourceId)?.some(m => m.communityId === bridge.sourceCommunityId) ||
        !ix.memberships.get(edge.targetId)?.some(m => m.communityId === bridge.targetCommunityId))
      fail("dangling-reference",["intent","requiredBridges",i]);
    if (excludedEdges.has(edge.id) || excluded.has(edge.sourceId) || excluded.has(edge.targetId))
      fail("excluded-required",["intent","requiredBridges",i]);
  });
  const request = freezeJson(normalizeRequest(r)); // Capture before the async digest boundary.
  const requestDigest = await sha256(canonicalJson(request));
  return { ix, request, identity: { source:request.source,versions:request.versions,policy:request.policy,requestDigest } };
}
