import { describe, expect, it } from "vitest";
import type { GraphViewState } from "@/contracts";
import { DeterministicLayoutAdapter } from "@/modules/layout/spike/deterministic-layout";
import { HOME_CAMERA } from "@/modules/interaction/spike/camera-transition";
import { createSpikeFixture } from "./fixture";
import { R3fSpikeRendererAdapter } from "./renderer-adapter";

const VIEW: GraphViewState = {
  selectedNodeId: null,
  focusNodeId: null,
  expandedCommunityIds: [],
  searchQuery: "",
  camera: HOME_CAMERA,
  lod: 1,
  history: [],
};

describe("M1 renderer adapter", () => {
  it("accepts an empty working set and diagnoses missing or non-finite coordinates", async () => {
    const fixture = createSpikeFixture(80);
    const layout = await new DeterministicLayoutAdapter().layout(fixture.baseGraph, null);
    const adapter = new R3fSpikeRendererAdapter(() => undefined);
    expect(() => adapter.render({ ...fixture.baseGraph, nodes: [], edges: [], bridges: [] },
      { ...layout, positions: {} }, VIEW)).not.toThrow();
    expect(() => adapter.render(fixture.baseGraph, { ...layout, positions: {} }, VIEW)).toThrow("坐标缺失");
    expect(() => adapter.render(fixture.baseGraph, {
      ...layout, positions: { ...layout.positions, "node-you": { x: NaN, y: 0, z: 0 } },
    }, VIEW)).toThrow();
  });
  it("publishes a contract-valid frame and keeps stable instance order", async () => {
    const fixture = createSpikeFixture(80);
    const layout = await new DeterministicLayoutAdapter().layout(fixture.baseGraph, null);
    const published: string[][] = [];
    const adapter = new R3fSpikeRendererAdapter((frame) => {
      published.push(frame.graph.nodes.map((node) => node.id));
    });
    adapter.render(fixture.baseGraph, layout, VIEW);
    expect(()=>adapter.render(fixture.baseGraph,layout,{...VIEW,focusNodeId:"node-english"})).toThrow("焦点不一致");
    expect(published[0]).toEqual(fixture.baseGraph.nodes.map((node) => node.id));
  });

  it("diagnoses version mismatch and refuses work after dispose", async () => {
    const fixture = createSpikeFixture(80);
    const layout = await new DeterministicLayoutAdapter().layout(fixture.baseGraph, null);
    const adapter = new R3fSpikeRendererAdapter(() => undefined);
    expect(() =>
      adapter.render({ ...fixture.baseGraph, layoutVersion: 99 }, layout, VIEW),
    ).toThrow("布局版本不匹配");
    adapter.dispose();
    expect(() => adapter.render(fixture.baseGraph, layout, VIEW)).toThrow("渲染适配器已释放");
  });
});
