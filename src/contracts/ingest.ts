import { z } from "zod";
import { IsoDateTimeSchema, MetadataSchema, NodeTypeSchema } from "./graph";

const ClientRefSchema = z.string().min(1);

export const IngestEpisodeSchema = z.object({
  clientRef: ClientRefSchema,
  sourceType: z.enum(["manual", "import", "system", "adapter"]),
  sourceRef: z.string().min(1),
  rawContent: z.string().min(1),
  occurredAt: IsoDateTimeSchema,
  metadata: MetadataSchema.optional(),
});

export const IngestNodeSchema = z.object({
  clientRef: ClientRefSchema,
  canonicalKey: z.string().min(1),
  type: NodeTypeSchema,
  title: z.string().min(1),
  summary: z.string().default(""),
  importance: z.number().min(0).max(1),
  confidence: z.number().min(0).max(1),
  metadata: MetadataSchema.optional(),
});

export const IngestEdgeSchema = z.object({
  clientRef: ClientRefSchema,
  sourceRef: ClientRefSchema,
  targetRef: ClientRefSchema,
  relationType: z.string().min(1),
  weight: z.number().positive().max(1),
  confidence: z.number().min(0).max(1),
  validFrom: IsoDateTimeSchema,
  validTo: IsoDateTimeSchema.nullable().optional(),
  metadata: MetadataSchema.optional(),
});

export const IngestEvidenceSchema = z.object({
  episodeRef: ClientRefSchema,
  nodeRef: ClientRefSchema.optional(),
  edgeRef: ClientRefSchema.optional(),
  evidenceText: z.string().min(1),
  offsets: z
    .object({ start: z.number().int().nonnegative(), end: z.number().int().nonnegative() })
    .optional(),
}).refine((value) => value.nodeRef !== undefined || value.edgeRef !== undefined, {
  message: "Evidence must reference a node or edge clientRef",
});

export const GraphIngestPayloadSchema = z.object({
  schemaVersion: z.literal("0.1"),
  episode: IngestEpisodeSchema,
  nodes: z.array(IngestNodeSchema),
  edges: z.array(IngestEdgeSchema),
  evidence: z.array(IngestEvidenceSchema),
});

export type GraphIngestPayload = z.infer<typeof GraphIngestPayloadSchema>;
