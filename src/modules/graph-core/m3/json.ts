import type { GraphData, M3ProjectionRequest } from "@/contracts";
import { fail } from "./errors";

export const compare = (a: string, b: string): number => a < b ? -1 : a > b ? 1 : 0;

/** Reject ambiguous JSON before Zod can erase undefined or turn sparse arrays into null. */
export function canonicalJson(value: unknown): string {
  const ancestors = new Set<object>();
  function encode(v: unknown, path: (string | number)[]): string {
    if (v === null || typeof v === "string" || typeof v === "boolean") return JSON.stringify(v);
    if (typeof v === "number" && Number.isFinite(v)) return JSON.stringify(v);
    if (typeof v !== "object" || v === null) return fail("shape", path);
    if (ancestors.has(v)) return fail("shape", path);
    const array = Array.isArray(v);
    if (array && Object.getPrototypeOf(v) !== Array.prototype) return fail("shape", path);
    if (!array && Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null)
      return fail("shape", path);
    const keys = Reflect.ownKeys(v);
    if (keys.some(key => typeof key !== "string")) return fail("shape", path);
    ancestors.add(v);
    let result: string;
    if (array) {
      if (keys.length !== v.length + 1) return fail("shape", path);
      const parts: string[] = [];
      for (let i = 0; i < v.length; i++) {
        const descriptor = Object.getOwnPropertyDescriptor(v, String(i));
        if (!descriptor || !("value" in descriptor) || !descriptor.enumerable) return fail("shape", [...path, i]);
        parts.push(encode(descriptor.value, [...path, i]));
      }
      result = "[" + parts.join(",") + "]";
    } else {
      const parts: string[] = [];
      for (const key of (keys as string[]).sort(compare)) {
        const descriptor = Object.getOwnPropertyDescriptor(v, key)!;
        if (!("value" in descriptor) || !descriptor.enumerable) return fail("shape", [...path, key]);
        parts.push(JSON.stringify(key) + ":" + encode(descriptor.value, [...path, key]));
      }
      result = "{" + parts.join(",") + "}";
    }
    ancestors.delete(v);
    return result;
  }
  return encode(value, []);
}

export async function sha256(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function graphContent(graph: GraphData): string {
  const sorted = structuredClone(graph);
  for (const key of ["nodes", "edges", "episodes", "evidence", "communities"] as const)
    sorted[key].sort((a, b) => compare(a.id, b.id));
  sorted.memberships.sort((a, b) => compare(a.nodeId, b.nodeId) || compare(a.communityId, b.communityId) || a.snapshotVersion - b.snapshotVersion);
  sorted.edges.forEach(edge => edge.evidenceIds.sort(compare));
  return canonicalJson(sorted);
}
export function normalizeRequest(request: M3ProjectionRequest): M3ProjectionRequest {
  const sorted = structuredClone(request);
  for (const key of ["expandedCommunityIds", "excludedNodeIds", "excludedEdgeIds", "contextLandmarkIds"] as const)
    sorted.intent[key].sort(compare);
  sorted.intent.requiredBridges.sort((a, b) => compare(a.edgeId, b.edgeId));
  return sorted;
}
export function freezeJson<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.values(value).forEach(freezeJson);
    Object.freeze(value);
  }
  return value;
}
