import type {CameraState,M3DisplayRef,M3ProjectedLayout,M3ProjectionSuccess} from "@/contracts";
import type {Rect} from "../basic/viewport";
import {overlaps} from "../basic/viewport";
export const key=(ref:M3DisplayRef)=>JSON.stringify([ref.kind,ref.id]);
const names:Record<string,string>={English:"英语","Sea English":"航海英语","Sea Career":"航海职业",YOU:"我",Vocabulary:"词汇",Listening:"听力",Speaking:"口语",Automation:"自动化",Work:"工作",Finance:"财务",Projects:"项目"};
export const title=(s:string)=>names[s]??s.replace(/^Synthetic /,"模拟节点 ");
export function entities(p:M3ProjectionSuccess,l:M3ProjectedLayout){return [...p.graph.nodes.map(n=>({ref:{kind:"node" as const,id:n.id},title:title(n.title),point:l.canonical.positions[n.id]!,radius:.28})),...p.graph.supernodes.map(n=>({ref:{kind:"supernode" as const,id:n.id},title:title(n.title),point:l.supernodePositions[n.id]!,radius:.55}))];}
export function freeArea(safe:Rect,occluders:Rect[]){
  let candidates=[safe];
  for(const o of occluders)candidates=candidates.flatMap(r=>!overlaps(r,o)?[r]:[
    {x:r.x,y:r.y,width:Math.max(0,o.x-r.x),height:r.height},
    {x:Math.max(r.x,o.x+o.width),y:r.y,width:Math.max(0,r.x+r.width-Math.max(r.x,o.x+o.width)),height:r.height},
    {x:r.x,y:r.y,width:r.width,height:Math.max(0,o.y-r.y)},
    {x:r.x,y:Math.max(r.y,o.y+o.height),width:r.width,height:Math.max(0,r.y+r.height-Math.max(r.y,o.y+o.height))},
  ].filter(v=>v.width>0&&v.height>0));
  return candidates.sort((a,b)=>b.width*b.height-a.width*a.height)[0]??{...safe,width:0,height:0};
}
export function fit(p:M3ProjectionSuccess,l:M3ProjectedLayout,area:{host:Rect;safe:Rect;occluders:Rect[]}):CameraState{
  const points=entities(p,l).map(n=>n.point),free=freeArea(area.safe,area.occluders),margin=58;
  if(free.width<margin*2+20||free.height<margin*2+20)throw Error("有效视口不足");
  const xs=points.map(v=>v.x),ys=points.map(v=>v.y),zs=points.map(v=>v.z);
  const cx=(Math.min(...xs,0)+Math.max(...xs,0))/2,cy=(Math.min(...ys,0)+Math.max(...ys,0))/2;
  const spanX=Math.max(...xs,0)-Math.min(...xs,0)+2,spanY=Math.max(...ys,0)-Math.min(...ys,0)+2;
  const tan=Math.tan(46*Math.PI/360),aspect=area.host.width/area.host.height;
  const distance=Math.max(8,spanX/(2*tan*aspect*(free.width-2*margin)/area.host.width),spanY/(2*tan*(free.height-2*margin)/area.host.height));
  const dx=((free.x+free.width/2-area.host.x)/area.host.width-.5)*2,dy=(.5-(free.y+free.height/2-area.host.y)/area.host.height)*2;
  const x=cx-dx*distance*tan*aspect,y=cy-dy*distance*tan;
  return {position:{x,y,z:Math.max(...zs,0)+distance},target:{x,y,z:0},up:{x:0,y:1,z:0}};
}
