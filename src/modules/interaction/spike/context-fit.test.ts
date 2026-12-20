import { describe, expect, it } from "vitest";
import { createSpikeFixture } from "@/modules/rendering/spike/fixture";
import { DeterministicLayoutAdapter } from "@/modules/layout/spike/deterministic-layout";
import { cameraFromState, CONTEXT_IDS, fitContext, projection, radiusFor } from "./context-fit";
import { InterruptibleCameraTransition } from "./camera-transition";
import { overlaps } from "@/modules/rendering/spike/screen-evidence";

describe("M1-R01 failure-sensitive context fit",()=>{
  for(const [width,height] of [[936,700],[386,469]]) it(`rejects legacy distance24 and fits ${width}x${height}`,async()=>{
    const layout=await new DeterministicLayoutAdapter().layout(createSpikeFixture().baseGraph,null);
    const old=new InterruptibleCameraTransition();old.focus(layout.positions["node-sea-career"]!,0);
    const legacy=cameraFromState(old.step(1000),width!,height!);
    expect(CONTEXT_IDS.every(id=>projection(layout.positions[id]!,2,legacy,width!,height!).inFrustum)).toBe(false);
    for(const focus of CONTEXT_IDS) {
      const fitted=cameraFromState(fitContext(layout,width!,height!,focus),width!,height!);
      expect(CONTEXT_IDS.every(id=>projection(layout.positions[id]!,radiusFor(id,focus),fitted,width!,height!).inFrustum)).toBe(true);
    }
  });
  it("advances to the actual interruption time and applies reduced-motion synchronously",()=>{
    const c=new InterruptibleCameraTransition();
    const goal={position:{x:10,y:2,z:80},target:{x:10,y:2,z:0},up:{x:0,y:1,z:0}};
    c.moveTo(goal,0);const actual=c.step(250);
    c.moveTo({...goal,position:{x:-10,y:2,z:80}},250);
    expect(c.step(250)).toEqual(actual);
    c.moveTo(goal,260,true);expect(c.current).toEqual(goal);expect(c.moving).toBe(false);
  });
  it("detects label overlap independent of DOM existence",()=>{
    expect(overlaps({x:10,y:10,width:80,height:24},{x:70,y:10,width:80,height:24})).toBe(true);
    expect(overlaps({x:10,y:10,width:80,height:24},{x:70,y:40,width:80,height:24})).toBe(false);
  });
});
