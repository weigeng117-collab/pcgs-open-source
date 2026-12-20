import type { LayoutSnapshot } from "@/contracts";

export type DisplacementMetrics = {
  median: number;
  p95: number;
  sceneDiameter: number;
};

function distance(
  first: { x: number; y: number; z: number },
  second: { x: number; y: number; z: number },
): number {
  return Math.hypot(first.x - second.x, first.y - second.y, first.z - second.z);
}

export function measureLandmarkDisplacement(
  before: LayoutSnapshot,
  after: LayoutSnapshot,
  landmarkIds: readonly string[],
): DisplacementMetrics {
  const beforePoints = Object.values(before.positions);
  let sceneDiameter = 0;
  for (let first = 0; first < beforePoints.length; first += 1) {
    for (let second = first + 1; second < beforePoints.length; second += 1) {
      const firstPoint = beforePoints[first];
      const secondPoint = beforePoints[second];
      if (firstPoint && secondPoint) {
        sceneDiameter = Math.max(sceneDiameter, distance(firstPoint, secondPoint));
      }
    }
  }

  const normalized = landmarkIds
    .map((id) => {
      const beforePoint = before.positions[id];
      const afterPoint = after.positions[id];
      if (!beforePoint || !afterPoint || sceneDiameter === 0) {
        return null;
      }
      return distance(beforePoint, afterPoint) / sceneDiameter;
    })
    .filter((value): value is number => value !== null)
    .sort((a, b) => a - b);

  if (normalized.length === 0) {
    return { median: 0, p95: 0, sceneDiameter };
  }
  const median = normalized[Math.floor((normalized.length - 1) * 0.5)] ?? 0;
  const p95 = normalized[Math.ceil((normalized.length - 1) * 0.95)] ?? 0;
  return { median, p95, sceneDiameter };
}
