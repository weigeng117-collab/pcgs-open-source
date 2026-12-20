import type ThreeForceGraph from "three-forcegraph";
import type { BackendFactory, Particle, Spring } from "./solver";
import { LayoutCancelledError } from "../basic/foundation";

export const candidateResources = { objects: 0, initializing: 0, realTicks: 0, generatedRenderObjects: 0 };
let loading: Promise<typeof import("three-forcegraph")> | null = null;
export function preloadCandidate() { return loading ??= import("three-forcegraph"); }

function disposeTree(graph: ThreeForceGraph<Particle, Spring>) {
  const seen = new Set<object>();
  graph.traverse(object => {
    const candidate = object as typeof object & { geometry?: { dispose(): void }; material?: { dispose(): void } | { dispose(): void }[] };
    const resources = [candidate.geometry, ...(Array.isArray(candidate.material) ? candidate.material : [candidate.material])];
    for (const resource of resources) if (resource && !seen.has(resource)) { seen.add(resource); resource.dispose(); }
  });
  graph.clear();
}

/** No renderer, no imported scene diagnostics, no autonomous simulation loop. */
export const threeBackend: BackendFactory = async (nodes, links, signal, alphaDecay) => {
  const { default: Constructor } = await preloadCandidate();
  if (signal.aborted) throw new LayoutCancelledError();
  const graph = new Constructor<Particle, Spring>();
  candidateResources.objects++; candidateResources.initializing++;
  let disposed = false, initialized = false, alpha = 1;
  const dispose = () => {
    if (disposed || !initialized) return;
    disposed = true;
    graph.onEngineTick(() => undefined).onEngineStop(() => undefined).onFinishUpdate(() => undefined);
    disposeTree(graph); candidateResources.objects--;
  };
  // No abort event callback can throw outside the owner's cleanup try/catch.
  // Pending initialization completes its queued update before it can be disposed.
  try {
    await new Promise<void>(resolve => {
      graph.nodeVisibility(false).linkVisibility(false).warmupTicks(0).cooldownTicks(Infinity).cooldownTime(Infinity)
        .d3AlphaMin(0).d3AlphaDecay(alphaDecay).d3VelocityDecay(0.4).onFinishUpdate(() => {
          if (initialized) return;
          initialized = true; candidateResources.initializing--; resolve();
        }).graphData({ nodes, links });
    });
    if (signal.aborted) throw new LayoutCancelledError();
    graph.traverse(object => { if ("geometry" in object || "material" in object) candidateResources.generatedRenderObjects++; });
    graph.onEngineTick(() => { candidateResources.realTicks++; });
    graph.d3Force("center", null);
    graph.d3Force("charge")?.strength(-0.4).distanceMax(8);
    graph.d3Force("link")?.distance(1.8).strength(0.18);
    const origins = new Map(nodes.map(n => [n.id, { x: n.x, y: n.y, z: n.z }]));
    graph.d3Force("bounded-tether", (value: number) => {
      alpha = value;
      for (const n of nodes) if (n.fx === undefined) { const p = origins.get(n.id)!; n.vx += (p.x-n.x)*value*0.04; n.vy += (p.y-n.y)*value*0.04; n.vz += (p.z-n.z)*value*0.04; }
    });
    return {
      tick() {
        if (disposed || signal.aborted) throw new LayoutCancelledError();
        const ticks = candidateResources.realTicks;
        graph.tickFrame();
        if (candidateResources.realTicks !== ticks + 1) throw new Error("候选未执行一次真实物理迭代");
        for (const n of nodes) if (n.fx === undefined) {
          const p = origins.get(n.id)!, distance = Math.hypot(n.x-p.x,n.y-p.y,n.z-p.z);
          if (distance > 2.5) { const scale = 2.5 / distance; n.x = p.x+(n.x-p.x)*scale; n.y=p.y+(n.y-p.y)*scale; n.z=p.z+(n.z-p.z)*scale; n.vx=n.vy=n.vz=0; }
        }
        return { alpha, speed: Math.max(0, ...nodes.map(n => Math.hypot(n.vx,n.vy,n.vz))) };
      },
      dispose,
    };
  } catch (error) { dispose(); throw error; }
};
