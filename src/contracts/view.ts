import { z } from "zod";
import { GraphEdgeSchema, GraphNodeSchema } from "./graph";
import { CameraStateSchema } from "./layout";

export const SemanticZoomLevelSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);

export const SuperNodeSchema = z.object({
  id: z.string().min(1),
  communityId: z.string().min(1),
  title: z.string().min(1),
  memberCount: z.number().int().nonnegative(),
  importance: z.number().min(0).max(1),
});

export const BridgeSchema = z.object({
  edgeId: z.string().min(1),
  sourceCommunityId: z.string().min(1),
  targetCommunityId: z.string().min(1),
  score: z.number().nonnegative(),
});

export const VisibleGraphSchema = z.object({
  graphVersion: z.number().int().nonnegative(),
  communityVersion: z.number().int().nonnegative(),
  layoutVersion: z.number().int().nonnegative(),
  focusNodeId: z.string().min(1).nullable(),
  lod: SemanticZoomLevelSchema,
  nodes: z.array(GraphNodeSchema),
  edges: z.array(GraphEdgeSchema),
  supernodes: z.array(SuperNodeSchema),
  bridges: z.array(BridgeSchema),
});

export const FocusHistoryEntrySchema = z.object({
  focusNodeId: z.string().min(1).nullable(),
  camera: CameraStateSchema,
  lod: SemanticZoomLevelSchema,
});

export const GraphViewStateSchema = z.object({
  selectedNodeId: z.string().min(1).nullable(),
  focusNodeId: z.string().min(1).nullable(),
  expandedCommunityIds: z.array(z.string().min(1)),
  searchQuery: z.string(),
  camera: CameraStateSchema,
  lod: SemanticZoomLevelSchema,
  history: z.array(FocusHistoryEntrySchema),
});

export type SemanticZoomLevel = z.infer<typeof SemanticZoomLevelSchema>;
export type SuperNode = z.infer<typeof SuperNodeSchema>;
export type Bridge = z.infer<typeof BridgeSchema>;
export type VisibleGraph = z.infer<typeof VisibleGraphSchema>;
export type FocusHistoryEntry = z.infer<typeof FocusHistoryEntrySchema>;
export type GraphViewState = z.infer<typeof GraphViewStateSchema>;
