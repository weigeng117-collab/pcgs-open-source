export type PerformanceSample = {
  durationMs: number;
  fps: number;
  frameTimeP50: number;
  frameTimeP95: number;
  drawCallsMax: number;
  visibleNodes: number;
  visibleEdges: number;
  labels: number;
  simulatedNodes: number;
};

function percentile(values: readonly number[], ratio: number): number {
  if (values.length === 0) {
    return 0;
  }
  const ordered = [...values].sort((a, b) => a - b);
  return ordered[Math.ceil((ordered.length - 1) * ratio)] ?? 0;
}

export class FramePerformanceCollector {
  private startedAt: number | null = null;
  private frameTimes: number[] = [];
  private drawCalls: number[] = [];

  begin(now = performance.now()): void {
    this.startedAt = now;
    this.frameTimes = [];
    this.drawCalls = [];
  }

  record(deltaSeconds: number, drawCalls: number): void {
    if (this.startedAt === null) {
      return;
    }
    this.frameTimes.push(deltaSeconds * 1_000);
    this.drawCalls.push(drawCalls);
  }

  end(
    counts: {
      visibleNodes: number;
      visibleEdges: number;
      labels: number;
      simulatedNodes: number;
    },
    now = performance.now(),
  ): PerformanceSample {
    if (this.startedAt === null) {
      throw new Error("性能采样尚未开始");
    }
    const durationMs = now - this.startedAt;
    const sample: PerformanceSample = {
      durationMs,
      fps: durationMs > 0 ? (this.frameTimes.length * 1_000) / durationMs : 0,
      frameTimeP50: percentile(this.frameTimes, 0.5),
      frameTimeP95: percentile(this.frameTimes, 0.95),
      drawCallsMax: this.drawCalls.length > 0 ? Math.max(...this.drawCalls) : 0,
      ...counts,
    };
    this.startedAt = null;
    return sample;
  }
}
