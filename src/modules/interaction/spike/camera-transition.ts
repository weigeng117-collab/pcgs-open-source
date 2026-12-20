import type { CameraState, LayoutPoint } from "@/contracts";

export const HOME_CAMERA: CameraState = {
  position: { x: 0, y: 10, z: 72 },
  target: { x: 0, y: 0, z: 0 },
  up: { x: 0, y: 1, z: 0 },
};

type CameraTransition = {
  from: CameraState;
  to: CameraState;
  startedAt: number;
  duration: number;
};

function cloneCamera(camera: CameraState): CameraState {
  return {
    position: { ...camera.position },
    target: { ...camera.target },
    up: { ...camera.up },
  };
}
function mix(first: number, second: number, amount: number): number {
  return first + (second - first) * amount;
}

function mixPoint(first: LayoutPoint, second: LayoutPoint, amount: number): LayoutPoint {
  return {
    x: mix(first.x, second.x, amount),
    y: mix(first.y, second.y, amount),
    z: mix(first.z, second.z, amount),
  };
}

export class InterruptibleCameraTransition {
  private currentValue: CameraState;
  private transition: CameraTransition | null = null;
  private tokenValue = 0;

  constructor(initial = HOME_CAMERA, private readonly reducedMotion = false) {
    this.currentValue = cloneCamera(initial);
  }

  get current(): CameraState {
    return cloneCamera(this.currentValue);
  }

  get token(): number {
    return this.tokenValue;
  }

  get moving(): boolean { return this.transition !== null; }

  moveTo(camera: CameraState, now: number, reducedMotion = false): number {
    this.step(now);
    if (reducedMotion) return this.setImmediate(camera);
    return this.start(camera, now, 780);
  }

  focus(target: LayoutPoint, now: number, distance = 24): number {
    const offset = {
      x: this.currentValue.position.x - this.currentValue.target.x,
      y: this.currentValue.position.y - this.currentValue.target.y,
      z: this.currentValue.position.z - this.currentValue.target.z,
    };
    const length = Math.hypot(offset.x, offset.y, offset.z) || 1;
    const next: CameraState = {
      position: {
        x: target.x + (offset.x / length) * distance,
        y: target.y + (offset.y / length) * distance,
        z: target.z + (offset.z / length) * distance,
      },
      target: { ...target },
      up: { x: 0, y: 1, z: 0 },
    };
    return this.start(next, now, 780);
  }

  home(now: number): number {
    return this.start(HOME_CAMERA, now, 920);
  }

  setImmediate(camera: CameraState): number {
    this.tokenValue += 1;
    this.transition = null;
    this.currentValue = cloneCamera(camera);
    return this.tokenValue;
  }

  interrupt(): number {
    this.tokenValue += 1;
    this.transition = null;
    return this.tokenValue;
  }

  step(now: number): CameraState {
    if (!this.transition) {
      return this.current;
    }
    const rawProgress = this.reducedMotion
      ? 1
      : Math.min(1, Math.max(0, (now - this.transition.startedAt) / this.transition.duration));
    const progress = rawProgress * rawProgress * (3 - 2 * rawProgress);
    this.currentValue = {
      position: mixPoint(this.transition.from.position, this.transition.to.position, progress),
      target: mixPoint(this.transition.from.target, this.transition.to.target, progress),
      up: mixPoint(this.transition.from.up, this.transition.to.up, progress),
    };
    if (rawProgress === 1) {
      this.transition = null;
    }
    return this.current;
  }

  private start(to: CameraState, now: number, duration: number): number {
    this.tokenValue += 1;
    this.transition = {
      from: this.current,
      to: cloneCamera(to),
      startedAt: now,
      duration,
    };
    return this.tokenValue;
  }
}

export function orbitCamera(camera: CameraState, deltaX: number, deltaY: number): CameraState {
  const offset = {
    x: camera.position.x - camera.target.x,
    y: camera.position.y - camera.target.y,
    z: camera.position.z - camera.target.z,
  };
  const radius = Math.max(8, Math.hypot(offset.x, offset.y, offset.z));
  const theta = Math.atan2(offset.x, offset.z) - deltaX * 0.006;
  const currentPhi = Math.acos(Math.min(1, Math.max(-1, offset.y / radius)));
  const phi = Math.min(Math.PI - 0.15, Math.max(0.15, currentPhi + deltaY * 0.006));
  return {
    position: {
      x: camera.target.x + radius * Math.sin(phi) * Math.sin(theta),
      y: camera.target.y + radius * Math.cos(phi),
      z: camera.target.z + radius * Math.sin(phi) * Math.cos(theta),
    },
    target: { ...camera.target },
    up: { ...camera.up },
  };
}
