import type { LayoutEngine, LayoutPoint, LayoutSnapshot, VisibleGraph } from "@/contracts";
import { createSnapshot, LayoutCancelledError, validateCurrentSnapshot, type FoundationPolicy } from "../basic/foundation";

export type Particle = LayoutPoint & { id: string; vx: number; vy: number; vz: number; fx?: number; fy?: number; fz?: number };
export type Spring = { id: string; source: string | Particle; target: string | Particle };
export type Backend = { tick(): { alpha: number; speed: number }; dispose(): void };
export type BackendFactory = (nodes: Particle[], edges: Spring[], signal: AbortSignal, alphaDecay: number) => Promise<Backend>;
export type LocalOptions = {
  policy: FoundationPolicy; activeIds: readonly string[]; boundaryIds: readonly string[];
  maxTicks: number; maxMs: number; sliceMs: number; alphaDecay: number;
};
export type Phase = "idle" | "loading" | "running" | "settled" | "budget" | "stopped" | "error" | "empty";
export type RunReport = { request: number; phase: Phase; ticks: number; alpha: number; speed: number; tickMs: number; maxTickMs: number; elapsedMs: number; stopLatencyMs: number | null; active: number; boundary: number; localEdges: number; movedIds: string[]; before: Record<string, LayoutPoint>; after: Record<string, LayoutPoint>; error: string | null };
export class SolverBudgetError extends Error { constructor() { super("局部求解预算耗尽，未声明收敛"); this.name = "SolverBudgetError"; } }

export function prepare(graph: VisibleGraph, previous: LayoutSnapshot | null, options: LocalOptions, time: string) {
  const snapshot = createSnapshot(graph, previous, options.policy, time);
  const active = new Set(options.activeIds), boundary = new Set(options.boundaryIds);
  if (active.size !== options.activeIds.length || boundary.size !== options.boundaryIds.length) throw new Error("局部 ID 重复");
  if (active.size + boundary.size > 13) throw new Error("局部总工作集超过 13");
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  for (const id of active) if (!nodes.has(id) || boundary.has(id) || nodes.get(id)!.pinned) throw new Error("活动 ID 悬空、固定或 pinned");
  for (const id of boundary) if (!nodes.has(id)) throw new Error("边界 ID 悬空");
  const local = new Set([...active, ...boundary]);
  for (const e of graph.edges) if ((active.has(e.sourceId) && !local.has(e.targetId)) || (active.has(e.targetId) && !local.has(e.sourceId))) throw new Error("活动节点缺少真实连接的固定边界");
  const particles: Particle[] = [...local].sort().map(id => { const p = snapshot.positions[id]!; return { id, ...p, vx: 0, vy: 0, vz: 0, ...(boundary.has(id) ? { fx: p.x, fy: p.y, fz: p.z } : {}) }; });
  const springs: Spring[] = graph.edges.filter(e => local.has(e.sourceId) && local.has(e.targetId)).map(e => ({ id: e.id, source: e.sourceId, target: e.targetId })).sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  return { snapshot, particles, springs };
}

type Job = { controller: AbortController; backend: Backend | null; timer: ReturnType<typeof setTimeout> | null; deadline: ReturnType<typeof setTimeout> | null; reject: (error: Error) => void; done: boolean; start: number; report: RunReport };
export class LocalSolver implements LayoutEngine {
  private generation = 0;
  private job: Job | null = null;
  private options: LocalOptions;
  private report: RunReport | null = null;
  readonly resources = { jobs: 0, timers: 0, loaders: 0, backends: 0 };
  constructor(options: LocalOptions, private readonly factory: BackendFactory, private readonly progress?: (report: RunReport, preview: LayoutSnapshot | null) => void) {
    if (!Number.isInteger(options.maxTicks) || options.maxTicks < 1 || options.maxTicks > 10000 || !Number.isFinite(options.maxMs) || options.maxMs < 1 || options.maxMs > 60000 || !Number.isInteger(options.sliceMs) || options.sliceMs < 1 || options.sliceMs > 32 || !Number.isFinite(options.alphaDecay) || options.alphaDecay < 0.001 || options.alphaDecay > 0.2) throw new Error("局部求解预算配置不合法");
    this.options = structuredClone(options);
  }
  diagnostics() { return { report: this.report ? structuredClone(this.report) : null, resources: { ...this.resources } }; }
  private emit(job: Job, preview: LayoutSnapshot | null = null) {
    if (job !== this.job || job.done) return;
    job.report.elapsedMs = performance.now() - job.start;
    this.report = structuredClone(job.report);
    this.progress?.(structuredClone(job.report), preview ? structuredClone(preview) : null);
  }
  private release(job: Job) {
    if (job.done) return;
    job.done = true;
    for (const key of ["timer", "deadline"] as const) if (job[key] !== null) { clearTimeout(job[key]); job[key] = null; this.resources.timers--; }
    job.controller.abort();
    if (job.backend) { try { job.backend.dispose(); } catch (error) { job.report.phase = "error"; job.report.error = `释放失败：${String(error)}`; } finally { job.backend = null; this.resources.backends--; } }
    this.resources.jobs--;
    if (this.job === job) this.report = structuredClone(job.report);
  }
  stop(): void {
    const job = this.job;
    if (!job || job.done) return;
    const start = performance.now();
    job.report.phase = "stopped";
    this.release(job);
    job.report.stopLatencyMs = performance.now() - start;
    job.report.elapsedMs = performance.now() - job.start;
    this.report = structuredClone(job.report);
    job.reject(new LayoutCancelledError());
  }
  layout(input: VisibleGraph, previous: LayoutSnapshot | null): Promise<LayoutSnapshot> {
    this.stop();
    const request = ++this.generation;
    const report: RunReport = { request, phase: "loading", ticks: 0, alpha: 1, speed: 0, tickMs: 0, maxTickMs: 0, elapsedMs: 0, stopLatencyMs: null, active: this.options.activeIds.length, boundary: this.options.boundaryIds.length, localEdges: 0, movedIds: [], before: {}, after: {}, error: null };
    this.report = report;
    let graph: VisibleGraph, prepared: ReturnType<typeof prepare>;
    try { graph = structuredClone(input); prepared = prepare(graph, previous, this.options, new Date().toISOString()); }
    catch (error) { report.phase = "error"; report.error = String(error); return Promise.reject(error); }
    const { snapshot, particles, springs } = prepared;
    report.localEdges = springs.length;
    report.before = Object.fromEntries(particles.map(n => [n.id, { x: n.x, y: n.y, z: n.z }]));
    if (!particles.length || !this.options.activeIds.length) { report.phase = "empty"; return Promise.resolve(snapshot); }
    return new Promise((resolve, reject) => {
      const job: Job = { controller: new AbortController(), backend: null, timer: null, deadline: null, reject, done: false, start: performance.now(), report };
      this.job = job; this.resources.jobs++;
      const fail = (error: unknown, phase: Phase = "error") => {
        if (job.done || this.job !== job) return;
        report.phase = phase; report.error = String(error); report.elapsedMs = performance.now() - job.start;
        this.report = structuredClone(report);
        this.release(job); reject(error);
      };
      this.resources.timers++;
      job.deadline = setTimeout(() => { job.deadline = null; this.resources.timers--; fail(new SolverBudgetError(), "budget"); }, this.options.maxMs);
      this.resources.loaders++;
      let stable = 0;
      const step = () => {
        job.timer = null; this.resources.timers--;
        if (job.done || this.job !== job) return;
        try {
          const start = performance.now(), state = job.backend!.tick(), duration = performance.now() - start;
          report.ticks++; report.alpha = state.alpha; report.speed = state.speed; report.tickMs += duration; report.maxTickMs = Math.max(report.maxTickMs, duration);
          if (!Number.isFinite(state.alpha) || !Number.isFinite(state.speed)) throw new Error("求解状态非有限");
          const next = structuredClone(snapshot);
          for (const n of particles) {
            if (![n.x, n.y, n.z, n.vx, n.vy, n.vz].every(Number.isFinite)) throw new Error("求解坐标/速度非有限");
            if (n.fx !== undefined && (n.x !== n.fx || n.y !== n.fy || n.z !== n.fz)) throw new Error("固定边界发生移动");
            next.positions[n.id] = { x: n.x, y: n.y, z: n.z };
          }
          validateCurrentSnapshot(graph, next);
          report.after = Object.fromEntries(particles.map(n => [n.id, { x: n.x, y: n.y, z: n.z }]));
          report.movedIds = particles.filter(n => { const p = report.before[n.id]!; return Math.hypot(n.x-p.x,n.y-p.y,n.z-p.z) > 1e-5; }).map(n => n.id);
          stable = state.alpha < 0.005 && state.speed < 0.002 ? stable + 1 : 0;
          report.phase = stable >= 8 ? "settled" : "running";
          if (report.ticks % 6 === 0 || stable >= 8) this.emit(job, next);
          if (job.done || this.job !== job) return;
          if (stable >= 8) { report.elapsedMs = performance.now() - job.start; this.release(job); if (job.report.error) reject(new Error(job.report.error)); else resolve(next); return; }
          if (report.ticks >= this.options.maxTicks) { fail(new SolverBudgetError(), "budget"); return; }
          this.resources.timers++; job.timer = setTimeout(step, this.options.sliceMs);
        } catch (error) { fail(error); }
      };
      Promise.resolve().then(() => this.factory(particles, springs, job.controller.signal, this.options.alphaDecay)).then(backend => {
        this.resources.loaders--;
        if (job.done || this.job !== job) { backend.dispose(); return; }
        job.backend = backend; this.resources.backends++;
        this.resources.timers++; job.timer = setTimeout(step, this.options.sliceMs);
      }, error => { this.resources.loaders--; fail(error); }).catch(error => fail(error));
    });
  }
}
