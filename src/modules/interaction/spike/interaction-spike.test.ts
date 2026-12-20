import { describe, expect, it } from "vitest";
import { HOME_CAMERA, InterruptibleCameraTransition, orbitCamera } from "./camera-transition";
import { isPickGesture } from "./pointer-intent";

describe("M1 interaction spike", () => {
  it("maps a short pointer gesture to pick and rejects drag", () => {
    expect(isPickGesture({ x: 20, y: 20 }, { x: 24, y: 22 })).toBe(true);
    expect(isPickGesture({ x: 20, y: 20 }, { x: 38, y: 22 })).toBe(false);
  });

  it("interrupts an older focus transition from the current camera state", () => {
    const controller = new InterruptibleCameraTransition();
    const firstToken = controller.focus({ x: -20, y: 0, z: 0 }, 0);
    const middle = controller.step(300);
    const secondToken = controller.focus({ x: 12, y: 2, z: 0 }, 300);
    const afterInterrupt = controller.step(300);

    expect(secondToken).toBeGreaterThan(firstToken);
    expect(afterInterrupt).toEqual(middle);
    expect(controller.step(2_000).target).toEqual({ x: 12, y: 2, z: 0 });
  });

  it("applies reduced motion immediately and drag-orbit preserves the target", () => {
    const controller = new InterruptibleCameraTransition(HOME_CAMERA, true);
    controller.focus({ x: 5, y: 2, z: 1 }, 0);
    expect(controller.step(1).target).toEqual({ x: 5, y: 2, z: 1 });
    const orbited = orbitCamera(controller.current, 16, -8);
    expect(orbited.target).toEqual(controller.current.target);
    expect(orbited.position).not.toEqual(controller.current.position);
  });
});
