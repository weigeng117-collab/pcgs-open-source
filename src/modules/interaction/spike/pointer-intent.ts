export const PICK_DISTANCE_PX = 7;

export function isPickGesture(
  start: { x: number; y: number },
  end: { x: number; y: number },
): boolean {
  return Math.hypot(end.x - start.x, end.y - start.y) < PICK_DISTANCE_PX;
}
