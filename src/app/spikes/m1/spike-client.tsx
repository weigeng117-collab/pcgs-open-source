"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type {
  CameraState,
  GraphViewState,
  LayoutSnapshot,
  VisibleGraph,
} from "@/contracts";
import {
  DeterministicLayoutAdapter,
} from "@/modules/layout/spike/deterministic-layout";
import {
  LayoutCancelledError,
  LocalForceLayoutAdapter,
  preloadForceGraph,
} from "@/modules/layout/spike/force-layout";
import { measureLandmarkDisplacement } from "@/modules/layout/spike/metrics";
import { HOME_CAMERA } from "@/modules/interaction/spike/camera-transition";
import {
  GraphScene,
  sceneDiagnostics,
  recordTrajectory,
  reproduceLegacyCamera,
  type SpikeSceneHandle,
} from "@/modules/rendering/spike/graph-scene";
import {
  CANONICAL_PATH_IDS,
  createSpikeFixture,
  displayNodeName,
  REMOTE_LANDMARK_IDS,
} from "@/modules/rendering/spike/fixture";
import type { PerformanceSample } from "@/modules/rendering/spike/performance-monitor";
import {
  R3fSpikeRendererAdapter,
  type SpikeRenderFrame,
} from "@/modules/rendering/spike/renderer-adapter";
import styles from "./spike.module.css";
import { freezeInput, own, resourceSnapshot } from "@/modules/rendering/spike/lifecycle";
import { runBoundaryChecks } from "@/modules/layout/spike/boundary-checks";

type SpikeSnapshot = {
  ready: boolean;
  selectedNodeId: string | null;
  focusNodeId: string | null;
  layoutMode: string;
  storedNodes: number;
  visibleNodes: number;
  visibleEdges: number;
  labels: number;
  simulatedNodes: number;
  forceTicks: number;
  bridgeVisible: boolean;
  settleMs: number;
  landmarkMedian: number;
  landmarkP95: number;
  simulatedNodeIds: readonly string[];
  anchorNodeIds: readonly string[];
  settled: boolean;
  graphFocusNodeId: string | null;
  inputUnchanged: boolean | null;
};

declare global {
  interface Window {
    __M1_SPIKE__?: {
      beginMeasurement(): void;
      endMeasurement(): PerformanceSample;
      snapshot(): SpikeSnapshot;
      diagnostics(): ReturnType<typeof sceneDiagnostics>;
      resources(): ReturnType<typeof resourceSnapshot>;
      recordTrajectory(recording: boolean): void;
      reproduceLegacyCamera(): void;
      setMounted(mounted: boolean): void;
      runLocalForce(): Promise<void>;
      boundaryChecks(): ReturnType<typeof runBoundaryChecks>;
    };
  }
}

function initialView(): GraphViewState {
  return {
    selectedNodeId: null,
    focusNodeId: null,
    expandedCommunityIds: [],
    searchQuery: "",
    camera: HOME_CAMERA,
    lod: 1,
    history: [],
  };
}

function renderOnce(
  graph: VisibleGraph,
  layout: LayoutSnapshot,
  view: GraphViewState,
  publish: (frame: SpikeRenderFrame) => void,
): void {
  const adapter = new R3fSpikeRendererAdapter(publish);
  try {
    adapter.render({ ...graph, focusNodeId: view.focusNodeId }, layout, view);
  } finally {
    adapter.dispose();
  }
}

const desktopFixture = createSpikeFixture(180);
const mobileFixture = createSpikeFixture(120);

export function M1SpikeClient() {
  const [visibleBudget, setVisibleBudget] = useState(180);
  const fixture = visibleBudget === 120 ? mobileFixture : desktopFixture;
  const [frame, setFrame] = useState<SpikeRenderFrame | null>(null);
  const frameRef = useRef<SpikeRenderFrame | null>(null);
  const [layoutMode, setLayoutMode] = useState("确定性坐标");
  const [status, setStatus] = useState("正在建立确定性场景…");
  const [error, setError] = useState<string | null>(null);
  const [simulatedNodes, setSimulatedNodes] = useState(0);
  const [forceTicks, setForceTicks] = useState(0);
  const [settleMs, setSettleMs] = useState(0);
  const [landmarkMetrics, setLandmarkMetrics] = useState({ median: 0, p95: 0 });
  const [reducedMotion, setReducedMotion] = useState(false);
  const sceneRef = useRef<SpikeSceneHandle>(null);
  const forceAdapterRef = useRef<LocalForceLayoutAdapter | null>(null);
  const requestTokenRef = useRef(0);
  const [mounted, setMounted] = useState(true);
  const inputUnchanged = useRef<boolean | null>(null);

  useEffect(() => {
    const media = window.matchMedia("(max-width: 700px)");
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => {
      setVisibleBudget(media.matches ? 120 : 180);
      setReducedMotion(motion.matches);
    };
    update();
    media.addEventListener("change", update);
    motion.addEventListener("change", update);
    const releaseMedia = own("listener"), releaseMotion = own("listener");
    return () => {
      media.removeEventListener("change", update);
      motion.removeEventListener("change", update);
      releaseMedia(); releaseMotion();
    };
  }, []);

  useEffect(() => {
    const token = ++requestTokenRef.current;
    forceAdapterRef.current?.stop();
    forceAdapterRef.current = null;
    const adapter = new DeterministicLayoutAdapter();
    const view = initialView();
    void preloadForceGraph().then(() => adapter.layout(fixture.baseGraph, null)).then((layout) => {
      if (token !== requestTokenRef.current) {
        return;
      }
      renderOnce(fixture.baseGraph, layout, view, (next) => {
        frameRef.current = next;
        setFrame(next);
      });
      setLayoutMode("确定性坐标");
      setSimulatedNodes(0);
      setForceTicks(0);
      setSettleMs(0);
      setLandmarkMetrics({ median: 0, p95: 0 });
      setStatus("场景已就绪：点按节点选中，再点一次聚焦；拖动可环绕观察。");
    }).catch((cause: unknown) => {
      if (token !== requestTokenRef.current) return;
      setError(cause instanceof Error ? cause.message : "无法建立实验场景");
    });
    const requests = requestTokenRef;
    return () => { ++requests.current; adapter.stop(); };
  }, [fixture]);

  useEffect(() => () => {
    ++requestTokenRef.current;
    forceAdapterRef.current?.stop();
  }, []);

  function publishView(nextView: GraphViewState): void {
    const current = frameRef.current;
    if (!current) {
      return;
    }
    renderOnce(
      { ...current.graph, focusNodeId: nextView.focusNodeId },
      current.layout,
      nextView,
      (next) => {
        frameRef.current = next;
        setFrame(next);
      },
    );
  }

  function focusNode(nodeId: string): void {
    const current = frameRef.current;
    const point = current?.layout.positions[nodeId];
    if (!current || !point) {
      return;
    }
    const nextView: GraphViewState = {
      ...current.view,
      selectedNodeId: nodeId,
      focusNodeId: nodeId,
      camera: current.view.camera,
      history: [
        ...current.view.history,
        {
          focusNodeId: current.view.focusNodeId,
          camera: current.view.camera,
          lod: current.view.lod,
        },
      ].slice(-3),
    };
    publishView(nextView);
    const node = current.graph.nodes.find((candidate) => candidate.id === nodeId);
    setStatus(`${node ? displayNodeName(node) : nodeId} 已成为焦点；原焦点保留为上下文。`);
  }

  function handlePick(nodeId: string): void {
    const current = frameRef.current;
    if (!current) {
      return;
    }
    if (current.view.selectedNodeId === nodeId) {
      focusNode(nodeId);
      return;
    }
    publishView({ ...current.view, selectedNodeId: nodeId });
    const node = current.graph.nodes.find((candidate) => candidate.id === nodeId);
    setStatus(`${node ? displayNodeName(node) : nodeId} 已选中；再次点按可平滑聚焦。`);
  }

  function updateCamera(camera: CameraState): void {
    const current = frameRef.current;
    if (!current) {
      return;
    }
    frameRef.current = {
      ...current,
      view: { ...current.view, camera },
    };
  }

  async function runFixedLayout(): Promise<void> {
    const current = frameRef.current;
    if (!current) {
      return;
    }
    const token = ++requestTokenRef.current;
    forceAdapterRef.current?.stop();
    forceAdapterRef.current = null;
    setStatus("正在切换到确定性坐标…");
    setError(null);
    try {
      const layout = await new DeterministicLayoutAdapter().layout(current.graph, null);
      if (token !== requestTokenRef.current) {
        return;
      }
      renderOnce(current.graph, layout, frameRef.current?.view ?? current.view, (next) => {
        frameRef.current = next;
        setFrame(next);
      });
      setLayoutMode("确定性坐标");
      setSimulatedNodes(0);
      setForceTicks(0);
      setSettleMs(0);
      setLandmarkMetrics({ median: 0, p95: 0 });
      setStatus("固定布局已恢复；渲染器未更换。");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "确定性布局失败");
    }
  }

  async function runLocalForce(): Promise<void> {
    const current = frameRef.current;
    if (!current) {
      return;
    }
    const token = ++requestTokenRef.current;
    forceAdapterRef.current?.stop();
    const graph = current.graph.layoutVersion === 1 ? fixture.expandedGraph : current.graph;
    const activeIds = [
      "node-sea-english",
      "node-sea-career",
      ...fixture.addedNodeIds,
    ];
    const adapter = new LocalForceLayoutAdapter({
      activeNodeIds: activeIds,
      anchorNodeIds: ["node-english"],
      maxTicks: 96,
    });
    forceAdapterRef.current = adapter;
    const startedAt = performance.now();
    setStatus("正在私有物理对象中求解局部邻域…");
    setError(null);
    try {
      const inputBefore = JSON.stringify([graph,current.layout,fixture.storedGraph]);
      freezeInput(graph); freezeInput(current.layout); freezeInput(fixture.storedGraph);
      const layout = await adapter.layout(graph, current.layout);
      inputUnchanged.current = inputBefore === JSON.stringify([graph,current.layout,fixture.storedGraph]);
      if (token !== requestTokenRef.current) {
        return;
      }
      const elapsed = performance.now() - startedAt;
      const displacement = measureLandmarkDisplacement(
        current.layout,
        layout,
        REMOTE_LANDMARK_IDS,
      );
      renderOnce(graph, layout, frameRef.current?.view ?? current.view, (next) => {
        frameRef.current = next;
        setFrame(next);
      });
      setLayoutMode("局部力学布局");
      setSimulatedNodes(adapter.lastRun?.simulatedNodeIds.length ?? 0);
      setForceTicks(adapter.lastRun?.tickCount ?? 0);
      setSettleMs(elapsed);
      setLandmarkMetrics({ median: displacement.median, p95: displacement.p95 });
      setStatus("局部节点已加入并稳定；物理循环停止，远端地标坐标保持不变。");
    } catch (cause) {
      if (!(cause instanceof LayoutCancelledError)) {
        setError(cause instanceof Error ? cause.message : "局部布局失败");
      }
    }
  }

  function goHome(): void {
    const current = frameRef.current;
    if (!current) {
      return;
    }
    publishView({
      ...current.view,
      selectedNodeId: null,
      focusNodeId: null,
      camera: HOME_CAMERA,
      history: [],
    });
    setStatus("正在回到总览；仍处于同一三维场景。");
  }

  useEffect(() => {
    window.__M1_SPIKE__ = {
      diagnostics: sceneDiagnostics,
      resources: resourceSnapshot,
      recordTrajectory,
      reproduceLegacyCamera,
      setMounted(value) {
        if (!value) { ++requestTokenRef.current; forceAdapterRef.current?.stop(); }
        setMounted(value);
      },
      runLocalForce,
      boundaryChecks: () => runBoundaryChecks(fixture),
      beginMeasurement() {
        sceneRef.current?.beginMeasurement();
      },
      endMeasurement() {
        if (!sceneRef.current) {
          throw new Error("WebGL 场景尚未就绪");
        }
        return sceneRef.current.endMeasurement(simulatedNodes);
      },
      snapshot() {
        const current = frameRef.current;
        return {
          ready: current !== null,
          selectedNodeId: current?.view.selectedNodeId ?? null,
          focusNodeId: current?.view.focusNodeId ?? null,
          layoutMode,
          storedNodes: fixture.storedGraph.nodes.length,
          visibleNodes: current?.graph.nodes.length ?? 0,
          visibleEdges: current?.graph.edges.length ?? 0,
          labels: current?.graph.nodes.filter((node) => node.pinned).length ?? 0,
          simulatedNodes,
          forceTicks,
          bridgeVisible: (current?.graph.bridges.length ?? 0) > 0,
          settleMs,
          landmarkMedian: landmarkMetrics.median,
          landmarkP95: landmarkMetrics.p95,
          simulatedNodeIds: forceAdapterRef.current?.lastRun?.simulatedNodeIds ?? [],
          anchorNodeIds: forceAdapterRef.current?.lastRun?.anchorNodeIds ?? [],
          settled: forceAdapterRef.current?.lastRun?.settled ?? false,
          graphFocusNodeId: current?.graph.focusNodeId ?? null,
          inputUnchanged: inputUnchanged.current,
        };
      },
    };
    return () => {
      delete window.__M1_SPIKE__;
    };
  });

  const selectedNode = frame?.graph.nodes.find((node) => node.id === frame.view.selectedNodeId);
  const focusedNode = frame?.graph.nodes.find((node) => node.id === frame.view.focusNodeId);

  return (
    <main className={styles.spikePage}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>M1 · 渲染与布局交互实验</p>
          <h1>连续认知空间实验</h1>
          <p className={styles.intro}>
            固定实验数据、同一场景。验证批量三维渲染、稳定身份、局部布局与可中断取景，不代表正式 M1 已完成。
          </p>
        </div>
        <Link className={styles.homeLink} href="/">返回工程首页</Link>
      </header>

      <section className={styles.workspace} aria-label="三维认知空间实验">
        <div className={styles.scenePanel}>
          {frame && mounted ? (
            <GraphScene
              ref={sceneRef}
              frame={frame}
              reducedMotion={reducedMotion}
              onPick={handlePick}
              onCameraChange={updateCamera}
            />
          ) : (
            <div className={styles.loading}>{mounted ? "正在初始化三维场景…" : "场景已卸载"}</div>
          )}
          <div className={styles.sceneCaption} data-m1-occluder>
            <span>固定实验数据 · 一千节点</span>
            <span>拖动 · 环绕</span>
            <span>点按两次 · 聚焦</span>
          </div>
        </div>

        <aside className={styles.controls} aria-label="实验控制" data-m1-controls data-m1-occluder>
          <div className={styles.controlBlock}>
            <p className={styles.controlLabel}>认知路径</p>
            <div className={styles.pathButtons}>
              {CANONICAL_PATH_IDS.map((nodeId, index) => {
                const node = frame?.graph.nodes.find((candidate) => candidate.id === nodeId);
                return (
                  <button key={nodeId} type="button" onClick={() => focusNode(nodeId)}>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    {node ? displayNodeName(node) : "加载中"}
                  </button>
                );
              })}
            </div>
          </div>

          <div className={styles.controlBlock}>
            <p className={styles.controlLabel}>布局边界</p>
            <div className={styles.actionGrid}>
              <button type="button" onClick={() => void runFixedLayout()}>确定性布局</button>
              <button type="button" onClick={() => void runLocalForce()}>加入局部节点</button>
              <button type="button" onClick={goHome}>回到总览</button>
            </div>
          </div>

          <div className={styles.readout} aria-live="polite">
            <p>{error ? `错误：${error}` : status}</p>
            <dl>
              <div><dt>布局</dt><dd data-testid="layout-mode">{layoutMode}</dd></div>
              <div><dt>已选</dt><dd data-testid="selected-node">{selectedNode ? displayNodeName(selectedNode) : "—"}</dd></div>
              <div><dt>焦点</dt><dd data-testid="focused-node">{focusedNode ? displayNodeName(focusedNode) : "总览"}</dd></div>
              <div><dt>存储 / 可见节点</dt><dd>{fixture.storedGraph.nodes.length} / {frame?.graph.nodes.length ?? 0}</dd></div>
              <div><dt>模拟节点 / 迭代</dt><dd data-testid="simulation-count">{simulatedNodes} / {forceTicks}</dd></div>
              <div><dt>稳定耗时</dt><dd>{settleMs.toFixed(1)} 毫秒</dd></div>
              <div><dt>地标位移中位 / 95分位</dt><dd>{landmarkMetrics.median.toFixed(4)} / {landmarkMetrics.p95.toFixed(4)}</dd></div>
              <div><dt>桥接关系</dt><dd data-testid="bridge-status">{frame?.graph.bridges.length ? "保留" : "缺失"}</dd></div>
            </dl>
          </div>
        </aside>
      </section>
    </main>
  );
}
