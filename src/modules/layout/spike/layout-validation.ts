import type { LayoutSnapshot, VisibleGraph } from "@/contracts";

export function assertGraphLayoutVersions(graph: VisibleGraph, layout: LayoutSnapshot): void {
  if (
    graph.graphVersion !== layout.graphVersion ||
    graph.communityVersion !== layout.communityVersion ||
    graph.layoutVersion !== layout.layoutVersion
  ) {
    throw new Error(
      `布局版本不匹配：graph=${graph.graphVersion}/${graph.communityVersion}/${graph.layoutVersion}，` +
        `layout=${layout.graphVersion}/${layout.communityVersion}/${layout.layoutVersion}`,
    );
  }
}

export function assertPreviousSnapshot(graph: VisibleGraph, previous: LayoutSnapshot): void {
  if (
    graph.graphVersion !== previous.graphVersion ||
    graph.communityVersion !== previous.communityVersion ||
    previous.layoutVersion > graph.layoutVersion
  ) {
    throw new Error("旧布局快照与当前图版本不兼容");
  }
}
