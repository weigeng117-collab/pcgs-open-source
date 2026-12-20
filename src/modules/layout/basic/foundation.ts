import {
  IsoDateTimeSchema, LayoutSnapshotSchema, VisibleGraphSchema,
  type LayoutEngine, type LayoutPoint, type LayoutSnapshot, type VisibleGraph,
} from "@/contracts";

/** Private policy, not a public contract or inferred community membership. */
export type FoundationPolicy = {
  sourceId: string;
  seed: string;
  context: string;
  previousTrust: "unknown" | "caller-attested";
  spawnRadius: number;
  anchorRadius: number;
  placement?: "global-anchor-v1";
  nodeAnchors?: Readonly<Record<string, readonly string[]>>;
};

function checkPolicy(policy: FoundationPolicy): void {
  if (!policy || typeof policy !== "object") throw new Error("空间策略配置不合法");
  if (typeof policy.sourceId !== "string" || !policy.sourceId.length || typeof policy.seed !== "string" || !policy.seed.length || typeof policy.context !== "string" || !policy.context.length)
    throw new Error("sourceId/seed/context 必须为非空字符串");
  if (policy.previousTrust !== "unknown" && policy.previousTrust !== "caller-attested") throw new Error("历史来源信任策略不合法");
  if(policy.placement!==undefined&&policy.placement!=="global-anchor-v1")throw new Error("未知坐标放置策略");
  for (const value of [policy.spawnRadius, policy.anchorRadius])
    if (!Number.isFinite(value) || value <= 0 || value > 1e6) throw new Error("空间半径必须在 (0, 1000000] 内");
  if (policy.nodeAnchors !== undefined && (policy.nodeAnchors === null || typeof policy.nodeAnchors !== "object" || Array.isArray(policy.nodeAnchors)))
    throw new Error("anchor 配置不合法");
  for (const [id, keys] of Object.entries(policy.nodeAnchors ?? {}))
    if (!id.length || !Array.isArray(keys) || keys.some(key => typeof key !== "string" || !key.length))
      throw new Error("anchor 配置不合法");
}

export function validateGraph(graph: VisibleGraph): void {
  if (!VisibleGraphSchema.safeParse(graph).success) throw new Error("图输入不合法");
  if (graph.supernodes.length) throw new Error("坐标基础不支持 supernodes");
  const ids = new Set(graph.nodes.map(n => n.id));
  if (ids.size !== graph.nodes.length) throw new Error("节点 ID 重复");
  const edges = new Set(graph.edges.map(e => e.id));
  if (edges.size !== graph.edges.length) throw new Error("边 ID 重复");
  if (graph.edges.some(e => !ids.has(e.sourceId) || !ids.has(e.targetId))) throw new Error("边端点悬空");
  if (graph.bridges.some(b => !edges.has(b.edgeId))) throw new Error("bridge 引用悬空");
  if (new Set(graph.bridges.map(b => b.edgeId)).size !== graph.bridges.length) throw new Error("bridge 引用重复");
  if (graph.focusNodeId !== null && !ids.has(graph.focusNodeId)) throw new Error("焦点引用悬空");
}

export function validateSnapshot(snapshot: LayoutSnapshot): void {
  if (!LayoutSnapshotSchema.safeParse(snapshot).success) throw new Error("snapshot 不合法：版本、时间或坐标非有限");
  if (Object.keys(snapshot.positions).some(id => !id.length)) throw new Error("snapshot 位置 ID 为空");
}

/** A previous snapshot is history, not a claim of coverage of today's working set. */
function validatePrevious(graph: VisibleGraph, previous: LayoutSnapshot): void {
  validateSnapshot(previous);
  if (previous.graphVersion > graph.graphVersion) throw new Error("拒绝未来 graphVersion 的 snapshot");
  if (previous.communityVersion !== graph.communityVersion || previous.layoutVersion !== graph.layoutVersion)
    throw new Error("snapshot 策略版本不兼容；需显式初始化，禁止隐式重排");
}

export function validateCurrentSnapshot(graph: VisibleGraph, snapshot: LayoutSnapshot): void {
  validateGraph(graph);
  validatePrevious(graph, snapshot);
  if (snapshot.graphVersion !== graph.graphVersion) throw new Error("当前 snapshot graphVersion 不匹配");
  if (graph.nodes.some(n => !Object.hasOwn(snapshot.positions, n.id))) throw new Error("当前 snapshot 缺少节点坐标");
}

// Framed strings avoid ambiguous concatenation. No wall clock, locale sort, or global RNG.
function unit(parts: readonly (string | number)[]): number {
  const input = JSON.stringify(parts);
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) hash = Math.imul(hash ^ input.charCodeAt(i), 16777619);
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b);
  hash ^= hash >>> 16;
  return (hash >>> 0) / 0xffffffff;
}

function offset(policy: FoundationPolicy, kind: string, id: string, radius: number): LayoutPoint {
  const parts = [policy.sourceId, policy.seed, policy.context, kind, id];
  const values = [0, 1, 2].map(axis => unit([...parts, axis]) * 2 - 1);
  const norm = Math.hypot(...values);
  const length = radius * (0.25 + 0.75 * unit([...parts, "radius"]));
  if (norm === 0) return { x: length, y: 0, z: 0 };
  return { x: values[0]! / norm * length, y: values[1]! / norm * length, z: values[2]! / norm * length };
}

export function anchorPosition(key: string, policy: FoundationPolicy): LayoutPoint {
  checkPolicy(policy);
  if (typeof key !== "string" || !key.length) throw new Error("anchor key 为空");
  return offset(policy, "anchor-v1", key, policy.anchorRadius);
}

function centroid(points: readonly LayoutPoint[]): LayoutPoint {
  const center = { x: 0, y: 0, z: 0 };
  // Divide before summing, so finite large historical coordinates do not overflow a sum.
  for (const p of points) { center.x += p.x / points.length; center.y += p.y / points.length; center.z += p.z / points.length; }
  return center;
}

/** Coordinate initialization/spawn only. This does not relax a force system. */
export function createSnapshot(
  graph: VisibleGraph, previous: LayoutSnapshot | null, policy: FoundationPolicy, createdAt: string,
): LayoutSnapshot {
  validateGraph(graph);
  checkPolicy(policy);
  if (!IsoDateTimeSchema.safeParse(createdAt).success) throw new Error("snapshot 时间不合法");
  if (previous !== null) {
    if (policy.previousTrust !== "caller-attested") throw new Error("旧 snapshot 来源未知；版本不是来源指纹，拒绝自动复用");
    validatePrevious(graph, previous);
  }
  const history = new Map(Object.entries(previous?.positions ?? {}));
  const positions = new Map([...history].map(([id, p]) => [id, { ...p }]));
  const neighbors = new Map(graph.nodes.map(n => [n.id, new Set<string>()]));
  for (const edge of graph.edges) {
    // Spatial adjacency is undirected here; canonical edge direction is never changed.
    neighbors.get(edge.sourceId)!.add(edge.targetId);
    neighbors.get(edge.targetId)!.add(edge.sourceId);
  }
  for (const node of [...graph.nodes].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    if (history.has(node.id)) continue;
    // Only frozen historical neighbors are eligible; new-node traversal order is irrelevant.
    const adjacent = [...neighbors.get(node.id)!].sort().filter(id => history.has(id)).map(id => history.get(id)!);
    const keys = Object.hasOwn(policy.nodeAnchors ?? {}, node.id) ? policy.nodeAnchors![node.id]! : [];
    const anchors = [...new Set(keys)].sort().map(key => offset(policy, "anchor-v1", key, policy.anchorRadius));
    const center = policy.placement!=="global-anchor-v1" && adjacent.length ? centroid(adjacent) : anchors.length ? centroid(anchors) : offset(policy, "fallback-v1", node.id, policy.anchorRadius);
    const delta = offset(policy, "spawn-v1", node.id, policy.spawnRadius);
    positions.set(node.id, { x: center.x + delta.x, y: center.y + delta.y, z: center.z + delta.z });
  }
  const result: LayoutSnapshot = {
    graphVersion: graph.graphVersion, communityVersion: graph.communityVersion, layoutVersion: graph.layoutVersion,
    positions: Object.fromEntries([...positions].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)), createdAt,
  };
  validateCurrentSnapshot(graph, result);
  return result;
}

export function serializeSnapshot(snapshot: LayoutSnapshot): string {
  validateSnapshot(snapshot);
  return JSON.stringify({ ...snapshot, positions: Object.fromEntries(Object.entries(snapshot.positions).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) });
}

export function restoreSnapshot(json: string): LayoutSnapshot {
  let value: LayoutSnapshot;
  try { value = JSON.parse(json) as LayoutSnapshot; } catch { throw new Error("snapshot JSON 无法解析"); }
  validateSnapshot(value);
  return structuredClone(value);
}

export class LayoutCancelledError extends Error {
  constructor() { super("布局结果已停止或过期"); this.name = "LayoutCancelledError"; }
}

/** Promise delivery gate, not an interruptible physics worker or simulation. */
export class DeterministicLayoutEngine implements LayoutEngine {
  private generation = 0;
  private readonly policy: FoundationPolicy;
  constructor(policy: FoundationPolicy, private readonly timestamp: () => string) {
    checkPolicy(policy);
    this.policy = structuredClone(policy);
  }
  async layout(graph: VisibleGraph, previous: LayoutSnapshot | null): Promise<LayoutSnapshot> {
    const generation = ++this.generation;
    const snapshot = createSnapshot(graph, previous, this.policy, this.timestamp());
    await Promise.resolve();
    if (generation !== this.generation) throw new LayoutCancelledError();
    return snapshot;
  }
  stop(): void { this.generation++; }
}
