import type ThreeForceGraph from "three-forcegraph";
import type {
  GraphEdge,
  LayoutEngine,
  LayoutPoint,
  LayoutSnapshot,
  VisibleGraph,
} from "@/contracts";
import { deterministicPoint, SPIKE_CREATED_AT } from "./deterministic-layout";
import { assertPreviousSnapshot } from "./layout-validation";
import { own } from "@/modules/rendering/spike/lifecycle";

type PhysicsNode = {
  id: string;
  x: number;
  y: number;
  z: number;
  fx?: number;
  fy?: number;
  fz?: number;
};

type PhysicsLink = {
  id: string;
  source: string | PhysicsNode;
  target: string | PhysicsNode;
};

export type LocalForceRun = {
  readonly simulatedNodeIds: readonly string[];
  readonly anchorNodeIds: readonly string[];
  readonly tickCount: number;
  readonly settled: boolean;
};

export class LayoutCancelledError extends Error {
  constructor() {
    super("局部布局已被更新的请求取消");
    this.name = "LayoutCancelledError";
  }
}

let forceGraphModulePromise: Promise<typeof import("three-forcegraph")> | null = null;

function loadForceGraphModule(): Promise<typeof import("three-forcegraph")> {
  forceGraphModulePromise ??= import("three-forcegraph");
  return forceGraphModulePromise;
}

export async function preloadForceGraph(): Promise<void> {
  await loadForceGraphModule();
}

function finitePoint(node: PhysicsNode, fallback: LayoutPoint): LayoutPoint {
  return {
    x: Number.isFinite(node.x) ? node.x : fallback.x,
    y: Number.isFinite(node.y) ? node.y : fallback.y,
    z: Number.isFinite(node.z) ? node.z : fallback.z,
  };
}

function disposeObjectTree(engine: ThreeForceGraph<PhysicsNode, PhysicsLink>): void {
  engine.traverse((object) => {
    if ("geometry" in object && object.geometry && typeof object.geometry === "object") {
      const geometry = object.geometry;
      if ("dispose" in geometry && typeof geometry.dispose === "function") {
        geometry.dispose();
      }
    }
    if ("material" in object) {
      const owned = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of owned) {
        if (material && typeof material === "object" && "dispose" in material) {
          if (typeof material.dispose === "function") {
            material.dispose();
          }
        }
      }
    }
  });
}

export class LocalForceLayoutAdapter implements LayoutEngine {
  private generation = 0;
  private stopped = false;
  private readonly activeNodeIds: ReadonlySet<string>;
  private readonly anchorNodeIds: ReadonlySet<string>;
  private readonly maxTicks: number;
  private lastRunValue: LocalForceRun | null = null;
  private readonly onPhase?: (phase: "initializing" | "running") => void;

  constructor(options: {
    activeNodeIds: Iterable<string>;
    anchorNodeIds: Iterable<string>;
    maxTicks?: number;
    onPhase?: (phase: "initializing" | "running") => void;
  }) {
    this.activeNodeIds = new Set(options.activeNodeIds);
    this.anchorNodeIds = new Set(options.anchorNodeIds);
    this.maxTicks = options.maxTicks ?? 96;
    this.onPhase = options.onPhase;
  }

  get lastRun(): LocalForceRun | null {
    return this.lastRunValue;
  }

  async layout(graph: VisibleGraph, previous: LayoutSnapshot | null): Promise<LayoutSnapshot> {
    if (previous) {
      assertPreviousSnapshot(graph, previous);
    }
    if (this.stopped) {
      throw new Error("布局适配器已停止");
    }

    const generation = ++this.generation;
    const releaseTask = own("forceTask");
    try {

    const { default: ThreeForceGraphConstructor } = await loadForceGraphModule();
    if (generation !== this.generation || this.stopped) {
      throw new LayoutCancelledError();
    }

    const graphNodeIds = new Set(graph.nodes.map((node) => node.id));
    const simulationIds = new Set(
      [...this.activeNodeIds, ...this.anchorNodeIds].filter((id) => graphNodeIds.has(id)),
    );
    const physicsNodes: PhysicsNode[] = [];
    const anchorId = [...this.anchorNodeIds][0];
    const origin = anchorId ? previous?.positions[anchorId] ?? deterministicPoint(anchorId) : { x: 0, y: 0, z: 0 };
    for (const id of simulationIds) {
      const seedPoint = deterministicPoint(id);
      const point = previous?.positions[id] ?? {
        x: origin.x + seedPoint.x * 0.15,
        y: origin.y + seedPoint.y * 0.15,
        z: origin.z + seedPoint.z * 0.15,
      };
      const node: PhysicsNode = { id, ...point };
      if (this.anchorNodeIds.has(id)) {
        node.fx = point.x;
        node.fy = point.y;
        node.fz = point.z;
      }
      physicsNodes.push(node);
    }

    const physicsLinks: PhysicsLink[] = graph.edges
      .filter(
        (edge: GraphEdge) => simulationIds.has(edge.sourceId) && simulationIds.has(edge.targetId),
      )
      .map((edge) => ({ id: edge.id, source: edge.sourceId, target: edge.targetId }));

    let tickCount = 0;
    let settled = false;
    let finishUpdate: () => void = () => undefined;
    const initialized = new Promise<void>((resolve) => { finishUpdate = resolve; });
    const engine = new ThreeForceGraphConstructor<PhysicsNode, PhysicsLink>()
      .nodeVisibility(false)
      .linkVisibility(false)
      .warmupTicks(0)
      .cooldownTicks(this.maxTicks)
      .cooldownTime(Number.POSITIVE_INFINITY)
      .d3AlphaDecay(0.08)
      .d3AlphaMin(0.02)
      .onFinishUpdate(() => finishUpdate())
      .onEngineStop(() => { settled = true; })
      .onEngineTick(() => {
        tickCount += 1;
      })
      .graphData({ nodes: physicsNodes, links: physicsLinks });
    const releaseObject = own("forceObject");
    try {
    // Keep this bounded experiment near its deterministic spawn positions.
    // These private force functions do not change the shared LayoutEngine port.
    engine.d3Force("center", null);
    engine.d3Force("charge", null);
    engine.d3Force("link", null);
    const origins = new Map(physicsNodes.map((node) => [node.id, { x: node.x, y: node.y, z: node.z }]));
    engine.d3Force("local-cohesion", (alpha: number) => {
      for (const node of physicsNodes) {
        if (this.anchorNodeIds.has(node.id)) continue;
        const origin = origins.get(node.id);
        if (!origin) continue;
        node.x += (origin.x - node.x) * alpha * 0.12;
        node.y += (origin.y - node.y) * alpha * 0.12;
        node.z += (origin.z - node.z) * alpha * 0.12;
        for (const other of physicsNodes) {
          if (other === node) continue;
          const dx = node.x - other.x;
          const dy = node.y - other.y;
          const dz = node.z - other.z;
          const length = Math.hypot(dx, dy, dz);
          if (length > 0 && length < 4) {
            const amount = (4 - length) * alpha * 0.08 / length;
            node.x += dx * amount;
            node.y += dy * amount;
            node.z += dz * amount;
          }
        }
      }
    });
    this.onPhase?.("initializing");
    await initialized;

    for (let tick = 0; tick <= this.maxTicks && !settled; tick += 1) {
      if (generation !== this.generation || this.stopped) {
        throw new LayoutCancelledError();
      }
      engine.tickFrame();
      if (tick === 0) this.onPhase?.("running");
      if (tick % 12 === 11) {
        const releaseTimer = own("timer");
        await new Promise<void>((resolve) => setTimeout(() => { releaseTimer(); resolve(); }, 0));
      }
    }

    if (generation !== this.generation || this.stopped) {
      throw new LayoutCancelledError();
    }

    const nextPositions: Record<string, LayoutPoint> = {};
    for (const node of graph.nodes) {
      nextPositions[node.id] = previous?.positions[node.id] ?? deterministicPoint(node.id);
    }
    for (const physicsNode of physicsNodes) {
      nextPositions[physicsNode.id] = finitePoint(
        physicsNode,
        nextPositions[physicsNode.id] ?? deterministicPoint(physicsNode.id),
      );
    }

    this.lastRunValue = {
      simulatedNodeIds: [...simulationIds].sort(),
      anchorNodeIds: [...this.anchorNodeIds].filter((id) => simulationIds.has(id)).sort(),
      tickCount,
      settled,
    };

    return {
      graphVersion: graph.graphVersion,
      communityVersion: graph.communityVersion,
      layoutVersion: graph.layoutVersion,
      positions: nextPositions,
      createdAt: SPIKE_CREATED_AT,
    };
    } finally {
      // Each request exclusively owns its engine, including a cancelled initialization.
      // Wait for the library's queued initialization before releasing generated objects.
      await initialized;
      disposeObjectTree(engine);
      engine.clear();
      releaseObject();
    }
    } finally { releaseTask(); }
  }

  stop(): void {
    this.stopped = true;
    this.generation += 1;
  }
}
