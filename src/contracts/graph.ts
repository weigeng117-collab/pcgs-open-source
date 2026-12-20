import { z } from "zod";

export const IsoDateTimeSchema = z.string().datetime({ offset: true });
export const MetadataSchema = z.record(z.string(), z.unknown());

export const NodeTypeSchema = z.enum([
  "person",
  "concept",
  "knowledge",
  "goal",
  "event",
  "fact",
  "judgment",
  "reason",
  "trigger",
  "correction",
  "pattern",
  "action",
  "project",
  "evidence",
]);

export const GraphNodeSchema = z.object({
  id: z.string().min(1),
  canonicalKey: z.string().min(1),
  type: NodeTypeSchema,
  title: z.string().min(1),
  summary: z.string(),
  importance: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1),
  pinned: z.boolean(),
  metadata: MetadataSchema,
});

export const GraphEdgeSchema = z.object({
  id: z.string().min(1),
  sourceId: z.string().min(1),
  targetId: z.string().min(1),
  relationType: z.string().min(1),
  weight: z.number().positive().max(1),
  confidence: z.number().min(0).max(1),
  validFrom: IsoDateTimeSchema,
  validTo: IsoDateTimeSchema.nullable(),
  txFrom: IsoDateTimeSchema,
  txTo: IsoDateTimeSchema.nullable(),
  evidenceIds: z.array(z.string().min(1)),
  metadata: MetadataSchema,
});

export const EpisodeSchema = z.object({
  id: z.string().min(1),
  sourceType: z.enum(["manual", "import", "system", "adapter"]),
  sourceRef: z.string().min(1),
  rawContent: z.string().min(1),
  occurredAt: IsoDateTimeSchema,
  recordedAt: IsoDateTimeSchema,
  contentHash: z.string().min(1),
  metadata: MetadataSchema,
});

export const EvidenceSchema = z
  .object({
    id: z.string().min(1),
    episodeId: z.string().min(1),
    nodeId: z.string().min(1).nullable(),
    edgeId: z.string().min(1).nullable(),
    evidenceText: z.string().min(1),
    offsets: z
      .object({
        start: z.number().int().nonnegative(),
        end: z.number().int().nonnegative(),
      })
      .nullable(),
    metadata: MetadataSchema,
  })
  .refine((value) => value.nodeId !== null || value.edgeId !== null, {
    message: "Evidence must reference a node or edge",
  });

export const CommunitySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  level: z.number().int().nonnegative(),
  parentId: z.string().min(1).nullable(),
  algorithm: z.enum(["manual", "seeded", "leiden-snapshot"]),
  snapshotVersion: z.number().int().nonnegative(),
  metadata: MetadataSchema,
});

export const CommunityMembershipSchema = z.object({
  nodeId: z.string().min(1),
  communityId: z.string().min(1),
  score: z.number().min(0).max(1),
  snapshotVersion: z.number().int().nonnegative(),
});

export const GraphDataSchema = z.object({
  graphVersion: z.number().int().nonnegative(),
  communityVersion: z.number().int().nonnegative(),
  nodes: z.array(GraphNodeSchema),
  edges: z.array(GraphEdgeSchema),
  episodes: z.array(EpisodeSchema),
  evidence: z.array(EvidenceSchema),
  communities: z.array(CommunitySchema),
  memberships: z.array(CommunityMembershipSchema),
});

export type NodeType = z.infer<typeof NodeTypeSchema>;
export type GraphNode = z.infer<typeof GraphNodeSchema>;
export type GraphEdge = z.infer<typeof GraphEdgeSchema>;
export type Node = GraphNode;
export type Edge = GraphEdge;
export type Episode = z.infer<typeof EpisodeSchema>;
export type Evidence = z.infer<typeof EvidenceSchema>;
export type Community = z.infer<typeof CommunitySchema>;
export type CommunityMembership = z.infer<typeof CommunityMembershipSchema>;
export type GraphData = z.infer<typeof GraphDataSchema>;
