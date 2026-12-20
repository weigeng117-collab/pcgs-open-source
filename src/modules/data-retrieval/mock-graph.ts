import type {
  Community,
  CommunityMembership,
  Evidence,
  GraphData,
  GraphEdge,
  GraphNode,
  NodeType,
} from "@/contracts";

export type MockGraphSize = 1_000 | 5_000 | 10_000;

const CREATED_AT = "2026-09-05T00:00:00.000Z";
const EPISODE_ID = "episode-synthetic-foundation";

const communitySeeds: ReadonlyArray<readonly [id: string, name: string]> = [
  ["community-you", "YOU"],
  ["community-english", "English"],
  ["community-sea-career", "Sea Career"],
  ["community-work", "Work"],
  ["community-finance", "Finance"],
  ["community-projects", "Projects"],
];

const communities: Community[] = communitySeeds.map(([id, name]) => ({
  id,
  name,
  level: 0,
  parentId: null,
  algorithm: "seeded",
  snapshotVersion: 1,
  metadata: {},
}));

const seedNodes: ReadonlyArray<
  readonly [id: string, title: string, type: NodeType, communityId: string]
> = [
  ["node-you", "YOU", "person", "community-you"],
  ["node-english", "English", "knowledge", "community-english"],
  ["node-vocabulary", "Vocabulary", "knowledge", "community-english"],
  ["node-listening", "Listening", "knowledge", "community-english"],
  ["node-speaking", "Speaking", "knowledge", "community-english"],
  ["node-sea-english", "Sea English", "knowledge", "community-english"],
  ["node-sea-career", "Sea Career", "goal", "community-sea-career"],
  ["node-exam", "Exam", "goal", "community-sea-career"],
  ["node-ship-work", "Ship Work", "concept", "community-sea-career"],
  ["node-abroad", "Abroad", "goal", "community-sea-career"],
  ["node-salary", "Salary", "concept", "community-sea-career"],
  ["node-automation", "Automation", "concept", "community-sea-career"],
  ["node-work", "Work", "concept", "community-work"],
  ["node-overtime", "Overtime", "event", "community-work"],
  ["node-fatigue", "Fatigue", "pattern", "community-work"],
  ["node-finance", "Finance", "concept", "community-finance"],
  ["node-saving", "Saving", "goal", "community-finance"],
  ["node-investing", "Investing", "goal", "community-finance"],
  ["node-projects", "Projects", "project", "community-projects"],
];

const canonicalEdges: ReadonlyArray<readonly [string, string, string]> = [
  ["node-you", "node-english", "learns"],
  ["node-english", "node-sea-english", "specializes_as"],
  ["node-sea-english", "node-sea-career", "supports"],
  ["node-sea-career", "node-automation", "career_concern"],
  ["node-fatigue", "node-english", "affects"],
  ["node-sea-career", "node-abroad", "enables"],
  ["node-salary", "node-saving", "supports"],
  ["node-work", "node-fatigue", "contributes_to"],
];

function hash32(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function unitFrom(value: string): number {
  return hash32(value) / 0xffffffff;
}

function createNode(
  id: string,
  title: string,
  type: NodeType,
  seed: string,
  pinned = false,
): GraphNode {
  return {
    id,
    canonicalKey: `${type}:${id.replace(/^node-/, "")}`,
    type,
    title,
    summary: "Synthetic M0 fixture; contains no real personal data.",
    importance: pinned ? 0.95 : Number((0.35 + unitFrom(`${seed}:${id}`) * 0.55).toFixed(4)),
    confidence: 1,
    pinned,
    metadata: { synthetic: true },
  };
}

export function generateMockGraph(nodeCount: MockGraphSize, seed = "pcg-v0.1"): GraphData {
  const nodes: GraphNode[] = [];
  const memberships: CommunityMembership[] = [];
  const edges: GraphEdge[] = [];
  const evidence: Evidence[] = [];

  for (const [id, title, type, communityId] of seedNodes) {
    nodes.push(createNode(id, title, type, seed, true));
    memberships.push({ nodeId: id, communityId, score: 1, snapshotVersion: 1 });
  }

  memberships.push({
    nodeId: "node-sea-english",
    communityId: "community-sea-career",
    score: 0.92,
    snapshotVersion: 1,
  });

  function addEdge(sourceId: string, targetId: string, relationType: string, index: number): void {
    const id = `edge-${index.toString().padStart(5, "0")}`;
    const evidenceId = `evidence-${id}`;
    edges.push({
      id,
      sourceId,
      targetId,
      relationType,
      weight: Number((0.55 + unitFrom(`${seed}:${id}`) * 0.44).toFixed(4)),
      confidence: 1,
      validFrom: CREATED_AT,
      validTo: null,
      txFrom: CREATED_AT,
      txTo: null,
      evidenceIds: [evidenceId],
      metadata: { synthetic: true },
    });
    evidence.push({
      id: evidenceId,
      episodeId: EPISODE_ID,
      nodeId: null,
      edgeId: id,
      evidenceText: "Synthetic relation generated for deterministic performance fixtures.",
      offsets: null,
      metadata: { synthetic: true },
    });
  }

  canonicalEdges.forEach(([sourceId, targetId, relationType], index) => {
    addEdge(sourceId, targetId, relationType, index);
  });

  for (let index = seedNodes.length; index < nodeCount; index += 1) {
    const community = communities[index % communities.length];
    if (!community) {
      throw new Error("Mock community assignment failed");
    }
    const nodeId = `node-synthetic-${index.toString().padStart(5, "0")}`;
    nodes.push(createNode(nodeId, `Synthetic ${index}`, "concept", seed));
    memberships.push({
      nodeId,
      communityId: community.id,
      score: 0.8,
      snapshotVersion: 1,
    });

    const landmarkIndex = index % seedNodes.length;
    const landmark = seedNodes[landmarkIndex];
    if (!landmark) {
      throw new Error("Mock landmark assignment failed");
    }
    addEdge(landmark[0], nodeId, "related_to", edges.length);
  }

  return {
    graphVersion: 1,
    communityVersion: 1,
    nodes,
    edges,
    episodes: [
      {
        id: EPISODE_ID,
        sourceType: "system",
        sourceRef: "mock://foundation",
        rawContent: "Synthetic M0 fixture. This is not real personal data.",
        occurredAt: CREATED_AT,
        recordedAt: CREATED_AT,
        contentHash: `synthetic-${seed}`,
        metadata: { synthetic: true },
      },
    ],
    evidence,
    communities,
    memberships,
  };
}
