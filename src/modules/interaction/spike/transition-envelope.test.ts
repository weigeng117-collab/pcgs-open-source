import { describe, expect, it } from "vitest";
import { createSpikeFixture } from "@/modules/rendering/spike/fixture";
import { DeterministicLayoutAdapter } from "@/modules/layout/spike/deterministic-layout";
import { InterruptibleCameraTransition } from "./camera-transition";
import { cameraFromState, contextIds, fitContext, LABEL_WIDTH, PATH_IDS, projection, radiusFor, SAFETY } from "./context-fit";

describe("M1-R03 source/target reserved envelope",()=>{
  for(const [width,height] of [[935,694],[386,470.53125]]) {
    it(`rejects the previous local fit and reserves both contexts at ${width}x${height}`,async()=>{
      const layout=await new DeterministicLayoutAdapter().layout(createSpikeFixture().baseGraph,null);
      const old=fitContext(layout,width!,height!,"node-sea-career",46,contextIds("node-sea-career"));
      const clipped=projection(layout.positions["node-automation"]!,1.1,cameraFromState(old,width!,height!),width!,height!);
      expect(clipped.x+LABEL_WIDTH/2).toBeGreaterThan(width!-SAFETY);
      const source=fitContext(layout,width!,height!,"node-sea-career");
      const camera=cameraFromState(source,width!,height!);
      for(const id of new Set([...contextIds("node-sea-career"),...contextIds("node-automation")])) {
        const p=projection(layout.positions[id]!,1.1,camera,width!,height!);
        expect(p.inFrustum).toBe(true);
        expect(p.x-LABEL_WIDTH/2).toBeGreaterThanOrEqual(SAFETY);
        expect(p.x+LABEL_WIDTH/2).toBeLessThanOrEqual(width!-SAFETY);
      }
    });
    it(`keeps every target within the envelope during full and interrupted paths at ${width}x${height}`,async()=>{
      const layout=await new DeterministicLayoutAdapter().layout(createSpikeFixture().baseGraph,null);
      const controller=new InterruptibleCameraTransition(fitContext(layout,width!,height!,null));
      let now=0;
      for(const duration of [800,100]) for(const focus of [...PATH_IDS,"node-sea-career","node-automation","node-english","node-you"]) {
        const before=controller.step(now);
        controller.moveTo(fitContext(layout,width!,height!,focus),now);
        expect(controller.step(now)).toEqual(before);
        for(let t=0;t<=duration;t+=16) {
          const camera=cameraFromState(controller.step(now+t),width!,height!);
          for(const id of contextIds(focus)) {
            const p=projection(layout.positions[id]!,radiusFor(id,focus),camera,width!,height!);
            expect(p.inFrustum).toBe(true);
            expect(p.x-LABEL_WIDTH/2).toBeGreaterThanOrEqual(SAFETY);
            expect(p.x+LABEL_WIDTH/2).toBeLessThanOrEqual(width!-SAFETY);
          }
        }
        now+=duration;
      }
      const goal=fitContext(layout,width!,height!,"node-automation");
      controller.moveTo(goal,now,true);
      expect(controller.current).toEqual(goal);
      expect(controller.moving).toBe(false);
    });
  }
});
