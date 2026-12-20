import type {
  GraphRenderer,
  GraphViewState,
  LayoutSnapshot,
  VisibleGraph,
} from "@/contracts";
import { assertGraphLayoutVersions } from "@/modules/layout/spike/layout-validation";
import { LayoutSnapshotSchema, VisibleGraphSchema, GraphViewStateSchema } from "@/contracts";

export type SpikeRenderFrame = Readonly<{
  graph: VisibleGraph;
  layout: LayoutSnapshot;
  view: GraphViewState;
}>;

export class R3fSpikeRendererAdapter implements GraphRenderer {
  private disposed = false;

  constructor(private readonly publish: (frame: SpikeRenderFrame) => void) {}

  render(graph: VisibleGraph, layout: LayoutSnapshot, view: GraphViewState): void {
    if (this.disposed) {
      throw new Error("渲染适配器已释放");
    }
    assertGraphLayoutVersions(graph, layout);
    LayoutSnapshotSchema.parse(layout);
    VisibleGraphSchema.parse(graph);
    GraphViewStateSchema.parse(view);
    if (graph.focusNodeId !== view.focusNodeId) throw new Error("图与视图焦点不一致");
    const ids = new Set(graph.nodes.map((node) => node.id));
    if (ids.size !== graph.nodes.length || graph.nodes.some((node) => !layout.positions[node.id])) {
      throw new Error("节点身份重复或布局坐标缺失");
    }
    if (graph.edges.some((edge) => !ids.has(edge.sourceId) || !ids.has(edge.targetId))) {
      throw new Error("边引用了工作集外节点");
    }
    this.publish({ graph, layout, view });
  }

  dispose(): void {
    this.disposed = true;
  }
}
