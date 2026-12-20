import type { GraphViewState, LayoutSnapshot, VisibleGraph } from "@/contracts";
import { generateMockGraph } from "@/modules/data-retrieval/mock-graph";
import type { BasicFrame } from "@/modules/rendering/basic/input";

// Route-only static test grid. Not a LayoutEngine or a semantic visibility policy.
export function createMockInput(seed: string, mobile: boolean): { stored: number; frame: BasicFrame } {
  const stored = generateMockGraph(1000,seed);
  const nodeLimit = mobile ? 120 : 180;
  // Sample B deliberately excludes all pinned landmarks. IDs and real relations stay intact.
  const pool = seed === "m1-basic-b" ? stored.nodes.filter(n=>!n.pinned) : stored.nodes;
  const names:Record<string,string>={YOU:"我",English:"英语",Vocabulary:"词汇",Listening:"听力",Speaking:"口语","Sea English":"航海英语","Sea Career":"航海职业",Exam:"考试","Ship Work":"船上工作",Abroad:"海外",Salary:"薪资",Automation:"自动化",Work:"工作",Overtime:"加班",Fatigue:"疲劳",Finance:"财务",Saving:"储蓄",Investing:"投资",Projects:"项目"};
  const nodes = pool.slice(0,nodeLimit).map(n=>({...n,title:names[n.title]??n.title.replace(/^Synthetic /,"模拟节点 "),summary:"模拟测试数据，不含真实个人信息。"}));
  const ids = new Set(nodes.map(n=>n.id));
  const graph: VisibleGraph = {graphVersion:stored.graphVersion,communityVersion:stored.communityVersion,layoutVersion:1,focusNodeId:null,lod:1,nodes,edges:stored.edges.filter(e=>ids.has(e.sourceId)&&ids.has(e.targetId)),supernodes:[],bridges:[]};
  const columns = 12, rows = Math.ceil(nodes.length/columns);
  const layout: LayoutSnapshot = {graphVersion:graph.graphVersion,communityVersion:graph.communityVersion,layoutVersion:1,createdAt:"2026-09-08T00:00:00.000Z",positions:Object.fromEntries(nodes.map((node,i)=>[node.id,{x:(i%columns-(columns-1)/2)*2.2,y:(Math.floor(i/columns)-(rows-1)/2)*1.5,z:0}]))};
  const view: GraphViewState = {selectedNodeId:null,focusNodeId:null,expandedCommunityIds:[],searchQuery:"",lod:1,history:[],camera:{position:{x:0,y:0,z:mobile?68:50},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}}};
  return {stored:stored.nodes.length,frame:{graph,layout,view,presentation:{mobile,nodeLimit,labelLimit:4,labelIds:[0,columns-1,Math.floor(nodes.length/2),nodes.length-1].map(i=>nodes[i]!.id)}}};
}
