import { afterEach, describe, expect, it, vi } from "vitest";
import type { GraphNode, VisibleGraph } from "@/contracts";
import { createSnapshot } from "../basic/foundation";
import { LocalSolver, prepare, type Backend, type BackendFactory, type LocalOptions } from "./solver";

const time = "2026-09-09T00:00:00Z";
const n = (id: string, pinned = false): GraphNode => ({ id, title: id, canonicalKey: id, pinned, type: "concept", summary: "", importance: 0.5, confidence: 1, metadata: {} });
const graph = (): VisibleGraph => ({ graphVersion: 1, communityVersion: 1, layoutVersion: 1, nodes: [n("fixed", true), n("mobile"), n("remote")], edges: [{ id: "real-edge", sourceId: "fixed", targetId: "mobile", relationType: "related", weight: 1, confidence: 1, validFrom: time, validTo: null, txFrom: time, txTo: null, evidenceIds: [], metadata: {} }], bridges: [], supernodes: [], focusNodeId: null, lod: 2 });
const options: LocalOptions = { policy: { sourceId: "test", seed: "a", context: "local", previousTrust: "caller-attested", spawnRadius: 0.8, anchorRadius: 12 }, activeIds: ["mobile"], boundaryIds: ["fixed"], maxTicks: 40, maxMs: 5000, sliceMs: 8, alphaDecay: 0.06 };
const freeze = (v: unknown) => { if (v && typeof v === "object") { Object.values(v).forEach(freeze); Object.freeze(v); } };
afterEach(() => vi.useRealTimers());

describe("local lifecycle with injected backend (not real solver evidence)", () => {
  it("a preview consumer cannot mutate the final validated result", async () => {
    vi.useFakeTimers();const solver=new LocalSolver(options,async()=>({tick:()=>({alpha:0.001,speed:0}),dispose(){}}),(_r,p)=>{if(p)p.positions.mobile!.x=NaN;});
    const result=solver.layout(graph(),null);await vi.runAllTimersAsync();expect(Number.isFinite((await result).positions.mobile!.x)).toBe(true);
  });
  it("callback failure aborts delivery and clears the live backend", async () => {
    vi.useFakeTimers(); const dispose=vi.fn();
    const solver=new LocalSolver(options,async()=>({tick:()=>({alpha:0.001,speed:0}),dispose}),()=>{throw Error("preview consumer failed");});
    const result=solver.layout(graph(),null).catch(e=>e);await vi.runAllTimersAsync();
    expect((await result).message).toContain("preview consumer failed");expect(dispose).toHaveBeenCalledOnce();expect(solver.diagnostics().report?.phase).toBe("error");expect(Object.values(solver.resources)).toEqual([0,0,0,0]);
  });
  it("cleanup failure cannot be reported as a settled delivery", async () => {
    vi.useFakeTimers();const solver=new LocalSolver(options,async()=>({tick:()=>({alpha:0.001,speed:0}),dispose(){throw Error("injected cleanup failure");}}));
    const result=solver.layout(graph(),null).catch(e=>e);await vi.runAllTimersAsync();expect(await result).toBeInstanceOf(Error);expect(solver.diagnostics().report?.phase).toBe("error");
  });
  it("copies frozen inputs, preserves boundary/history, returns only a settled validated snapshot", async () => {
    vi.useFakeTimers(); const g = graph(), previous = createSnapshot(g, null, options.policy, time); previous.positions.hidden = { x: 9, y: 8, z: 7 }; freeze(g); freeze(previous);
    const before = JSON.stringify({ g, previous }); const dispose = vi.fn();
    const factory: BackendFactory = async nodes => ({ tick() { nodes.find(n => n.id === "mobile")!.x += 0.01; return { alpha: 0.001, speed: 0.001 }; }, dispose });
    const solver = new LocalSolver(options, factory); const result = solver.layout(g, previous); await vi.runAllTimersAsync(); const s = await result;
    expect(s.positions.fixed).toEqual(previous.positions.fixed); expect(s.positions.hidden).toEqual(previous.positions.hidden); expect(s.positions.mobile).not.toEqual(previous.positions.mobile);
    expect(JSON.stringify({ g, previous })).toBe(before); expect(dispose).toHaveBeenCalledOnce(); expect(solver.diagnostics().report?.phase).toBe("settled");
    expect(solver.resources).toEqual({ jobs: 0, timers: 0, loaders: 0, backends: 0 });
  });
  it("history may omit a new active node; spawn is exactly C01 before any tick", () => {
    const g = graph(), smaller = { ...g, nodes: g.nodes.filter(n => n.id !== "mobile"), edges: [] };
    const previous = createSnapshot(smaller, null, options.policy, time); const a = prepare(g, previous, options, time), b = createSnapshot(g, previous, options.policy, time);
    expect(a.particles.find(n => n.id === "mobile")).toMatchObject(b.positions.mobile!);
    a.particles[0]!.x += 7; expect(a.snapshot).toEqual(b);
  });
  for (const change of [
    (o: LocalOptions) => { o.activeIds = ["missing"]; },
    (o: LocalOptions) => { o.activeIds = ["fixed"]; },
    (o: LocalOptions) => { o.activeIds = ["mobile", "mobile"]; },
    (o: LocalOptions) => { o.boundaryIds = []; },
    (o: LocalOptions) => { o.boundaryIds = ["absent"]; },
    (o: LocalOptions) => { o.activeIds = Array.from({ length: 14 }, (_, i) => String(i)); },
  ]) it("rejects illegal active/boundary/budget references", () => { const o = structuredClone(options); change(o); expect(() => prepare(graph(), null, o, time)).toThrow(); });
  it("rejects incompatible versions, supernodes and unknown source", () => {
    const g = graph(), previous = createSnapshot(g, null, options.policy, time); previous.layoutVersion++;
    expect(() => prepare(g, previous, options, time)).toThrow(); previous.layoutVersion--;
    expect(() => prepare(g, previous, { ...options, policy: { ...options.policy, previousTrust: "unknown" } }, time)).toThrow("来源未知");
    g.supernodes = [{ id: "aggregate", communityId: "c", title: "聚合", memberCount: 1, importance: 1 }]; expect(() => prepare(g, null, options, time)).toThrow();
  });
  it("empty graph does not create a fake simulation", async () => {
    const factory = vi.fn(); const solver = new LocalSolver({ ...options, activeIds: [], boundaryIds: [] }, factory);
    await expect(solver.layout({ ...graph(), nodes: [], edges: [] }, null)).resolves.toMatchObject({ positions: {} }); expect(factory).not.toHaveBeenCalled(); expect(solver.diagnostics().report?.phase).toBe("empty");
  });
  it("budget exhaustion is not settled and cleans backend/timers", async () => {
    vi.useFakeTimers(); const dispose = vi.fn(); const solver = new LocalSolver({ ...options, maxTicks: 2 }, async () => ({ tick: () => ({ alpha: 1, speed: 1 }), dispose }));
    const result = solver.layout(graph(), null).catch(e => e); await vi.runAllTimersAsync(); expect((await result).name).toBe("SolverBudgetError"); expect(solver.diagnostics().report?.phase).toBe("budget"); expect(dispose).toHaveBeenCalledOnce(); expect(solver.resources.timers).toBe(0);
  });
  for (const corrupt of ["throw", "coordinate", "boundary", "state"]) it(`rejects ${corrupt}, clears resources, never publishes bad preview`, async () => {
    vi.useFakeTimers(); const dispose = vi.fn(), preview = vi.fn();
    const solver = new LocalSolver(options, async nodes => ({ tick() { if (corrupt === "throw") throw Error("injected"); if (corrupt === "coordinate") nodes[1]!.x = NaN; if (corrupt === "boundary") nodes[0]!.x++; return { alpha: corrupt === "state" ? NaN : 0.001, speed: 0 }; }, dispose }), preview);
    const p = solver.layout(graph(), null).catch(e => e); await vi.runAllTimersAsync(); expect(await p).toBeInstanceOf(Error); expect(preview).not.toHaveBeenCalled(); expect(dispose).toHaveBeenCalledOnce(); expect(solver.resources).toEqual({ jobs: 0, timers: 0, loaders: 0, backends: 0 });
  });
  it("stop while running cancels scheduled callbacks and can restart", async () => {
    vi.useFakeTimers(); const tick = vi.fn(() => ({ alpha: 1, speed: 1 })), dispose = vi.fn(); const solver = new LocalSolver(options, async () => ({ tick, dispose }));
    const p = solver.layout(graph(), null).catch(e => e); await vi.advanceTimersByTimeAsync(30); solver.stop(); const count = tick.mock.calls.length; await vi.runAllTimersAsync(); expect(tick).toHaveBeenCalledTimes(count); expect((await p).name).toBe("LayoutCancelledError"); expect(dispose).toHaveBeenCalledOnce();
    const next = solver.layout(graph(), null).catch(e => e); await vi.advanceTimersByTimeAsync(10); solver.stop(); await next; expect(tick.mock.calls.length).toBeGreaterThan(count);
  });
  for (const late of ["success", "failure"]) it(`superseded initializer late ${late} cannot override the new result`, async () => {
    vi.useFakeTimers(); let resolve!: (b: Backend) => void, reject!: (e: Error) => void; let calls = 0; const staleDispose = vi.fn();
    const factory: BackendFactory = async () => { if (++calls === 1) return new Promise<Backend>((yes, no) => { resolve = yes; reject = no; }); return { tick: () => ({ alpha: 0.001, speed: 0 }), dispose() {} }; };
    const solver = new LocalSolver(options, factory); const old = solver.layout(graph(), null).catch(e => e); await vi.advanceTimersByTimeAsync(0); const fresh = solver.layout(graph(), null); await vi.advanceTimersByTimeAsync(100); await fresh;
    const report = solver.diagnostics().report;
    if (late === "success") resolve({ tick: () => ({ alpha: 1, speed: 1 }), dispose: staleDispose }); else reject(Error("late"));
    await vi.runAllTimersAsync(); expect((await old).name).toBe("LayoutCancelledError"); expect(solver.diagnostics().report).toEqual(report); expect(solver.resources.loaders).toBe(0); if (late === "success") expect(staleDispose).toHaveBeenCalledOnce();
  });
  it("deadline cancels a slow initializer and disposes a late backend", async () => {
    vi.useFakeTimers(); let resolve!: (b: Backend) => void; const dispose = vi.fn(); const solver = new LocalSolver({ ...options, maxMs: 10 }, async () => new Promise<Backend>(yes => { resolve = yes; }));
    const p = solver.layout(graph(), null).catch(e => e); await vi.advanceTimersByTimeAsync(11); expect((await p).name).toBe("SolverBudgetError"); resolve({ tick: () => ({ alpha: 1, speed: 1 }), dispose }); await vi.runAllTimersAsync(); expect(dispose).toHaveBeenCalledOnce(); expect(solver.resources.loaders).toBe(0);
  });
});
