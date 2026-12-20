import { describe, expect, it } from "vitest";
import { clearOfUi, contained, inset, intersection, type ViewportEvidence } from "./viewport-evidence";
describe("M1-R02 actual viewport",()=>{
  it("rejects the MASTER mobile force-career label despite fitting Canvas",()=>{
    const host={x:13,y:-217.484375,width:386,height:468.828125};
    const viewport={x:0,y:0,width:412,height:839};
    const canvasLabel={x:54.296875,y:187.765625,width:80,height:24};
    expect(contained(canvasLabel,inset({...host,x:0,y:0}))).toBe(true);
    const clientLabel={...canvasLabel,x:host.x+canvasLabel.x,y:host.y+canvasLabel.y};
    expect(contained(clientLabel,inset(intersection(host,viewport)))).toBe(false);
  });
  it("intersects layout and visual viewport and excludes real UI rectangles",()=>{
    const host={x:10,y:10,width:400,height:600},layout={x:0,y:0,width:412,height:839},visual={x:0,y:100,width:412,height:300};
    const area=intersection(host,layout,visual);
    expect(area).toEqual({x:10,y:100,width:400,height:300});
    const viewport:ViewportEvidence={host,layout,visual,intersection:area,safe:inset(area),occluders:[{x:50,y:180,width:80,height:40}],scrollX:0,scrollY:0,controlsScrollTop:0};
    expect(contained({x:60,y:190,width:20,height:20},viewport.safe)).toBe(true);
    expect(clearOfUi({x:60,y:190,width:20,height:20},viewport)).toBe(false);
    expect(contained({x:60,y:450,width:20,height:20},viewport.safe)).toBe(false);
  });
});
