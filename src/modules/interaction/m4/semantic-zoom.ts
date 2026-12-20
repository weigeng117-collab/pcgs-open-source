import type { SemanticZoomLevel } from "@/contracts/view";

/** Private M4 policy; not a public contract or a navigation transaction. */
type Versions = Readonly<{
  graph: number; community: number; layout: number; viewport: number; intent: number;
}>;
type Cost = Readonly<{ entities: number; labels: number }>;
type Threshold = Readonly<{ enter: number; exit: number }>;
export type SemanticZoomInput = Readonly<{
  screenPx: number;
  committedLevel: SemanticZoomLevel;
  hasFocus: boolean;
  activation: number;
  activationThreshold: number;
  thresholds: readonly [Threshold, Threshold, Threshold];
  budget: Cost;
  required: Cost;
  /** Each estimate includes the protected focus/bridge/context set. */
  costs: readonly [Cost, Cost, Cost, Cost];
  sampleVersion: Versions;
  currentVersion: Versions;
}>;
type Reason = "screen-enter" | "screen-exit" | "hysteresis-hold" | "attention-context" | "evidence-needs-focus" | "budget-limited";
export type SemanticZoomDecision =
  | { status: "candidate"; level: SemanticZoomLevel; changed: boolean; reasons: Reason[] }
  | { status: "rejected"; reason: "invalid-input" | "stale-sample" | "required-over-budget" | "no-feasible-level" };

const versionKeys = ["graph", "community", "layout", "viewport", "intent"] as const;
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const costValid = (c: Cost) => c && count(c.entities) && count(c.labels);
const fits = (c: Cost, b: Cost) => c.entities <= b.entities && c.labels <= b.labels;

/**
 * Evaluate one immutable sample against the last committed level. The caller
 * owns sampling, settling, transactions and history. No timings are prescribed.
 * Focus/attention may retain topic context, never force evidence without focus.
 * Configured thresholds are experimental, not final design-system tokens.
 */
export function decideSemanticZoom(input: SemanticZoomInput): SemanticZoomDecision {
  const { thresholds, costs, budget, required, sampleVersion, currentVersion } = input;
  if (!Number.isFinite(input.screenPx) || input.screenPx < 0 ||
      !Number.isInteger(input.committedLevel) || input.committedLevel < 0 || input.committedLevel > 3 ||
      typeof input.hasFocus !== "boolean" ||
      !Number.isFinite(input.activation) || input.activation < 0 || input.activation > 1 ||
      !Number.isFinite(input.activationThreshold) || input.activationThreshold <= 0 || input.activationThreshold > 1 ||
      thresholds.length !== 3 || costs.length !== 4 ||
      !costValid(budget) || !costValid(required) || !costs.every(costValid) ||
      !sampleVersion || !currentVersion ||
      !versionKeys.every(k => count(sampleVersion[k]) && count(currentVersion[k])) ||
      !thresholds.every((t, i) => t && Number.isFinite(t.enter) && Number.isFinite(t.exit) &&
        t.exit >= 0 && t.exit < t.enter &&
        (i === 0 || (t.enter > thresholds[i - 1]!.enter && t.exit > thresholds[i - 1]!.exit))) ||
      !costs.every(c => c.entities >= required.entities && c.labels >= required.labels)) {
    return { status: "rejected", reason: "invalid-input" };
  }
  if (versionKeys.some(k => sampleVersion[k] !== currentVersion[k])) {
    return { status: "rejected", reason: "stale-sample" };
  }
  if (!fits(required, budget)) return { status: "rejected", reason: "required-over-budget" };

  let level: number = input.committedLevel;
  const reasons: Reason[] = [];
  // Validated tuple lengths and bounded level loops make these indices total.
  while (level < 3 && input.screenPx >= thresholds[level]!.enter) level++;
  if (level > input.committedLevel) reasons.push("screen-enter");
  else {
    while (level > 0 && input.screenPx < thresholds[level - 1]!.exit) level--;
    reasons.push(level < input.committedLevel ? "screen-exit" : "hysteresis-hold");
  }
  if (level === 0 && (input.hasFocus || input.activation >= input.activationThreshold)) {
    level = 1;
    reasons.push("attention-context");
  }
  if (level === 3 && !input.hasFocus) {
    level = 2;
    reasons.push("evidence-needs-focus");
  }
  const requested = level;
  // Estimates need not be monotonic: inspect each lower level independently.
  while (level >= 0 && !fits(costs[level]!, budget)) level--;
  if (level < 0) return { status: "rejected", reason: "no-feasible-level" };
  if (level !== requested) reasons.push("budget-limited");
  return { status: "candidate", level: level as SemanticZoomLevel,
    changed: level !== input.committedLevel, reasons };
}
