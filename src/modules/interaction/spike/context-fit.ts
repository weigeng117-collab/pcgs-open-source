import { PerspectiveCamera, Vector3 } from "three";
import type { CameraState, LayoutPoint, LayoutSnapshot } from "@/contracts";

export const CONTEXT_IDS = ["node-english", "node-sea-english", "node-sea-career"];
export const PATH_IDS = ["node-you", ...CONTEXT_IDS, "node-automation"];
export const SAFETY = 24;
export const LABEL_WIDTH = 80;
export const LABEL_HEIGHT = 24;

export function contextIds(focus: string | null): string[] {
  if (focus === "node-you" || focus === null) return [...CONTEXT_IDS,"node-you"];
  return focus === "node-automation" ? ["node-sea-english", "node-sea-career", "node-automation"] : CONTEXT_IDS;
}

export function radiusFor(id: string, focus: string | null): number {
  return contextIds(focus).includes(id) ? 1.1 : PATH_IDS.includes(id) ? 0.65 : 0.16;
}

// Reserve the union of source/target contexts for this fixed five-stop spike.
// A newly activated focus must fit the *starting* camera too, not just its goal.
// This keeps interruption continuous without hiding the new focus or moving nodes.
// reservedIds is private and permits a failure-sensitive test of the old local fit.
export function fitContext(layout: LayoutSnapshot, width: number, height: number, focus: string | null, fov = 46, reservedIds: readonly string[] = PATH_IDS): CameraState {
  const points = reservedIds.map((id) => layout.positions[id]).filter((p): p is LayoutPoint => Boolean(p));
  if (!points.length) throw new Error("实验上下文坐标缺失");
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const p of points) { min.min(new Vector3(p.x, p.y, p.z)); max.max(new Vector3(p.x, p.y, p.z)); }
  const center = min.clone().add(max).multiplyScalar(0.5);
  const focal = focus ? layout.positions[focus] : undefined;
  if (focal) center.lerp(new Vector3(focal.x,focal.y,focal.z),0.1);
  const tanY = Math.tan(fov * Math.PI / 360);
  const tanX = tanY * width / height;
  const usableX = Math.max(0.2, 1 - 2 * (SAFETY + LABEL_WIDTH / 2 + 12) / width);
  const usableY = Math.max(0.2, 1 - 2 * (SAFETY + LABEL_HEIGHT + 24) / height);
  let distance = 0;
  for (const p of points) {
    distance = Math.max(distance,
      (Math.abs(p.x - center.x) + 2) / (tanX * usableX) + p.z - center.z,
      (Math.abs(p.y - center.y) + 2) / (tanY * usableY) + p.z - center.z);
  }
  distance = Math.max(36, distance + 5);
  return { position: { x: center.x, y: center.y, z: center.z + distance }, target: { x: center.x, y: center.y, z: center.z }, up: { x: 0, y: 1, z: 0 } };
}

export function projection(point: LayoutPoint, radius: number, camera: PerspectiveCamera, width: number, height: number) {
  const projected = new Vector3(point.x, point.y, point.z).project(camera);
  const depth = new Vector3(point.x, point.y, point.z).applyMatrix4(camera.matrixWorldInverse).z;
  const radiusPx = radius * height / (2 * Math.tan(camera.fov * Math.PI / 360) * Math.max(0.001, -depth - radius));
  const x = (projected.x + 1) * width / 2;
  const y = (1 - projected.y) * height / 2;
  return { x, y, radiusPx, z: projected.z, inFrustum: projected.z > -1 && projected.z < 1 && x-radiusPx >= SAFETY && x+radiusPx <= width-SAFETY && y-radiusPx >= SAFETY && y+radiusPx <= height-SAFETY };
}

export function cameraFromState(state: CameraState, width: number, height: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(46, width / height, 0.1, 500);
  camera.position.set(state.position.x, state.position.y, state.position.z);
  camera.up.set(state.up.x, state.up.y, state.up.z);
  camera.lookAt(state.target.x, state.target.y, state.target.z);
  camera.updateMatrixWorld();
  return camera;
}
