import {CameraStateSchema,GraphDataSchema,M3ProjectedLayoutSchema,M3ProjectionIdentitySchema,M3ProjectionRequestSchema,M3ProjectionSuccessSchema,type GraphData,type LayoutPoint,type M3LayoutResult,type M3ProjectedLayout,type M3ProjectionRequest,type M3ProjectionSuccess,type VisibleGraph} from "@/contracts";
import {prepareProjectionSource,type ProjectionSource} from "@/modules/graph-core/m3";
import {anchorPosition,createSnapshot,LayoutCancelledError,validateCurrentSnapshot,type FoundationPolicy} from "../basic/foundation";
import {LocalSolver,SolverBudgetError,type BackendFactory} from "../local/solver";
import {threeBackend} from "../local/three-backend";
import {copy,digest,freeze,json} from "./json";
import {registryState,type PolicyRegistry} from "./registry";

export type LayoutHistory={request:M3ProjectionRequest;projection:M3ProjectionSuccess;layout:M3ProjectedLayout};
export type LocalPlan={activeIds:string[];boundaryIds:string[];fixedIds:string[];localSize:number};
export type LayoutValidation={ok:true}|{ok:false;reason:string};
const canonicalGraph=(p:M3ProjectionSuccess):VisibleGraph=>({...copy(p.graph),supernodes:[]});
const same=(a:unknown,b:unknown)=>json(a)===json(b);
const admission=Symbol("prepared graph admission");
function plan(p:M3ProjectionSuccess,h:LayoutHistory|null,fixedOverview=false):LocalPlan{
  if(fixedOverview)return {activeIds:[],boundaryIds:[],fixedIds:p.graph.nodes.map(n=>n.id).sort(),localSize:0};
  // Persistent shared/hidden coordinates win over new visibility reasons. Only genuinely
  // newly exposed coordinates relax; a collapse never moves the surviving shared node.
  const oldVisible=new Set(h?.projection.nodeReasons.map(r=>r.nodeId)??[]);
  const active=new Set(p.graph.nodes.filter(n=>h&&!n.pinned&&!oldVisible.has(n.id)&&!Object.hasOwn(h.layout.canonical.positions,n.id)).map(n=>n.id));
  const boundary=new Set<string>();
  for(const e of p.graph.edges){if(active.has(e.sourceId)&&!active.has(e.targetId))boundary.add(e.targetId);if(active.has(e.targetId)&&!active.has(e.sourceId))boundary.add(e.sourceId);}
  return {activeIds:[...active].sort(),boundaryIds:[...boundary].sort(),fixedIds:p.graph.nodes.filter(n=>!active.has(n.id)).map(n=>n.id).sort(),localSize:active.size+boundary.size};
}
/** Same existing CameraState geometry thresholds; no motion/controller or rendering. */
export function validateLayoutCamera(raw:unknown):boolean{
  try{const {position:p,target:t,up:u}=CameraStateSchema.parse(copy(raw));const d={x:t.x-p.x,y:t.y-p.y,z:t.z-p.z};
    const length=Math.hypot(d.x,d.y,d.z),up=Math.hypot(u.x,u.y,u.z),cross=Math.hypot(d.y*u.z-d.z*u.y,d.z*u.x-d.x*u.z,d.x*u.y-d.y*u.x);
    return [length,up,cross].every(Number.isFinite)&&length>=.001&&up>=.001&&cross>=.000001;
  }catch{return false;}
}

class ProjectedLayoutAdapter {
  private generation=0;
  private disposed=false;
  private readonly registryStop=()=>this.stop();
  private engine:LocalSolver|null=null;
  private owners:LocalSolver[]=[];
  private readonly nodeIds:Set<string>;
  private readonly members:Map<string,string[]>;
  constructor(token:symbol,private readonly graph:GraphData,readonly source:ProjectionSource,private readonly registry:PolicyRegistry,private readonly backend:BackendFactory){
    if(token!==admission)throw Error("必须通过完整源准备入口");
    Object.defineProperty(this,"source",{value:source,writable:false,configurable:false,enumerable:true});
    registryState(registry).stops.add(this.registryStop);
    this.nodeIds=new Set(graph.nodes.map(n=>n.id));this.members=new Map(graph.nodes.map(n=>[n.id,[]]));
    for(const m of graph.memberships)this.members.get(m.nodeId)!.push(m.communityId);
    for(const ids of this.members.values())ids.sort();
  }
  stop():void{this.generation++;this.engine?.stop();}
  dispose():void{if(this.disposed)return;this.stop();this.disposed=true;try{registryState(this.registry).stops.delete(this.registryStop);}catch{/* Registry already released its observers. */}}
  diagnostics(){return this.owners.map(e=>e.diagnostics());}
  private policy(request:M3ProjectionRequest):FoundationPolicy{
    const e=this.registry.resolve(request.policy.layoutPolicyKey);
    if(e.digest!==request.policy.layoutPolicyDigest||e.config.coordinate.sourceId!==request.source.sourceId||e.layoutVersion!==request.versions.layoutVersion)throw Error("策略来源/key/版本/digest不匹配");
    // Check actual immutable registration, not a caller-supplied registry implementation.
    if(registryState(this.registry).entries.get(e.key)!==e)throw Error("策略未注册");
    for(const [node,ids] of Object.entries(e.config.coordinate.nodeAnchors))if(!this.nodeIds.has(node)||!same(ids,this.members.get(node)))throw Error("显式anchor声明必须匹配完整Membership集合");
    const nodeAnchors=Object.fromEntries([...this.members].map(([node,ids])=>[node,ids.map(id=>JSON.stringify(["community",id]))]));
    return {...copy(e.config.coordinate),nodeAnchors,previousTrust:"caller-attested"};
  }
  private async projection(request:M3ProjectionRequest,p:M3ProjectionSuccess):Promise<void>{
    this.policy(request);
    if(!(await this.source.validate(request,p)).ok)throw Error("生产投影R1-R4拒绝");
    // Fail explicitly before the legacy record parser can erase this key. No ID remapping.
    if(p.graph.nodes.some(n=>n.id==="__proto__")||p.graph.supernodes.some(n=>n.id==="__proto__"))throw Error("旧坐标record不支持__proto__，需MASTER裁定");
    const b=p.intent.budget;
    if(p.graph.nodes.length+p.graph.supernodes.length>b.entities||p.graph.edges.length+p.summaries.length>b.drawnEdges||p.witnessEdges.length>b.witnessEdges||p.labelTargets.length>b.labels)throw Error("显示预算不符");
  }
  private supernodes(p:M3ProjectionSuccess,policy:FoundationPolicy):Record<string,LayoutPoint>{
    return Object.fromEntries(p.graph.supernodes.map(s=>[s.id,anchorPosition(JSON.stringify(["community",s.communityId]),policy)]));
  }
  private checkResult(request:M3ProjectionRequest,p:M3ProjectionSuccess,raw:M3ProjectedLayout):void{
    const parsed=M3ProjectedLayoutSchema.parse(raw),policy=this.policy(request);
    // Existing nested record parsing must not silently erase coordinates or fields.
    if(!same(parsed,raw)||!same(raw.identity,p.identity))throw Error("布局身份/shape不匹配");
    validateCurrentSnapshot(canonicalGraph(p),raw.canonical);
    if(Object.keys(raw.canonical.positions).some(id=>!this.nodeIds.has(id)||id==="__proto__"))throw Error("历史坐标不属于完整受信源");
    if(!same(raw.supernodePositions,this.supernodes(p,policy)))throw Error("SuperNode覆盖/稳定anchor不匹配");
  }
  private async history(h:LayoutHistory):Promise<void>{
    await this.projection(h.request,h.projection);this.checkResult(h.request,h.projection,h.layout);
    if(!registryState(this.registry).issued.has(await digest(h.layout)))throw Error("历史没有本注册表已提交来源凭据");
  }
  async validate(request:M3ProjectionRequest,projection:M3ProjectionSuccess,candidate:unknown):Promise<LayoutValidation>{
    try{
      const r=copy(request),p=copy(projection),c=copy(candidate) as M3ProjectedLayout;
      await this.projection(r,p);this.checkResult(r,p,c);
      // Foreign copies are accepted; forged coordinates/motion cannot manufacture a solver receipt.
      if(!registryState(this.registry).issued.has(await digest(c)))throw Error("未知布局运行来源或伪造motion");
      return {ok:true};
    }catch(error){return {ok:false,reason:String(error)};}
  }
  async layout(request:M3ProjectionRequest,projection:M3ProjectionSuccess,previous:LayoutHistory|null=null):Promise<M3LayoutResult>{
    if(this.disposed)throw new LayoutCancelledError();
    this.stop();const generation=this.generation;
    const current=()=>{if(generation!==this.generation)throw new LayoutCancelledError();};
    // Cannot serialize a failed result without a valid identity: malformed envelope rejects.
    const identity=M3ProjectionIdentitySchema.parse(copy(projection.identity));
    const failed=(code:"invalid-projection"|"incompatible-history"|"solver-budget"|"solver-error"):M3LayoutResult=>({status:"failed",identity:copy(identity),code});
    let r:M3ProjectionRequest,p:M3ProjectionSuccess,h:LayoutHistory|null;
    try{r=copy(request);p=copy(projection);M3ProjectionRequestSchema.parse(r);M3ProjectionSuccessSchema.parse(p);h=previous===null?null:copy(previous);}catch{return failed("invalid-projection");}
    try{await this.projection(r,p);}catch{current();return failed("invalid-projection");}current();
    if(h){try{await this.history(h);}catch{current();return failed("incompatible-history");}current();
      if(!same(h.layout.identity.source,p.identity.source)||!same(h.layout.identity.versions,p.identity.versions)||!same(h.layout.identity.policy,p.identity.policy))return failed("incompatible-history");}
    const policy=this.policy(r),local=plan(p,h,policy.placement==="global-anchor-v1"),graph=canonicalGraph(p);
    try{
      let canonical=createSnapshot(graph,h?.layout.canonical??null,policy,new Date().toISOString());
      let motion:M3ProjectedLayout["motion"]={mode:"static",reason:!h?"initial":local.localSize>13?"local-cap-exceeded":"no-active",localSize:local.localSize};
      if(h&&local.activeIds.length&&local.localSize<=13){
        const options=this.registry.resolve(r.policy.layoutPolicyKey).config.local;
        const engine=new LocalSolver({...options,policy,activeIds:local.activeIds,boundaryIds:local.boundaryIds},this.backend);
        this.engine=engine;this.owners=this.owners.filter(e=>Object.values(e.resources).some(Boolean));this.owners.push(engine);
        canonical=await engine.layout(graph,canonical);current();
        const report=engine.diagnostics().report;
        if(report?.phase!=="settled")throw Error("后端未真正收敛");
        motion={mode:"settled",localSize:local.localSize,ticks:report.ticks};
      }
      current();const result:M3ProjectedLayout={status:"success",identity:copy(p.identity),canonical,supernodePositions:this.supernodes(p,policy),motion};
      this.checkResult(r,p,result);
      if(h)for(const [id,point] of Object.entries(h.layout.canonical.positions))if(!same(result.canonical.positions[id],point))throw Error("受信历史点发生移动");
      const receipt=await digest(result);current();const state=registryState(this.registry);
      if(!state.issued.has(receipt)&&state.issued.size>=state.limit)throw Error("会话凭据已满；调用方须释放不再保留的历史");
      state.issued.add(receipt);return copy(result);
    }catch(error){current();if(error instanceof LayoutCancelledError)throw error;return failed(error instanceof SolverBudgetError?"solver-budget":"solver-error");}
  }
  async localPlan(request:M3ProjectionRequest,projection:M3ProjectionSuccess,previous:LayoutHistory|null):Promise<LocalPlan>{
    const r=copy(request),p=copy(projection),h=previous===null?null:copy(previous);await this.projection(r,p);if(h){await this.history(h);if(!same(h.layout.identity.source,p.identity.source)||!same(h.layout.identity.versions,p.identity.versions)||!same(h.layout.identity.policy,p.identity.policy))throw Error("历史策略不兼容");}return plan(p,h,this.policy(r).placement==="global-anchor-v1");
  }
}

/** Full graph captured before await; reusable public 02 handle and private matching graph. */
export async function prepareProjectedLayout(input:unknown,registry:PolicyRegistry,options:{backend?:BackendFactory}={}):Promise<ProjectedLayoutAdapter>{
  registryState(registry);
  const backend=options.backend??threeBackend;
  const detached=copy(input),graph=GraphDataSchema.parse(detached),source=await prepareProjectionSource(detached);
  return new ProjectedLayoutAdapter(admission,freeze(graph),source,registry,backend);
}
