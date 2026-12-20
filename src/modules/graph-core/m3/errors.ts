import type { M3InputIssue } from "@/contracts";

export class ProjectionInputError extends Error {
  constructor(readonly issues: M3InputIssue[]) {
    super("M3 投影输入或结果不合法");
    this.name = "ProjectionInputError";
  }
}
export function fail(code: M3InputIssue["code"], path: M3InputIssue["path"]): never {
  throw new ProjectionInputError([{ code, path }]);
}
export function issuesFrom(error: unknown): M3InputIssue[] {
  if (error instanceof ProjectionInputError) return structuredClone(error.issues);
  throw error; // Infrastructure/programming errors must not masquerade as bad graph input.
}
export type ValidationResult = { ok: true } | { ok: false; issues: M3InputIssue[] };
