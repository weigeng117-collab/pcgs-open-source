import {energyCurve,NEBULA_BOW} from './energy';
import type {CameraState, M3Intent, M3ProjectedLayout, M3ProjectionSuccess} from "@/contracts";
import {generateMockGraph} from "@/modules/data-retrieval/mock-graph";
import {entities, title} from "../m3/model";

// A closed subset of the existing synthetic fixture, never additional inferred edges.
export function atlasData(){
  const original=generateMockGraph(1000,"pcg-v0.1"), nodes=original.nodes.slice(0,96).map((node,index)=>({...node,title:index<19?node.title:demoTopics[index-19]!,summary:`探索示例：${index<19?label(node.title):demoTopics[index-19]}。${demoPrompts[index%demoPrompts.length]} 关系沿用合成夹具，仅用于展示探索方式，来源待添加。`})), ids=new Set(nodes.map(n=>n.id));
  const edges=original.edges.filter(e=>ids.has(e.sourceId)&&ids.has(e.targetId)),edgeIds=new Set(edges.map(e=>e.id));
  return {...original,nodes,edges,memberships:original.memberships.filter(m=>ids.has(m.nodeId)),evidence:original.evidence.filter(e=>e.edgeId&&edgeIds.has(e.edgeId))};
}
export const route=["node-you","node-english","node-sea-english","node-sea-career","node-automation"];
const demoTopics=["情境词汇","主动回忆","间隔复习","听力辨音","语音节奏","复述练习","航海术语","沟通确认","工作交接","复盘笔记","学习计划","问题清单","信息检索","阅读策略","概念联系","表达结构","练习反馈","学习迁移","目标拆解","职业路径","技能盘点","任务优先级","时间记录","专注环境","休息安排","压力识别","协作沟通","决策记录","风险识别","应急准备","反馈循环","经验总结","流程观察","自动化边界","工具选择","数据整理","脚本基础","系统思维","输入质量","输出检查","异常处理","可重复流程","操作文档","版本记录","备份习惯","隐私边界","来源核验","证据强度","事实与判断","假设清单","反例搜索","不确定性","因果与相关","观察记录","概念定义","研究问题","主题阅读","知识连接","预算记录","支出分类","现金储备","长期目标","机会成本","收入结构","风险承受","定期回顾","生活节奏","个人价值","行动反馈","项目构想","项目范围","里程碑","验收条件","任务依赖","迭代计划","成果记录","下一步行动"];
const demoPrompts=["将概念放入具体情境，记录一个可检查的例子。","写下已经理解的部分和仍待回答的问题。","把目标拆成可执行的小步骤，并保留复盘记录。","比较不同做法的适用条件，避免把单次经验当成普遍结论。"];
const labels:Record<string,string>={Exam:"职业考试","Ship Work":"船上工作",Abroad:"海外生活",Salary:"薪资",Overtime:"加班",Fatigue:"疲劳",Saving:"储蓄",Investing:"投资"};
export const label=(s:string)=>labels[s]??title(s);
export const relation:Record<string,string>={learns:"学习",specializes_as:"专业延伸",supports:"支持",career_concern:"职业关注",affects:"影响（样本声明）",enables:"提供条件（样本声明）",contributes_to:"促成（样本声明）",related_to:"关联"};
export const initialCamera:CameraState={position:{x:0,y:0,z:70},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}};
export function initialIntent():M3Intent{return {selectedNodeId:null,focusNodeId:null,expandedCommunityIds:["you","english","sea-career","work","finance","projects"].map(id=>`community-${id}`),lod:1,excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[{edgeId:"edge-00002",sourceCommunityId:"community-english",targetCommunityId:"community-sea-career"}],contextLandmarkIds:route,budget:{device:"mobile",entities:120,drawnEdges:180,witnessEdges:180,labels:35}};}
export function focusCamera(p:M3ProjectionSuccess,l:M3ProjectedLayout,width:number,height:number):CameraState{
  if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1)return structuredClone(initialCamera);
  const wanted=new Set(p.intent.contextLandmarkIds);
  if(p.intent.focusNodeId)wanted.add(p.intent.focusNodeId);
  if(!wanted.size&&!p.intent.selectedNodeId)for(const id of [...route,"node-work","node-finance","node-projects"])wanted.add(id);
  if(p.intent.selectedNodeId)wanted.add(p.intent.selectedNodeId);
  for(const bridge of p.graph.bridges){const edge=p.graph.edges.find(e=>e.id===bridge.edgeId);if(edge){wanted.add(edge.sourceId);wanted.add(edge.targetId);}}
  const all=entities(p,l),chosen=all.filter(n=>wanted.has(n.ref.id)),points=(chosen.length?chosen:all).map(n=>n.point);
  // Fit the convex hull of the production quadratic curve. Every point on the
  // curve lies inside this hull, avoiding gaps between finite samples.
  for(const edge of p.graph.edges){if(!wanted.has(edge.sourceId)||!wanted.has(edge.targetId))continue;const a=l.canonical.positions[edge.sourceId],b=l.canonical.positions[edge.targetId];if(a&&b)points.push(energyCurve(a,b,edge.id,NEBULA_BOW).v1);}
  if(!points.length||width<1||height<1)return structuredClone(initialCamera);
  const xs=points.map(v=>v.x),ys=points.map(v=>v.y),zs=points.map(v=>v.z),x=(Math.min(...xs)+Math.max(...xs))/2,y=(Math.min(...ys)+Math.max(...ys))/2,z=(Math.min(...zs)+Math.max(...zs))/2;
  const tan=Math.tan(46*Math.PI/360),aspect=width/height;
  // All fitting uses depth relative to this set, never world-origin Z.
  // Bound each point separately so different depths still fit the UI safe area.
  const top=Math.min(width<760?84:120,height*.24),bottom=Math.min(width<760?90:80,height*.24);
  const upper=(1-2*top/height)*tan,lower=(-1+2*bottom/height)*tan,shift=(upper+lower)/2;
  const half=(upper-lower)*.41,hi=shift+half,lo=shift-half;
  let distance=12;
  for(const point of points){const dx=point.x-x,dy=point.y-y,dz=point.z-z;
    distance=Math.max(distance,dz+2,(Math.abs(dx)+2)/(tan*aspect*.72)+dz,(dy+2+hi*dz)/(hi-shift),(-dy+2-lo*dz)/(shift-lo));
  }
  const cy=y-shift*distance;
  return {position:{x,y:cy,z:z+distance},target:{x,y:cy,z},up:{x:0,y:1,z:0}};
}
