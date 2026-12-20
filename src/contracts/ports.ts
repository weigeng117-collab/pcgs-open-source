import type { GraphData, GraphNode } from "./graph";
import type { LayoutSnapshot } from "./layout";
import type { GraphIngestPayload } from "./ingest";
import type { GraphViewState, VisibleGraph } from "./view";

export type SearchMode = "exact" | "fulltext" | "fuzzy" | "semantic";
export type PathKind = "shortest" | "strongest" | "related" | "cross-community";

export interface GraphRepository {
  getOverview(): Promise<VisibleGraph>;
  getView(state: GraphViewState, budget: number): Promise<VisibleGraph>;
  getNode(id: string): Promise<GraphNode | null>;
  search(query: string, mode: Exclude<SearchMode, "semantic">): Promise<GraphNode[]>;
  ingest(payload: GraphIngestPayload, idempotencyKey: string): Promise<{ graphVersion: number }>;
  exportGraph(): Promise<GraphData>;
}

export interface LayoutEngine {
  layout(graph: VisibleGraph, previous: LayoutSnapshot | null): Promise<LayoutSnapshot>;
  stop(): void;
}

export interface GraphRenderer {
  render(graph: VisibleGraph, layout: LayoutSnapshot, view: GraphViewState): void;
  dispose(): void;
}

export interface RetrievalAdapter {
  search(query: string, limit: number): Promise<GraphNode[]>;
}

export interface ExplanationAdapter {
  explain(nodeIds: string[]): Promise<string>;
}
