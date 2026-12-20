import type {
  LayoutEngine,
  LayoutPoint,
  LayoutSnapshot,
  VisibleGraph,
} from "@/contracts";
import { assertPreviousSnapshot } from "./layout-validation";

export const SPIKE_CREATED_AT = "2026-09-05T00:00:00.000Z";

const LANDMARKS: Readonly<Record<string, LayoutPoint>> = {
  "node-you": { x: 0, y: 0, z: 0 },
  "node-english": { x: -19, y: 3, z: -1 },
  "node-sea-english": { x: -5, y: 1, z: 1 },
  "node-sea-career": { x: 11, y: 2, z: 0 },
  "node-automation": { x: 25, y: -3, z: 1 },
  "node-work": { x: -43, y: 17, z: -12 },
  "node-finance": { x: 43, y: 18, z: -15 },
  "node-projects": { x: 2, y: -31, z: -18 },
};

function hash32(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function unit(value: string): number {
  return hash32(value) / 0xffffffff;
}

export function deterministicPoint(nodeId: string): LayoutPoint {
  const landmark = LANDMARKS[nodeId];
  if (landmark) {
    return { ...landmark };
  }

  const communityIndex = hash32(`${nodeId}:community`) % 6;
  const angle = (communityIndex / 6) * Math.PI * 2 + unit(`${nodeId}:angle`) * 0.7;
  const ring = 27 + unit(`${nodeId}:ring`) * 18;
  return {
    x: Number((Math.cos(angle) * ring).toFixed(4)),
    y: Number(((unit(`${nodeId}:height`) - 0.5) * 24).toFixed(4)),
    z: Number((Math.sin(angle) * ring * 0.62 - 8).toFixed(4)),
  };
}

export class DeterministicLayoutAdapter implements LayoutEngine {
  private stopped = false;

  async layout(graph: VisibleGraph, previous: LayoutSnapshot | null): Promise<LayoutSnapshot> {
    if (previous) {
      assertPreviousSnapshot(graph, previous);
    }
    if (this.stopped) {
      throw new Error("布局适配器已停止");
    }

    return {
      graphVersion: graph.graphVersion,
      communityVersion: graph.communityVersion,
      layoutVersion: graph.layoutVersion,
      positions: Object.fromEntries(
        graph.nodes.map((node) => [node.id, deterministicPoint(node.id)]),
      ),
      createdAt: SPIKE_CREATED_AT,
    };
  }

  stop(): void {
    this.stopped = true;
  }
}

export function getLandmarkIds(): string[] {
  return Object.keys(LANDMARKS);
}
