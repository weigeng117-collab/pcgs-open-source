import type { LayoutSnapshot } from "@/contracts";
import { validateSnapshot } from "./foundation";

/** Offline small-fixture diagnostic: exact O(n²) baseline visible-scene diameter. */
export function measureLandmarkDrift(before: LayoutSnapshot, after: LayoutSnapshot, sceneIds: readonly string[], landmarkIds: readonly string[]) {
  validateSnapshot(before); validateSnapshot(after);
  const scene = [...new Set(sceneIds)];
  const landmarks = [...new Set(landmarkIds)];
  for (const id of scene) if (!Object.hasOwn(before.positions, id)) throw new Error("基线场景缺坐标");
  for (const id of landmarks) if (!scene.includes(id) || !Object.hasOwn(after.positions, id)) throw new Error("landmark 不在可比较场景内");
  let diameter = 0;
  for (let i = 0; i < scene.length; i++) for (let j = i + 1; j < scene.length; j++) {
    const a = before.positions[scene[i]!]!, b = before.positions[scene[j]!]!;
    diameter = Math.max(diameter, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
  }
  const distances = landmarks.map(id => { const a = before.positions[id]!, b = after.positions[id]!; return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); });
  if (!Number.isFinite(diameter) || distances.some(d => !Number.isFinite(d))) throw new Error("位移指标超出数值范围");
  const status = !scene.length ? "empty-scene" : !landmarks.length ? "no-landmarks" : diameter === 0 ? "zero-diameter" : "measured";
  if (status !== "measured") return { status, diameter, landmarks: landmarks.length, median: null, p95: null, passed: null, absoluteMax: Math.max(0, ...distances) };
  const ratios = distances.map(d => d / diameter).sort((a, b) => a - b);
  if (ratios.some(r => !Number.isFinite(r))) throw new Error("归一化位移超出数值范围");
  const middle = Math.floor(ratios.length / 2);
  const median = ratios.length % 2 ? ratios[middle]! : (ratios[middle - 1]! + ratios[middle]!) / 2;
  const p95 = ratios[Math.ceil(ratios.length * 0.95) - 1]!;
  return { status, diameter, landmarks: landmarks.length, median, p95, passed: median < 0.02 && p95 < 0.05, absoluteMax: Math.max(...distances) };
}
