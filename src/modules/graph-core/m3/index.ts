import { M3ProjectionResultSchema, type M3ProjectionResult } from "@/contracts";
import { ProjectionInputError, issuesFrom, type ValidationResult } from "./errors";
import { indexGraph, readGraph, readRequest } from "./input";
import { canonicalJson, graphContent, sha256 } from "./json";
import { assemble } from "./projection";
import { validateWithContext } from "./validation";

export { ProjectionInputError } from "./errors";
export type { ValidationResult } from "./errors";

export interface ProjectionSource {
  readonly contentDigest: string;
  readonly versions: Readonly<{graphVersion:number;communityVersion:number}>;
  project(request: unknown): Promise<M3ProjectionResult>;
  validate(request: unknown, result: unknown): Promise<ValidationResult>;
}
function invalid(error: unknown): M3ProjectionResult {
  return {status:"invalid-input",issues:issuesFrom(error)};
}
function validateInvalid(expected: M3ProjectionResult, raw: unknown): ValidationResult {
  try {
    canonicalJson(raw);
    const parsed = M3ProjectionResultSchema.safeParse(raw);
    if (parsed.success && canonicalJson(raw) === canonicalJson(expected)) return {ok:true};
    return {ok:false,issues:[{code:"shape",path:[]}]};
  } catch (error) { return {ok:false,issues:issuesFrom(error)}; }
}

/** Owns a detached, immutable graph; never caches a caller's mutable reference. */
export async function prepareProjectionSource(input: unknown): Promise<ProjectionSource> {
  const graph = readGraph(input); // Capture + complete R1 before the first await.
  const ix = indexGraph(graph);
  const contentDigest = await sha256(graphContent(graph));
  return Object.freeze({
    contentDigest,
    versions:Object.freeze({graphVersion:graph.graphVersion,communityVersion:graph.communityVersion}),
    async project(request: unknown): Promise<M3ProjectionResult> {
      let ctx;
      try { ctx = await readRequest(ix,contentDigest,request); }
      catch (error) { return invalid(error); }
      const result = assemble(ctx);
      const verdict = validateWithContext(ctx,result,result);
      if (!verdict.ok) throw new ProjectionInputError(verdict.issues);
      return result;
    },
    async validate(request: unknown, raw: unknown): Promise<ValidationResult> {
      // Detach candidate before any await too; no TOCTOU when a worker/caller reuses objects.
      let candidate: unknown;
      try { canonicalJson(raw); candidate=structuredClone(raw); }
      catch (error) { return {ok:false,issues:issuesFrom(error)}; }
      let ctx;
      try { ctx = await readRequest(ix,contentDigest,request); }
      catch (error) { return validateInvalid(invalid(error),candidate); }
      return validateWithContext(ctx,candidate);
    },
  });
}

export async function projectGraph(input: unknown, request: unknown): Promise<M3ProjectionResult> {
  // Detach request before preparation awaits the source digest.
  let detached: unknown;
  try { canonicalJson(request); detached=structuredClone(request); }
  catch (error) { return invalid(error); }
  let source;
  try { source=await prepareProjectionSource(input); }
  catch (error) { return invalid(error); }
  return source.project(detached);
}
export async function validateProjectionResult(input: unknown, request: unknown, raw: unknown): Promise<ValidationResult> {
  let detachedRequest: unknown, detachedResult: unknown;
  try { canonicalJson(request); canonicalJson(raw); detachedRequest=structuredClone(request); detachedResult=structuredClone(raw); }
  catch (error) { return {ok:false,issues:issuesFrom(error)}; }
  let source;
  try { source=await prepareProjectionSource(input); }
  catch (error) { return validateInvalid(invalid(error),detachedResult); }
  return source.validate(detachedRequest,detachedResult);
}
