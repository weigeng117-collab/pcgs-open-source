// Private diagnostic ledger. No monkey patches; owners acquire at real setup and release at cleanup.
type Kind = "scene" | "frameSubscription" | "geometry" | "material" | "instances" | "listener" | "forceTask" | "forceObject" | "timer";
const totals: Record<string, { created: number; released: number }> = {};
export function own(kind: Kind): () => void {
  const counter = totals[kind] ??= { created: 0, released: 0 };
  counter.created++;
  let released = false;
  return () => { if (!released) { released = true; counter.released++; } };
}
export function resourceSnapshot() {
  return Object.fromEntries(Object.entries(totals).map(([kind, value]) => [kind, { ...value, live: value.created-value.released }]));
}
export function freezeInput<T>(input: T): T {
  if (input && typeof input === "object" && !Object.isFrozen(input)) {
    Object.freeze(input);
    for (const value of Object.values(input)) freezeInput(value);
  }
  return input;
}
