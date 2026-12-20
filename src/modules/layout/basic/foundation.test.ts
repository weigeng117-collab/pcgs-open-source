import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode, LayoutSnapshot, VisibleGraph } from "@/contracts";
import { anchorPosition, createSnapshot, DeterministicLayoutEngine, LayoutCancelledError, restoreSnapshot, serializeSnapshot, validateCurrentSnapshot, type FoundationPolicy } from "./foundation";
import { measureLandmarkDrift } from "./mental-map";

const time = "2026-09-08T16:00:00.000Z";
const policy: FoundationPolicy = { sourceId: "test-graph-a", seed: "seed-a", context: "atlas-a", previousTrust: "caller-attested", spawnRadius: 3, anchorRadius: 80, nodeAnchors: { shared: ["cloud-a", "cloud-b"] } };
function node(id: string): GraphNode { return { id, canonicalKey: `concept:${id}`, type: "concept", title: id, summary: "合成测试", importance: 0.5, confidence: 1, pinned: id.startsWith("landmark"), metadata: {} }; }
function edge(sourceId: string, targetId: string, i: number): GraphEdge { return { id: `relation-${i}`, sourceId, targetId, relationType: "related", weight: 1, confidence: 1, validFrom: time, validTo: null, txFrom: time, txTo: null, evidenceIds: [], metadata: {} }; }
function graph(ids = ["landmark-a", "landmark-b", "shared", "cycle"]): VisibleGraph {
  return { graphVersion: 1, communityVersion: 1, layoutVersion: 1, nodes: ids.map(node), edges: [], focusNodeId: null, lod: 2, bridges: [], supernodes: [] };
}
function freeze(value: unknown) { if (value && typeof value === "object") { Object.values(value).forEach(freeze); Object.freeze(value); } }
function initial(g = graph(), p = policy) { return createSnapshot(g, null, p, time); }
function add(g: VisibleGraph, id = "new-neighbor"): VisibleGraph { return { ...structuredClone(g), graphVersion: g.graphVersion + 1, nodes: [...g.nodes.map(n => ({ ...n })), node(id)], edges: [...g.edges, edge("shared", id, 99)] }; }

describe("M2 deterministic layout foundation", () => {
  for (const seed of ["seed-a", "seed-b"]) it(`mental-map receipt with 63 unaffected landmarks: ${seed}`, () => {
    const landmarkIds = Array.from({ length: 64 }, (_, i) => `landmark-${String(i).padStart(2, "0")}`);
    const g = graph([...landmarkIds, "shared", "cycle"]);
    g.edges = [edge("shared", landmarkIds[0]!, 1)];
    const p = { ...policy, seed }, before = initial(g, p), after = createSnapshot(add(g), before, p, time);
    const measurement = measureLandmarkDrift(before, after, g.nodes.map(n => n.id), landmarkIds.slice(1));
    expect(measurement).toMatchObject({ status: "measured", landmarks: 63, median: 0, p95: 0, passed: true });
    expect(measurement.diameter).toBeGreaterThan(0);
    console.info("M2-MENTAL-MAP", JSON.stringify({ seed, baselineNodes: g.nodes.length, ...measurement }));
  });
  for (const seed of ["seed-a", "seed-b"]) it(`reproducible non-landmark IDs, order independent, frozen inputs: ${seed}`, () => {
    const g = graph(); g.edges = [edge("shared", "cycle", 1), edge("cycle", "landmark-a", 2), edge("landmark-a", "shared", 3)];
    const p = { ...policy, seed }; const before = JSON.stringify({ g, p }); freeze(g); freeze(p);
    const first = initial(g, p), second = initial({ ...g, nodes: [...g.nodes].reverse(), edges: [...g.edges].reverse() }, p);
    expect(first).toEqual(second); expect(JSON.stringify({ g, p })).toBe(before);
    expect(Object.keys(first.positions)).toEqual([...g.nodes.map(n => n.id)].sort());
    expect(initial(g, { ...p, seed: `${seed}-other` }).positions).not.toEqual(first.positions);
    const next = add(g); freeze(first); freeze(next); const nextBefore = JSON.stringify({ first, next });
    const after = createSnapshot(next, first, p, time);
    for (const n of g.nodes) expect(after.positions[n.id]).toEqual(first.positions[n.id]);
    expect(JSON.stringify({ first, next })).toBe(nextBefore);
    const drift = measureLandmarkDrift(first, after, g.nodes.map(n => n.id), ["landmark-a", "landmark-b"]);
    expect(drift.diameter).toBeGreaterThan(0); expect(drift).toMatchObject({ median: 0, p95: 0, passed: true });
  });
  it("anchors are keyed, not dependent on visibility, order, focus or wall clock", () => {
    const a = anchorPosition("cloud-a", policy);
    expect(anchorPosition("cloud-a", structuredClone(policy))).toEqual(a);
    expect(anchorPosition("cloud-b", policy)).not.toEqual(a);
    const g = graph(); const first = initial(g); g.focusNodeId = "cycle";
    expect(createSnapshot(g, null, policy, "2026-09-09T00:00:00Z").positions).toEqual(first.positions);
    expect(initial(g, { ...policy, nodeAnchors: { shared: ["cloud-b", "cloud-a", "cloud-a"] } }).positions.shared).toEqual(first.positions.shared);
  });
  it("bounded spawn uses true frozen adjacency; disconnected nodes use deterministic fallback", () => {
    const g = graph(), before = initial(g), next = add(g); next.nodes.push(node("unrelated"));
    const after = createSnapshot(next, before, policy, time), p = after.positions["new-neighbor"]!, center = before.positions.shared!;
    expect(Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z)).toBeLessThanOrEqual(policy.spawnRadius + 1e-12);
    expect(after.positions.unrelated).toEqual(initial(graph(["unrelated"])).positions.unrelated);
    const reversed = { ...next, nodes: [...next.nodes].reverse(), edges: [...next.edges].reverse() };
    expect(createSnapshot(reversed, before, policy, time)).toEqual(after);
  });
  it("two old neighbors and a shared cyclic node are not treated as a parent-child tree", () => {
    const g = graph(); g.edges = [edge("shared", "cycle", 1), edge("cycle", "landmark-a", 2), edge("landmark-a", "shared", 3)];
    const before = initial(g), next = add(g); next.edges.push(edge("landmark-b", "new-neighbor", 100), edge("new-neighbor", "cycle", 101));
    const after = createSnapshot(next, before, policy, time);
    expect(after.positions.shared).toEqual(before.positions.shared); expect(Object.keys(after.positions).filter(id => id === "shared")).toHaveLength(1);
    const centers = ["shared", "landmark-b", "cycle"].map(id => before.positions[id]!);
    const center = { x: centers.reduce((s, p) => s + p.x / 3, 0), y: centers.reduce((s, p) => s + p.y / 3, 0), z: centers.reduce((s, p) => s + p.z / 3, 0) };
    const p = after.positions["new-neighbor"]!;
    expect(Math.hypot(p.x - center.x, p.y - center.y, p.z - center.z)).toBeLessThanOrEqual(3 + 1e-12);
  });
  it("shared diamond keeps one ID, directed relationships and pinned coordinates intact", () => {
    const g = graph(["root", "left", "right", "shared"]);
    g.edges = [edge("root", "left", 1), edge("root", "right", 2), edge("left", "shared", 3), edge("right", "shared", 4)];
    g.nodes.find(n => n.id === "shared")!.pinned = true;
    const input = JSON.stringify(g); freeze(g);
    const before = initial(g); const after = createSnapshot(add(g), before, policy, time);
    expect(after.positions.shared).toEqual(before.positions.shared); expect(JSON.stringify(g)).toBe(input);
    expect(Object.keys(after.positions)).toHaveLength(5);
    const unpinned = structuredClone(g); unpinned.nodes.forEach(n => { n.pinned = false; });
    expect(initial(unpinned).positions.shared).toEqual(before.positions.shared);
  });
  it("version numbers do not attest source: unknown history is rejected, fresh init remains explicit", () => {
    const g = graph(), previous = initial(g), unknown: FoundationPolicy = { ...policy, previousTrust: "unknown" };
    expect(() => createSnapshot(g, previous, unknown, time)).toThrow("来源未知");
    expect(initial(g, unknown).positions).toEqual(previous.positions);
    expect(initial(g, { ...unknown, sourceId: "other-source" }).positions).not.toEqual(previous.positions);
    expect(initial(g, { ...unknown, seed: "other-seed" }).positions).not.toEqual(previous.positions);
    // A caller attestation is a trust precondition, not a content-fingerprint proof.
    expect(createSnapshot(g, previous, policy, time).positions).toEqual(previous.positions);
  });
  it("retains offscreen coordinates through empty/removal/reappearance and caller-owned old snapshots", () => {
    const g = graph(), before = initial(g), empty = graph([]); empty.graphVersion = 2;
    const hidden = createSnapshot(empty, before, policy, time); expect(hidden.positions).toEqual(before.positions);
    const back = { ...g, graphVersion: 3 };
    expect(createSnapshot(back, hidden, policy, time).positions).toEqual(before.positions);
    expect(createSnapshot(back, before, policy, time).positions).toEqual(before.positions);
    expect(initial(graph([])).positions).toEqual({});
  });
  it("a history snapshot may lack newly visible IDs at the SAME graphVersion; a current snapshot may not", () => {
    const g = graph(), before = initial(graph(["landmark-a"]));
    expect(() => validateCurrentSnapshot(g, before)).toThrow("缺少");
    expect(() => validateCurrentSnapshot(g, createSnapshot(g, before, policy, time))).not.toThrow();
  });
  it("serialization roundtrip retains old coordinates and does not reference input objects", () => {
    const before = initial(); const encoded = serializeSnapshot(before); const restored = restoreSnapshot(encoded);
    expect(restored).toEqual(before); restored.positions.shared!.x += 4;
    expect(serializeSnapshot(before)).toBe(encoded);
    expect(() => restoreSnapshot("{invalid")).toThrow("JSON"); expect(() => restoreSnapshot('{"positions":{}}')).toThrow("snapshot");
  });
  it("safe record keys preserve identity", () => {
    const g = graph(["__proto__", "constructor", "toString", "节点/独立"]); const s = initial(g);
    for (const n of g.nodes) expect(Object.hasOwn(s.positions, n.id)).toBe(true);
    expect(restoreSnapshot(serializeSnapshot(s))).toEqual(s);
  });
  const invalidGraphs: Array<[string, (g: VisibleGraph) => void]> = [
    ["duplicate node", g => { g.nodes.push(g.nodes[0]!); }],
    ["dangling edge", g => { g.edges.push(edge("shared", "missing", 1)); }],
    ["duplicate edge", g => { const e = edge("shared", "cycle", 1); g.edges = [e, e]; }],
    ["dangling bridge", g => { g.bridges = [{ edgeId: "missing", sourceCommunityId: "a", targetCommunityId: "b", score: 1 }]; }],
    ["duplicate bridge", g => { g.edges = [edge("shared", "cycle", 1)]; const b = { edgeId: "relation-1", sourceCommunityId: "a", targetCommunityId: "b", score: 1 }; g.bridges = [b, b]; }],
    ["supernodes", g => { g.supernodes = [{ id: "s", communityId: "c", title: "聚合", memberCount: 1, importance: 1 }]; }],
    ["focus", g => { g.focusNodeId = "missing"; }],
    ["invalid version", g => { g.graphVersion = -1; }],
  ];
  for (const [name, change] of invalidGraphs) it(`rejects invalid graph: ${name}`, () => { const g = graph(); change(g); expect(() => initial(g)).toThrow(); });
  const invalidPrevious: Array<[string, (s: LayoutSnapshot) => void]> = [
    ["future graph", s => { s.graphVersion = 2; }],
    ["community epoch", s => { s.communityVersion = 0; }],
    ["layout epoch", s => { s.layoutVersion = 2; }],
    ["NaN", s => { s.positions.shared!.x = NaN; }],
    ["infinity", s => { s.positions.shared!.z = Infinity; }],
    ["empty key", s => { s.positions[""] = { x: 0, y: 0, z: 0 }; }],
    ["invalid timestamp", s => { s.createdAt = "yesterday"; }],
  ];
  for (const [name, change] of invalidPrevious) it(`rejects previous without silent reset: ${name}`, () => { const s = initial(); change(s); expect(() => createSnapshot(graph(), s, policy, time)).toThrow(); });
  it("requires explicit null for a new strategy epoch", () => {
    const g = graph(), old = initial(g); g.layoutVersion++; g.communityVersion++;
    expect(() => createSnapshot(g, old, policy, time)).toThrow("不兼容"); expect(() => validateCurrentSnapshot(g, initial(g))).not.toThrow();
    expect(() => initial(g, { ...policy, spawnRadius: Infinity })).toThrow("半径");
    expect(() => createSnapshot(g, null, policy, "bad")).toThrow("时间");
  });
  it("stop and supersession reject pending deliveries, not a pretend physical simulation", async () => {
    const engine = new DeterministicLayoutEngine(policy, () => time), g = graph(); freeze(g);
    const stopped = engine.layout(g, null); engine.stop(); await expect(stopped).rejects.toBeInstanceOf(LayoutCancelledError);
    const first = engine.layout(g, null), second = engine.layout(g, null);
    await expect(first).rejects.toBeInstanceOf(LayoutCancelledError); await expect(second).resolves.toEqual(initial(g));
    engine.stop(); engine.stop(); await expect(engine.layout(g, null)).resolves.toEqual(initial(g));
  });
  it("reports an actual diameter, verifies thresholds, and never hides zero denominators", () => {
    const before = initial(graph(["a", "b"])); before.positions = { a: { x: 0, y: 0, z: 0 }, b: { x: 100, y: 0, z: 0 } };
    const after = structuredClone(before); after.positions.a!.x = 1;
    expect(measureLandmarkDrift(before, after, ["a", "b"], ["a"])).toMatchObject({ diameter: 100, median: 0.01, p95: 0.01, passed: true });
    after.positions.a!.x = 6; expect(measureLandmarkDrift(before, after, ["a", "b"], ["a"]).passed).toBe(false);
    expect(measureLandmarkDrift(before, after, ["a"], ["a"])).toMatchObject({ status: "zero-diameter", median: null, passed: null, absoluteMax: 6 });
    expect(measureLandmarkDrift(before, after, [], [])).toMatchObject({ status: "empty-scene", passed: null });
    expect(measureLandmarkDrift(before, after, ["a", "b"], [])).toMatchObject({ status: "no-landmarks", passed: null });
    before.positions.b!.x = 1e-300; after.positions.a!.x = 1e300;
    expect(() => measureLandmarkDrift(before, after, ["a", "b"], ["a"])).toThrow("超出数值范围");
  });
});
