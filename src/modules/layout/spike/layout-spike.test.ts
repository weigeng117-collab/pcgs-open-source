import { describe, expect, it } from "vitest";
import { createSpikeFixture } from "@/modules/rendering/spike/fixture";
import { DeterministicLayoutAdapter } from "./deterministic-layout";

describe("M1 layout spike", () => {
  it("creates repeatable finite coordinates without mutating input", async () => {
    const fixture = createSpikeFixture(80);
    const before = structuredClone(fixture.baseGraph);
    const first = await new DeterministicLayoutAdapter().layout(fixture.baseGraph, null);
    const second = await new DeterministicLayoutAdapter().layout(fixture.baseGraph, null);
    expect(second).toEqual(first);
    expect(fixture.baseGraph).toEqual(before);
    expect(Object.values(first.positions).every((point) => Object.values(point).every(Number.isFinite))).toBe(true);
  });

  it("rejects incompatible snapshots and work after stop", async () => {
    const fixture = createSpikeFixture(80);
    const adapter = new DeterministicLayoutAdapter();
    const fixed = await adapter.layout(fixture.baseGraph, null);
    await expect(adapter.layout({ ...fixture.baseGraph, graphVersion: 2 }, fixed)).rejects.toThrow("旧布局快照");
    adapter.stop();
    await expect(adapter.layout(fixture.baseGraph, null)).rejects.toThrow("已停止");
  });
});
