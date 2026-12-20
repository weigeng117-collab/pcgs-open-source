import { expect, it } from "vitest";
import { fixture, requestFor } from "./fixtures";
import { prepareProjectionSource, projectGraph, validateProjectionResult } from "./index";
import { freezeJson } from "./json";

function multiEvidence() {
  const graph = fixture("F3");
  graph.evidence.push({ ...graph.evidence[0]!, id: "ev-extra" });
  graph.edges[0]!.evidenceIds.push("ev-extra");
  graph.edges[0]!.metadata = { sequence: ["z", "a"] };
  return graph;
}

it.each([false, true])("evidence permutations are interchangeable (visible=%s)", async visible => {
  const a = multiEvidence(), b = structuredClone(a);
  b.edges[0]!.evidenceIds.reverse();
  const beforeA = structuredClone(a), beforeB = structuredClone(b);
  freezeJson(a); freezeJson(b);
  const sa = await prepareProjectionSource(a), sb = await prepareProjectionSource(b);
  expect(sa.contentDigest).toBe(sb.contentDigest);
  const request = requestFor(sa, { expandedCommunityIds: visible ? ["A", "B", "C"] : [] });
  const pa = await sa.project(request), pb = await sb.project(request);
  expect(pa.status).toBe("success"); expect(pb).toEqual(pa);
  if (pa.status !== "success") throw new Error("Expected success");
  const edges = visible ? pa.graph.edges : pa.witnessEdges;
  expect(edges.find(e => e.id === "e1")).toEqual({ ...beforeA.edges[0], evidenceIds: ["ev-extra", "ev1"] });
  if (!visible) expect(pa.summaries.length).toBeGreaterThan(0);
  expect(await sa.validate(request, pb)).toEqual({ ok: true });
  expect(await sb.validate(request, pa)).toEqual({ ok: true });
  const oneA = await projectGraph(a, request), oneB = await projectGraph(b, request);
  expect(oneA).toEqual(pa); expect(oneB).toEqual(pa);
  expect(await validateProjectionResult(a, request, oneB)).toEqual({ ok: true });
  expect(await validateProjectionResult(b, request, oneA)).toEqual({ ok: true });
  edges.find(e => e.id === "e1")!.evidenceIds.pop();
  expect((await sa.validate(request, pa)).ok).toBe(false);
  expect(await sa.project(request)).toEqual(pb);
  const tampered = structuredClone(pb);
  if (tampered.status !== "success") throw new Error("Expected success");
  (visible ? tampered.graph.edges : tampered.witnessEdges).find(e => e.id === "e1")!.metadata = { sequence: ["a", "z"] };
  expect((await sb.validate(request, tampered)).ok).toBe(false);
  expect(a).toEqual(beforeA); expect(b).toEqual(beforeB);
});

it("real evidence membership and semantic metadata changes change identity", async () => {
  const a = multiEvidence(), sa = await prepareProjectionSource(a);
  const request = requestFor(sa), result = await sa.project(request);
  const changedMembers = structuredClone(a);
  changedMembers.evidence.push({ ...a.evidence[0]!, id: "ev-third" });
  changedMembers.edges[0]!.evidenceIds.push("ev-third");
  const changedMetadata = structuredClone(a);
  changedMetadata.edges[0]!.metadata = { sequence: ["a", "z"] };
  for (const graph of [changedMembers, changedMetadata]) {
    const source = await prepareProjectionSource(graph);
    expect(source.contentDigest).not.toBe(sa.contentDigest);
    expect((await source.project(request)).status).toBe("invalid-input");
    expect((await source.validate(request, result)).ok).toBe(false);
    expect((await validateProjectionResult(graph, request, result)).ok).toBe(false);
  }
});

it.each(["missing", "duplicate", "backlink"])("invalid evidence remains rejected: %s", async kind => {
  const graph = multiEvidence(), source = await prepareProjectionSource(graph);
  const request = requestFor(source), result = await source.project(request);
  if (kind === "missing") graph.edges[0]!.evidenceIds.pop();
  if (kind === "duplicate") graph.edges[0]!.evidenceIds.push("ev1");
  if (kind === "backlink") graph.evidence.at(-1)!.edgeId = "e2";
  await expect(prepareProjectionSource(graph)).rejects.toMatchObject({ issues: expect.arrayContaining([expect.objectContaining({ code: "invalid-provenance" })]) });
  expect((await projectGraph(graph, request)).status).toBe("invalid-input");
  expect((await validateProjectionResult(graph, request, result)).ok).toBe(false);
});
