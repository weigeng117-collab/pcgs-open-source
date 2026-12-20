import { describe,expect,it } from "vitest";
import { createMockInput } from "@/app/graph/mock-input";
import { BasicRendererAdapter,labelOrder,pickedId,validateInput,type BasicFrame } from "./input";
import { isSelectionGesture } from "@/modules/interaction/basic/pointer";
import { contains,overlaps } from "./viewport";

function check(f:BasicFrame){return validateInput(f.graph,f.layout,f.view,f.presentation);}
function freeze(value:unknown){if(value&&typeof value==="object"){Object.values(value).forEach(freeze);Object.freeze(value);}}
describe("M1 basic canonical admission",()=>{
  for(const seed of ["basic-unit-a","basic-unit-b"])for(const mobile of [false,true])it(`loads immutable 1k / bounded input ${seed}/${mobile}`,()=>{
    const {stored,frame}=createMockInput(seed,mobile);expect(stored).toBe(1000);expect(frame.graph.nodes).toHaveLength(mobile?120:180);
    const before=JSON.stringify(frame);freeze(frame);const admitted=check(frame);expect(JSON.stringify(frame)).toBe(before);expect(admitted).not.toBe(frame);expect(admitted.view.camera).toEqual(frame.view.camera);
    expect(admitted.graph.edges.every(e=>admitted.graph.nodes.some(n=>n.id===e.sourceId)&&admitted.graph.nodes.some(n=>n.id===e.targetId))).toBe(true);
  });
  it("renders IDs unrelated to the five-stop fixture, preserves selection after reordering",()=>{
    const f=createMockInput("different-ids",false).frame;
    const remap=new Map(f.graph.nodes.map((n,i)=>[n.id,`ordinary-${i}`]));
    f.layout.positions=Object.fromEntries(Object.entries(f.layout.positions).map(([id,p])=>[remap.get(id)!,p]));
    f.graph.nodes=f.graph.nodes.map(n=>({...n,id:remap.get(n.id)!}));f.graph.edges=f.graph.edges.map(e=>({...e,sourceId:remap.get(e.sourceId)!,targetId:remap.get(e.targetId)!}));
    f.presentation.labelIds=f.presentation.labelIds.map(id=>remap.get(id)!);f.view.selectedNodeId="ordinary-57";
    expect(check(f).view.selectedNodeId).toBe("ordinary-57");expect(labelOrder(f)[0]).toBe("ordinary-57");expect(labelOrder(f)).toHaveLength(4);
    f.graph.nodes.reverse();expect(pickedId(check(f),f.graph.nodes.findIndex(n=>n.id==="ordinary-57"))).toBe("ordinary-57");expect(pickedId(f,9999)).toBeNull();
  });
  const failures:Array<[string,(f:BasicFrame)=>void,string]>=[
    ["missing coordinates",f=>{delete f.layout.positions[f.graph.nodes[0]!.id];},"坐标缺失"],
    ["nonfinite",f=>{f.layout.positions[f.graph.nodes[0]!.id]!.x=NaN;},"输入不合法"],
    ["version",f=>{f.layout.layoutVersion++;},"版本"],
    ["community version",f=>{f.layout.communityVersion++;},"版本"],
    ["duplicate IDs",f=>{f.graph.nodes[1]!.id=f.graph.nodes[0]!.id;},"身份重复"],
    ["duplicate edges",f=>{f.graph.edges[1]!.id=f.graph.edges[0]!.id;},"边身份重复"],
    ["duplicate bridges",f=>{const b={edgeId:f.graph.edges[0]!.id,sourceCommunityId:"a",targetCommunityId:"b",score:1};f.graph.bridges=[b,{...b}];},"桥引用重复"],
    ["dangling edge",f=>{f.graph.edges[0]!.sourceId="missing";},"工作集外"],
    ["dangling bridge",f=>{f.graph.bridges=[{edgeId:"missing",sourceCommunityId:"a",targetCommunityId:"b",score:1}];},"桥引用"],
    ["bad selection",f=>{f.view.selectedNodeId="missing";},"不存在"],
    ["bad focus",f=>{f.view.focusNodeId="missing";f.graph.focusNodeId="missing";},"不存在"],
    ["focus mismatch",f=>{f.view.focusNodeId=f.graph.nodes[0]!.id;},"焦点不一致"],
    ["bad labels",f=>{f.presentation.labelIds=["missing"];},"不存在"],
    ["over budget",f=>{f.presentation.nodeLimit=10;},"超过"],
    ["invalid budget",f=>{f.presentation.nodeLimit=181;},"预算配置"],
    ["invalid label budget",f=>{f.presentation.labelLimit=81;},"预算配置"],
    ["mobile label budget",f=>{f.presentation.mobile=true;f.presentation.nodeLimit=120;f.presentation.labelLimit=36;},"预算配置"],
    ["unsupported supernodes",f=>{f.graph.supernodes=[{id:"s",communityId:"c",title:"聚合",memberCount:1,importance:1}];},"不支持聚合"],
    ["invalid camera",f=>{f.view.camera.position={...f.view.camera.target};},"相机方向"],
    ["parallel camera up",f=>{f.view.camera.up={x:0,y:0,z:1};},"共线"],
  ];
  for(const [name,change,message] of failures)it(`rejects ${name} and clears the last published input`,()=>{
    const f=createMockInput("invalid",false).frame;const published:Array<BasicFrame|null>=[];const adapter=new BasicRendererAdapter(f.presentation,v=>published.push(v));
    adapter.render(f.graph,f.layout,f.view);change(f);expect(()=>adapter.render(f.graph,f.layout,f.view)).toThrow(message);expect(published.at(-1)).toBeNull();
  });
  it("accepts empty input; dispose is idempotent and rejects later render",()=>{
    const f=createMockInput("empty",true).frame;f.graph.nodes=[];f.graph.edges=[];f.layout.positions={};f.presentation.labelIds=[];
    expect(check(f).graph.nodes).toHaveLength(0);const published:Array<BasicFrame|null>=[];const adapter=new BasicRendererAdapter(f.presentation,v=>published.push(v));adapter.render(f.graph,f.layout,f.view);adapter.dispose();adapter.dispose();expect(published).toHaveLength(2);expect(published.at(-1)).toBeNull();expect(()=>adapter.render(f.graph,f.layout,f.view)).toThrow("已释放");
  });
  it("suppresses drags and mismatched IDs, recognizes tap",()=>{const a={x:10,y:10,id:"a"};expect(isSelectionGesture(a,{...a,x:12})).toBe(true);expect(isSelectionGesture(a,{...a,x:20})).toBe(false);expect(isSelectionGesture(a,{...a,id:"b"})).toBe(false);});
  it("rejects clipped and UI-covered rectangles",()=>{const safe={x:24,y:24,width:300,height:300};expect(contains({x:-1,y:30,width:100,height:24},safe)).toBe(false);expect(overlaps({x:40,y:40,width:100,height:24},{x:30,y:30,width:200,height:80})).toBe(true);});
});
