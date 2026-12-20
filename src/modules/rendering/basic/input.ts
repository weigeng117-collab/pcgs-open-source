import { VisibleGraphSchema, LayoutSnapshotSchema, GraphViewStateSchema, type GraphRenderer, type VisibleGraph, type LayoutSnapshot, type GraphViewState } from "@/contracts";

export type Presentation = { mobile: boolean; nodeLimit: number; labelLimit: number; labelIds: readonly string[] };
export type BasicFrame = { graph: VisibleGraph; layout: LayoutSnapshot; view: GraphViewState; presentation: Presentation };
export function validateInput(graph: VisibleGraph, layout: LayoutSnapshot, view: GraphViewState, presentation: Presentation): BasicFrame {
  const { mobile, nodeLimit, labelLimit } = presentation;
  if (!Number.isInteger(nodeLimit) || nodeLimit < 1 || nodeLimit > (mobile ? 120 : 180) || !Number.isInteger(labelLimit) || labelLimit < 1 || labelLimit > (mobile ? 35 : 80)) throw new Error("呈现预算配置不合法");
  if (!VisibleGraphSchema.safeParse(graph).success || !LayoutSnapshotSchema.safeParse(layout).success || !GraphViewStateSchema.safeParse(view).success) throw new Error("图输入不合法：请检查坐标和必需字段");
  if (graph.supernodes.length) throw new Error("基础渲染器不支持聚合节点");
  if (graph.nodes.length > nodeLimit) throw new Error("节点数量超过呈现预算，输入已拒绝");
  for (const key of ["graphVersion", "communityVersion", "layoutVersion"] as const) if (graph[key] !== layout[key]) throw new Error("图与坐标版本不匹配");
  const ids = new Set(graph.nodes.map(node => node.id));
  if (ids.size !== graph.nodes.length) throw new Error("节点身份重复");
  if (graph.nodes.some(node => !layout.positions[node.id])) throw new Error("节点坐标缺失");
  const edgeIds = new Set(graph.edges.map(edge => edge.id));
  if (edgeIds.size !== graph.edges.length) throw new Error("边身份重复");
  if (graph.edges.some(edge => !ids.has(edge.sourceId) || !ids.has(edge.targetId))) throw new Error("边引用了工作集外节点");
  if (graph.bridges.some(bridge => !edgeIds.has(bridge.edgeId))) throw new Error("桥引用了不存在的边");
  if (new Set(graph.bridges.map(b => b.edgeId)).size !== graph.bridges.length) throw new Error("桥引用重复");
  if (graph.focusNodeId !== view.focusNodeId) throw new Error("图与视图焦点不一致");
  for (const id of [view.selectedNodeId, view.focusNodeId, ...presentation.labelIds]) if (id !== null && !ids.has(id)) throw new Error("选择、焦点或标签引用了不存在的节点");
  const { position: p, target: t, up: u } = view.camera;
  if (Math.hypot(p.x-t.x,p.y-t.y,p.z-t.z) < 0.001 || Math.hypot(u.x,u.y,u.z) < 0.001) throw new Error("相机方向不合法");
  const dx=t.x-p.x,dy=t.y-p.y,dz=t.z-p.z;
  if(Math.hypot(dy*u.z-dz*u.y,dz*u.x-dx*u.z,dx*u.y-dy*u.x)<0.000001)throw new Error("相机方向与上方向共线");
  // Snapshot admitted data, never mutate canonical inputs or retain caller-owned arrays.
  return structuredClone({ graph, layout, view, presentation });
}
export function labelOrder(frame: BasicFrame): string[] {
  return [...new Set([frame.view.selectedNodeId, ...frame.presentation.labelIds].filter((id): id is string => id !== null))].slice(0, frame.presentation.labelLimit);
}
export function pickedId(frame: BasicFrame, index: number): string | null { return frame.graph.nodes[index]?.id ?? null; }
export class BasicRendererAdapter implements GraphRenderer {
  private disposed = false;
  constructor(private readonly presentation: Presentation, private readonly publish: (frame: BasicFrame | null) => void) {}
  render(graph: VisibleGraph, layout: LayoutSnapshot, view: GraphViewState): void {
    if (this.disposed) throw new Error("渲染器已释放");
    try { this.publish(validateInput(graph, layout, view, this.presentation)); }
    catch (error) { this.publish(null); throw error; }
  }
  dispose(): void { if (!this.disposed) { this.disposed = true; this.publish(null); } }
}
