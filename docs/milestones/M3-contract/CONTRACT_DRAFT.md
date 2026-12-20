# M3 contract type reference

The unit test checks this frozen type declaration against the implementation.

```typescript
import { z } from "zod";
import { VisibleGraphSchema, SemanticZoomLevelSchema } from "./view";
import { GraphEdgeSchema } from "./graph";
import { LayoutSnapshotSchema, LayoutPointSchema, CameraStateSchema } from "./layout";

// Helpers are file-private. All new object shapes are strict.
const Id = z.string().min(1);
const Nat = z.number().int().nonnegative();
const Digest = z.string().regex(/^[a-f0-9]{64}$/);
const Versions = z.object({
  graphVersion: Nat, communityVersion: Nat, layoutVersion: Nat,
}).strict();
const Source = z.object({ sourceId: Id, contentDigest: Digest }).strict();
const Policy = z.object({
  projectionRevision: z.literal("m3-projection-v1"),
  layoutPolicyKey: Id, layoutPolicyDigest: Digest,
}).strict();
const Counts = z.object({
  entities: Nat, drawnEdges: Nat, witnessEdges: Nat, labels: Nat,
}).strict();

export const M3DisplayRefSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("node"), id: Id }).strict(),
  z.object({ kind: z.literal("supernode"), id: Id }).strict(),
]);
export const M3BudgetSchema = z.object({
  device: z.enum(["desktop", "mobile"]),
  entities: Nat, drawnEdges: Nat, witnessEdges: Nat, labels: Nat,
}).strict().superRefine((v, ctx) => {
  if (v.entities > (v.device === "mobile" ? 120 : 180))
    ctx.addIssue({ code: "custom", path: ["entities"], message: "consumer entity cap" });
  if (v.labels > (v.device === "mobile" ? 35 : 80))
    ctx.addIssue({ code: "custom", path: ["labels"], message: "consumer label cap" });
});
const RequiredBridge = z.object({
  edgeId: Id, sourceCommunityId: Id, targetCommunityId: Id,
}).strict();
export const M3IntentSchema = z.object({
  selectedNodeId: Id.nullable(), focusNodeId: Id.nullable(),
  expandedCommunityIds: z.array(Id), lod: SemanticZoomLevelSchema,
  excludedNodeIds: z.array(Id), excludedEdgeIds: z.array(Id),
  requiredBridges: z.array(RequiredBridge),
  contextLandmarkIds: z.array(Id),
  budget: M3BudgetSchema,
}).strict();
export const M3ProjectionRequestSchema = z.object({
  source: Source, versions: Versions, policy: Policy, intent: M3IntentSchema,
}).strict();
export const M3ProjectionIdentitySchema = z.object({
  source: Source, versions: Versions, policy: Policy, requestDigest: Digest,
}).strict();

export const M3VisibleReasonSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("focus") }).strict(),
  z.object({ kind: z.literal("selection") }).strict(),
  z.object({ kind: z.literal("expanded"), communityId: Id }).strict(),
  z.object({ kind: z.literal("required-bridge"), edgeId: Id }).strict(),
  z.object({ kind: z.literal("context-landmark") }).strict(),
]);
const NodeReasons = z.object({
  nodeId: Id, reasons: z.array(M3VisibleReasonSchema).min(1),
}).strict();
const MembershipRef = z.object({
  nodeId: Id, communityId: Id, snapshotVersion: Nat,
}).strict();
const SummaryWitness = z.object({
  edgeId: Id,
  sourceMembership: MembershipRef.nullable(),
  targetMembership: MembershipRef.nullable(),
}).strict();
export const M3SummaryEdgeSchema = z.object({
  id: Id, kind: z.literal("summary"),
  source: M3DisplayRefSchema, target: M3DisplayRefSchema,
  relationType: Id, witnesses: z.array(SummaryWitness).min(1),
}).strict();
const Omitted = z.object({
  nodes: Nat, supernodes: Nat, drawnEdges: Nat, labels: Nat,
}).strict();
export const M3ProjectionSuccessSchema = z.object({
  status: z.literal("success"), identity: M3ProjectionIdentitySchema,
  intent: M3IntentSchema, graph: VisibleGraphSchema,
  nodeReasons: z.array(NodeReasons),
  summaries: z.array(M3SummaryEdgeSchema),
  witnessEdges: z.array(GraphEdgeSchema),
  labelTargets: z.array(M3DisplayRefSchema),
  omittedByBudget: Omitted,
}).strict();
export const M3InputIssueSchema = z.object({
  code: z.enum([
    "shape", "duplicate-id", "duplicate-canonical-key", "dangling-reference",
    "membership-version", "unsupported-community", "invalid-provenance",
    "invalid-interval", "excluded-required", "identity-mismatch",
  ]),
  path: z.array(z.union([z.string(), Nat])),
}).strict();
export const M3ProjectionResultSchema = z.discriminatedUnion("status", [
  M3ProjectionSuccessSchema,
  z.object({
    status: z.literal("invalid-input"), issues: z.array(M3InputIssueSchema).min(1),
  }).strict(),
  z.object({
    status: z.literal("budget-conflict"), identity: M3ProjectionIdentitySchema,
    capacity: M3BudgetSchema, required: Counts,
  }).strict(),
]);

const Motion = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("static"),
    reason: z.enum(["initial", "no-active", "local-cap-exceeded"]),
    localSize: Nat,
  }).strict().superRefine((v, ctx) => {
    const valid = v.reason === "initial" ? v.localSize === 0 :
      v.reason === "no-active" ? v.localSize <= 13 : v.localSize > 13;
    if (!valid) ctx.addIssue({ code: "custom", message: "static reason/localSize mismatch" });
  }),
  z.object({
    mode: z.literal("settled"), localSize: z.number().int().min(1).max(13),
    ticks: z.number().int().min(1).max(10000),
  }).strict(),
]);
export const M3ProjectedLayoutSchema = z.object({
  status: z.literal("success"), identity: M3ProjectionIdentitySchema,
  canonical: LayoutSnapshotSchema,
  supernodePositions: z.record(Id, LayoutPointSchema),
  motion: Motion,
}).strict();
export const M3LayoutResultSchema = z.discriminatedUnion("status", [
  M3ProjectedLayoutSchema,
  z.object({
    status: z.literal("failed"), identity: M3ProjectionIdentitySchema,
    code: z.enum(["invalid-projection", "incompatible-history", "solver-budget", "solver-error"]),
  }).strict(),
]);
export const M3NavigationContextSchema = z.object({
  format: z.literal("m3-context-v1"),
  intent: M3IntentSchema, camera: CameraStateSchema,
  committedLayout: M3ProjectedLayoutSchema,
}).strict();

export type M3DisplayRef = z.infer<typeof M3DisplayRefSchema>;
export type M3Budget = z.infer<typeof M3BudgetSchema>;
export type M3Intent = z.infer<typeof M3IntentSchema>;
export type M3ProjectionRequest = z.infer<typeof M3ProjectionRequestSchema>;
export type M3ProjectionIdentity = z.infer<typeof M3ProjectionIdentitySchema>;
export type M3VisibleReason = z.infer<typeof M3VisibleReasonSchema>;
export type M3SummaryEdge = z.infer<typeof M3SummaryEdgeSchema>;
export type M3ProjectionSuccess = z.infer<typeof M3ProjectionSuccessSchema>;
export type M3InputIssue = z.infer<typeof M3InputIssueSchema>;
export type M3ProjectionResult = z.infer<typeof M3ProjectionResultSchema>;
export type M3ProjectedLayout = z.infer<typeof M3ProjectedLayoutSchema>;
export type M3LayoutResult = z.infer<typeof M3LayoutResultSchema>;
export type M3NavigationContext = z.infer<typeof M3NavigationContextSchema>;
```
