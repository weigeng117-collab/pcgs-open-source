import { describe, expect, it } from "vitest";
import { decideSemanticZoom, type SemanticZoomInput } from "./semantic-zoom";

function fixture(patch: Partial<SemanticZoomInput> = {}): SemanticZoomInput {
  return {
    screenPx: 0, committedLevel: 0, hasFocus: false, activation: 0, activationThreshold: .6,
    thresholds: [{ enter: 50, exit: 35 }, { enter: 100, exit: 80 }, { enter: 180, exit: 150 }],
    budget: { entities: 120, labels: 35 }, required: { entities: 3, labels: 3 },
    costs: [{ entities: 4, labels: 4 }, { entities: 15, labels: 10 }, { entities: 90, labels: 30 }, { entities: 90, labels: 32 }],
    sampleVersion: { graph: 1, community: 1, layout: 1, viewport: 1, intent: 1 },
    currentVersion: { graph: 1, community: 1, layout: 1, viewport: 1, intent: 1 }, ...patch,
  };
}
describe("private semantic zoom policy", () => {
  it.each([0, 1, 2, 3] as const)("selects LOD%s with explicit pixel thresholds", level => {
    expect(decideSemanticZoom(fixture({ screenPx: [0, 50, 100, 180][level], hasFocus: level === 3 })))
      .toMatchObject({ status: "candidate", level });
  });
  it("retains committed level throughout hysteresis, including exact exit", () => {
    for (const screenPx of [35, 49, 36, 48, 35]) {
      expect(decideSemanticZoom(fixture({ screenPx, committedLevel: 1 })))
        .toMatchObject({ level: 1, changed: false, reasons: ["hysteresis-hold"] });
    }
    expect(decideSemanticZoom(fixture({ screenPx: 34.99, committedLevel: 1 })))
      .toMatchObject({ level: 0, reasons: ["screen-exit"] });
  });
  it("crosses multiple levels without intermediate history or mutation", () => {
    const input = fixture({ screenPx: 200, hasFocus: true });
    const before = structuredClone(input);
    const first = decideSemanticZoom(input);
    expect(first).toMatchObject({ level: 3, changed: true });
    expect(decideSemanticZoom(input)).toEqual(first);
    expect(input).toEqual(before);
    expect(decideSemanticZoom(fixture({ screenPx: 0, committedLevel: 3 }))).toMatchObject({ level: 0 });
  });
  it.each([{ hasFocus: true }, { activation: .6 }, { activation: 1 }])("preserves attention context %j", patch => {
    expect(decideSemanticZoom(fixture(patch))).toMatchObject({ level: 1, reasons: ["hysteresis-hold", "attention-context"] });
  });
  it("activation alone cannot open evidence and subthreshold activity stays quiet", () => {
    expect(decideSemanticZoom(fixture({ activation: .59 }))).toMatchObject({ level: 0 });
    expect(decideSemanticZoom(fixture({ screenPx: 400, activation: 1 })))
      .toMatchObject({ level: 2, reasons: ["screen-enter", "evidence-needs-focus"] });
  });
  it.each([NaN, Infinity, -1])("rejects invalid screen size %s", screenPx => {
    expect(decideSemanticZoom(fixture({ screenPx }))).toEqual({ status: "rejected", reason: "invalid-input" });
  });
  it.each([-1, 1.1, NaN])("rejects invalid activation %s", activation => {
    expect(decideSemanticZoom(fixture({ activation }))).toMatchObject({ reason: "invalid-input" });
  });
  it("rejects reversed, unordered and touching thresholds", () => {
    for (const thresholds of [
      [{ enter: 30, exit: 35 }, { enter: 100, exit: 80 }, { enter: 180, exit: 150 }],
      [{ enter: 50, exit: 35 }, { enter: 40, exit: 39 }, { enter: 180, exit: 150 }],
      [{ enter: 50, exit: 50 }, { enter: 100, exit: 80 }, { enter: 180, exit: 150 }],
    ] as SemanticZoomInput["thresholds"][]) {
      expect(decideSemanticZoom(fixture({ thresholds }))).toMatchObject({ reason: "invalid-input" });
    }
  });
  it.each(["graph", "community", "layout", "viewport", "intent"] as const)("rejects stale %s sample", key => {
    const input = fixture();
    expect(decideSemanticZoom({ ...input, currentVersion: { ...input.currentVersion, [key]: 2 } }))
      .toEqual({ status: "rejected", reason: "stale-sample" });
  });
  it("downgrades for label budget without dropping mandatory context", () => {
    expect(decideSemanticZoom(fixture({ screenPx: 200, hasFocus: true, budget: { entities: 120, labels: 10 } })))
      .toMatchObject({ level: 1, reasons: ["screen-enter", "budget-limited"] });
  });
  it("rejects an impossible protected set even when lower LOD is requested", () => {
    expect(decideSemanticZoom(fixture({ budget: { entities: 2, labels: 35 } })))
      .toEqual({ status: "rejected", reason: "required-over-budget" });
  });
  it("does not assume lower level always has a lower cost", () => {
    const input = fixture();
    expect(decideSemanticZoom({ ...input, screenPx: 130, costs: [input.costs[0], { entities: 130, labels: 30 }, { entities: 140, labels: 30 }, input.costs[3]] }))
      .toMatchObject({ level: 0, reasons: ["screen-enter", "budget-limited"] });
    expect(decideSemanticZoom(fixture({ budget: { entities: 3, labels: 3 } })))
      .toEqual({ status: "rejected", reason: "no-feasible-level" });
  });
  it("rejects understated protected-set cost and fractional budgets", () => {
    const input = fixture();
    expect(decideSemanticZoom({ ...input, costs: [{ entities: 2, labels: 3 }, ...input.costs.slice(1)] as unknown as SemanticZoomInput["costs"] }))
      .toMatchObject({ reason: "invalid-input" });
    expect(decideSemanticZoom(fixture({ budget: { entities: 2.5, labels: 35 } })))
      .toMatchObject({ reason: "invalid-input" });
  });
  it("rejects invalid committed levels and non-integer versions", () => {
    expect(decideSemanticZoom(fixture({ committedLevel: 4 as SemanticZoomInput["committedLevel"] })))
      .toMatchObject({ reason: "invalid-input" });
    const input = fixture();
    expect(decideSemanticZoom({ ...input, sampleVersion: { ...input.sampleVersion, viewport: NaN } }))
      .toMatchObject({ reason: "invalid-input" });
  });
  it("lets budget override attention level, but never the mandatory-set budget", () => {
    expect(decideSemanticZoom(fixture({ hasFocus: true, budget: { entities: 4, labels: 4 } })))
      .toMatchObject({ level: 0, reasons: ["hysteresis-hold", "attention-context", "budget-limited"] });
  });
});
