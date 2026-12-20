import {Vector3, Spherical} from "three";
import type {CameraState} from "@/contracts";

export interface NavigationTargetContext {
  camera: CameraState;
  visiblePoints?: Array<{x: number; y: number; z: number}>;
  focusPoint?: {x: number; y: number; z: number} | null;
  spawnRadius?: number;
}

const v = (p: {x: number; y: number; z: number}) => new Vector3(p.x, p.y, p.z);

/**
 * Robustly estimates the effective working distance / scale in front of the camera.
 * Uses actual spatial distances, never the arbitrary first-person aim span.
 * A focus behind the eye still supplies a continuous scale when flying past it.
 */
export function estimateNavigationDistance(context: NavigationTargetContext): number {
  const {camera, visiblePoints, focusPoint, spawnRadius = 2.2} = context;
  const eye = v(camera.position);
  const finitePoint = (p: {x: number; y: number; z: number}) => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z);
  // Keep the same spatial reference when crossing or turning away from a focus.
  if (focusPoint) {
    const dist = finitePoint(focusPoint) ? v(focusPoint).distanceTo(eye) : NaN;
    if (Number.isFinite(dist)) {
      return Math.max(0.4, Math.min(dist, 1200));
    }
  }

  // The nearest visible-set point remains continuous across the camera plane.
  if (visiblePoints && visiblePoints.length > 0) {
    let nearestDist = Infinity;
    for (let i = 0; i < visiblePoints.length; i++) {
      const point = visiblePoints[i]!;
      if (!finitePoint(point)) continue;
      nearestDist = Math.min(nearestDist, v(point).distanceTo(eye));
    }
    if (Number.isFinite(nearestDist)) {
      return Math.max(0.4, Math.min(nearestDist, 1200));
    }
  }

  // 3. Fallback: Stable space scale based on spawnRadius, independent of first-person aim distance
  return Math.max(1.0, (Number.isFinite(spawnRadius) && spawnRadius > 0 ? spawnRadius : 2.2) * 2.5);
}

/**
 * Normalized smooth zoom delta calculation.
 * Responsive to trackpad fine ticks and wheel bursts.
 */
export function computeZoomStep(
  delta: number,
  deltaMode: number,
  viewportHeight: number,
  navDistance: number
): number {
  // Normalize delta to pixel equivalents: mode 0 = pixel, 1 = line (16px standard), 2 = page
  if (!Number.isFinite(delta) || !delta) return 0;
  const pixels = delta * (deltaMode === 1 ? 16 : deltaMode === 2 ? Math.max(1, viewportHeight) : 1);
  // Scale with current observation distance: close = fine, far = fast
  // 100 pixels wheel input moves ~8% of the distance to the target/field
  const exponent = Math.max(-0.48, Math.min(0.48, pixels * 0.0008));
  const distance = Number.isFinite(navDistance) ? Math.max(0.4, navDistance) : 5.5;
  // Exponential steps compose across fine events. Bound extreme OS bursts to
  // avoid teleporting through the scene while preserving small trackpad ticks.
  return -Math.expm1(exponent) * distance;
}

/**
 * Pan camera proportional to screen space pixels and true observation distance.
 */
export function computePan(
  camera: CameraState,
  dx: number,
  dy: number,
  viewportHeight: number,
  navDistance: number,
  fovDeg = 46
): CameraState {
  const eye = v(camera.position);
  const target = v(camera.target);
  const forward = target.clone().sub(eye);
  const forwardLen = forward.length();
  if (forwardLen > 0.0001) forward.normalize();
  else forward.set(0, 0, -1);

  const upVec = v(camera.up).normalize();
  const right = new Vector3().crossVectors(forward, upVec).normalize();
  const actualUp = new Vector3().crossVectors(right, forward).normalize();

  // Screen-space translation factor based on true observation distance
  const scale = (2 * navDistance * Math.tan((fovDeg * Math.PI) / 360)) / Math.max(1, viewportHeight);
  const translation = right.multiplyScalar(-dx * scale).add(actualUp.multiplyScalar(dy * scale));

  const result = structuredClone(camera);
  for (const part of ['position', 'target'] as const) {
    result[part].x += translation.x;
    result[part].y += translation.y;
    result[part].z += translation.z;
  }
  return result;
}

/**
 * Orbit / Look rotation with normalized view direction and fixed eye position.
 */
export function computeLook(
  camera: CameraState,
  dx: number,
  dy: number,
  viewportWidth: number,
  viewportHeight: number
): CameraState {
  const eye = v(camera.position);
  const target = v(camera.target);
  const forward = target.clone().sub(eye);
  const distance = Math.max(0.1, forward.length());

  // Normalize rotation by viewport dimensions
  const rotSpeedX = (Math.PI * 1.2) / Math.max(300, viewportWidth);
  const rotSpeedY = (Math.PI * 1.0) / Math.max(300, viewportHeight);

  const spherical = new Spherical().setFromVector3(forward);
  spherical.theta -= dx * rotSpeedX;
  spherical.phi = Math.max(0.06, Math.min(Math.PI - 0.06, spherical.phi + dy * rotSpeedY));

  const newTarget = new Vector3().setFromSpherical(spherical).setLength(distance).add(eye);
  return {
    ...structuredClone(camera),
    target: {x: newTarget.x, y: newTarget.y, z: newTarget.z},
    up: {x: 0, y: 1, z: 0}
  };
}
