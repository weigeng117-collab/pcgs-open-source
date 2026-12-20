import { createSpikeFixture } from "@/modules/rendering/spike/fixture";
import { freezeInput, resourceSnapshot } from "@/modules/rendering/spike/lifecycle";
import { DeterministicLayoutAdapter } from "./deterministic-layout";
import { LayoutCancelledError, LocalForceLayoutAdapter } from "./force-layout";

// Browser-only diagnostic: real engine and immutable input; no mock simulation.
export async function runBoundaryChecks(fixture: ReturnType<typeof createSpikeFixture>) {
  const graph = freezeInput(structuredClone(fixture.expandedGraph));
  const previous = freezeInput(await new DeterministicLayoutAdapter().layout(fixture.baseGraph,null));
  const before = JSON.stringify([graph,previous]);
  const options = { activeNodeIds: ["node-sea-english","node-sea-career",...fixture.addedNodeIds], anchorNodeIds:["node-english"],maxTicks:96 };
  const cases: Array<{name:string;outcomes:string[];ticks:number;resources:ReturnType<typeof resourceSnapshot>}> = [];
  const outcome = (result: PromiseSettledResult<unknown>) => result.status === "fulfilled" ? "settled" : result.reason instanceof LayoutCancelledError ? "cancelled" : String(result.reason);
  for (const phase of ["initializing","running"] as const) {
    const adapter = new LocalForceLayoutAdapter({...options,onPhase: (current) => {if(current===phase)adapter.stop();}});
    const results = await Promise.allSettled([adapter.layout(graph,previous)]);
    cases.push({name:`stop-${phase}`,outcomes:results.map(outcome),ticks:adapter.lastRun?.tickCount ?? 0,resources:resourceSnapshot()});
  }
  let newest: Promise<unknown> | undefined;
  let requested = false;
  const adapter = new LocalForceLayoutAdapter({...options,onPhase: (phase) => {
    if(phase === "running" && !requested) { requested=true; newest=adapter.layout(graph,previous); }
  }});
  const oldest = await Promise.allSettled([adapter.layout(graph,previous)]);
  const latest = await Promise.allSettled([newest]);
  cases.push({name:"latest-request-wins",outcomes:[...oldest,...latest].map(outcome),ticks:adapter.lastRun?.tickCount ?? 0,resources:resourceSnapshot()});
  adapter.stop();
  return {cases,inputUnchanged:before===JSON.stringify([graph,previous]),graphFrozen:Object.isFrozen(graph.nodes[0]),previousFrozen:Object.isFrozen(previous.positions["node-english"]),nodes:graph.nodes.length,edges:graph.edges.length};
}
