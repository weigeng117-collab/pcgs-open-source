import { describe, expect, it } from "vitest";
import { GraphDataSchema, GraphIngestPayloadSchema } from "@/contracts";
import { generateMockGraph } from "@/modules/data-retrieval/mock-graph";

describe("canonical contracts", () => {
  it("validates the deterministic 1k graph", () => {
    const graph = generateMockGraph(1_000, "acceptance-seed");
    expect(() => GraphDataSchema.parse(graph)).not.toThrow();
    expect(graph.nodes).toHaveLength(1_000);
    expect(graph.nodes.some((node) => node.title === "Sea English")).toBe(true);
    expect(
      graph.memberships.filter((membership) => membership.nodeId === "node-sea-english"),
    ).toHaveLength(2);
  });

  it("produces repeatable 1k/5k/10k fixtures", () => {
    const first = generateMockGraph(1_000, "repeatable");
    const second = generateMockGraph(1_000, "repeatable");
    expect(second).toEqual(first);
    expect(generateMockGraph(5_000).nodes).toHaveLength(5_000);
    expect(generateMockGraph(10_000).nodes).toHaveLength(10_000);
  });

  it("requires ingest evidence to reference a node or edge", () => {
    const result = GraphIngestPayloadSchema.safeParse({
      schemaVersion: "0.1",
      episode: {
        clientRef: "episode-1",
        sourceType: "manual",
        sourceRef: "manual://test",
        rawContent: "test",
        occurredAt: "2026-09-05T00:00:00.000Z",
      },
      nodes: [],
      edges: [],
      evidence: [{ episodeRef: "episode-1", evidenceText: "orphan evidence" }],
    });
    expect(result.success).toBe(false);
  });
});
