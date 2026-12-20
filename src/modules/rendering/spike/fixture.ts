import type { GraphData, GraphNode, VisibleGraph } from "@/contracts";
import { generateMockGraph } from "@/modules/data-retrieval/mock-graph";

export const SPIKE_SEED = "m1-renderer-layout-spike-v1";
export const CANONICAL_PATH_IDS = [
  "node-you",
  "node-english",
  "node-sea-english",
  "node-sea-career",
  "node-automation",
] as const;
export const REMOTE_LANDMARK_IDS = ["node-work", "node-finance", "node-projects"] as const;
export const LOCAL_ADDITION_COUNT = 10;

const DISPLAY_NAMES: Readonly<Record<string, string>> = {
  "node-you": "我",
  "node-english": "英语",
  "node-sea-english": "海员英语",
  "node-sea-career": "海员职业",
  "node-automation": "自动化",
  "node-work": "工作",
  "node-finance": "财务",
  "node-projects": "项目",
  "node-vocabulary": "词汇",
  "node-listening": "听力",
  "node-speaking": "口语",
  "node-exam": "考试",
  "node-ship-work": "船上工作",
  "node-abroad": "海外发展",
  "node-salary": "薪资",
  "node-overtime": "加班",
  "node-fatigue": "疲劳",
  "node-saving": "储蓄",
  "node-investing": "投资",
};

export type SpikeFixture = {
  readonly storedGraph: GraphData;
  readonly baseGraph: VisibleGraph;
  readonly expandedGraph: VisibleGraph;
  readonly addedNodeIds: readonly string[];
};

function uniqueNodes(nodes: readonly GraphNode[]): GraphNode[] {
  return [...new Map(nodes.map((node) => [node.id, node])).values()];
}

function visibleFromNodes(
  graph: GraphData,
  nodes: readonly GraphNode[],
  layoutVersion: number,
): VisibleGraph {
  const ids = new Set(nodes.map((node) => node.id));
  return {
    graphVersion: graph.graphVersion,
    communityVersion: graph.communityVersion,
    layoutVersion,
    focusNodeId: null,
    lod: 1,
    nodes: [...nodes],
    edges: graph.edges.filter((edge) => ids.has(edge.sourceId) && ids.has(edge.targetId)),
    supernodes: [],
    bridges: graph.edges
      .filter(
        (edge) =>
          edge.sourceId === "node-sea-english" && edge.targetId === "node-sea-career",
      )
      .map((edge) => ({
        edgeId: edge.id,
        sourceCommunityId: "community-english",
        targetCommunityId: "community-sea-career",
        score: edge.weight,
      })),
  };
}

export function createSpikeFixture(visibleBudget = 180): SpikeFixture {
  const storedGraph = generateMockGraph(1_000, SPIKE_SEED);
  const requiredIds = new Set<string>([...CANONICAL_PATH_IDS, ...REMOTE_LANDMARK_IDS]);
  const required = storedGraph.nodes.filter((node) => requiredIds.has(node.id));
  const candidates = storedGraph.nodes.filter(
    (node) => !requiredIds.has(node.id) && node.id !== "node-sea-english",
  );
  const boundedBudget = Math.max(required.length + LOCAL_ADDITION_COUNT, visibleBudget);
  const baseCount = boundedBudget - required.length - LOCAL_ADDITION_COUNT;
  const baseNodes = uniqueNodes([...required, ...candidates.slice(0, baseCount)]);
  const additions = candidates.slice(baseCount, baseCount + LOCAL_ADDITION_COUNT);
  const expandedNodes = uniqueNodes([...baseNodes, ...additions]);

  return {
    storedGraph,
    baseGraph: visibleFromNodes(storedGraph, baseNodes, 1),
    expandedGraph: visibleFromNodes(storedGraph, expandedNodes, 2),
    addedNodeIds: additions.map((node) => node.id),
  };
}

export function displayNodeName(node: GraphNode): string {
  return DISPLAY_NAMES[node.id] ?? node.title.replace("Synthetic", "实验节点");
}
