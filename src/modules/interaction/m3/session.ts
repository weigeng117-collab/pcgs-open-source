import {CameraStateSchema,M3IntentSchema,M3NavigationContextSchema,type CameraState,type GraphViewState,type M3Intent,type M3NavigationContext,type M3ProjectedLayout,type M3ProjectionIdentity,type M3ProjectionRequest,type M3ProjectionSuccess} from "@/contracts";
import {createPolicyRegistry,prepareProjectedLayout,validateLayoutCamera,type PolicyRegistration,type LayoutHistory} from "@/modules/layout/m3";
import {copy,equal,fingerprint} from "./value";

type Adapter=Awaited<ReturnType<typeof prepareProjectedLayout>>;
type Backend=NonNullable<NonNullable<Parameters<typeof prepareProjectedLayout>[2]>["backend"]>;
export type Stage="projection"|"layout"|"camera"|"validation";
export type CameraTransition=(input:{generation:number;identity:M3ProjectionIdentity;camera:CameraState;signal:AbortSignal;progress:(identity:M3ProjectionIdentity,camera:CameraState)=>boolean})=>Promise<{identity:M3ProjectionIdentity;camera:CameraState}>;
export type CameraResolver=(input:{generation:number;identity:M3ProjectionIdentity;intent:M3Intent;projection:M3ProjectionSuccess;layout:M3ProjectedLayout;requestedCamera:CameraState;signal:AbortSignal})=>Promise<CameraState>;
export type SessionOptions={graph:unknown;policies:readonly PolicyRegistration[];policyKey:string;historyLimit?:number;receiptLimit?:number;backend?:Backend;camera?:CameraTransition;resolveCamera?:CameraResolver;preserveDepartureCamera?:boolean;gate?:(stage:Stage,generation:number,signal:AbortSignal)=>Promise<void>};
export type Frame={generation:number;context:M3NavigationContext;projection:M3ProjectionSuccess;view:GraphViewState};
type Failure="invalid-input"|"invalid-projection"|"layout-failed"|"expired-context"|"camera-failed"|"capacity";
export type Outcome={status:"committed";frame:Frame}|{status:"cancelled"}|{status:"no-op"}|{status:"failed";code:Failure};
export type SessionState={generation:number;disposed:boolean;committed:Frame|null;backDepth:number;pending:{generation:number;stage:Stage;identity:M3ProjectionIdentity|null;previewCamera:CameraState|null}|null;error:Failure|null;resources:{receipts:number;references:number;distinct:number;jobs:number}};
export interface ContextSession{
  navigate(intent:M3Intent,camera:CameraState):Promise<Outcome>;
  restore(context:unknown):Promise<Outcome>;
  back():Promise<Outcome>;
  cancel():void;
  discardOldest(count:number):Promise<void>;
  read():SessionState;
  subscribe(listener:(state:SessionState)=>void):()=>void;
  guardCommitted(generation:number,identity:M3ProjectionIdentity,effect:()=>void):boolean;
  dispose():Promise<void>;
}
class Invalid extends Error{constructor(readonly code:Failure){super(code);}}
class Cancelled extends Error{}
type Entry={frame:Frame;request:M3ProjectionRequest;key:string};
type Job={generation:number;controller:AbortController;identity:M3ProjectionIdentity|null;key?:string};

/** Resource ownership is structural: no registry/adapter injection or mutable handle export. */
export async function createContextSession(options:SessionOptions):Promise<ContextSession>{
  const allowed=new Set(["graph","policies","policyKey","historyLimit","receiptLimit","backend","camera","resolveCamera","preserveDepartureCamera","gate"]);
  for(const k of Reflect.ownKeys(options)){const d=Object.getOwnPropertyDescriptor(options,k)!;if(typeof k!=="string"||!allowed.has(k)||!("value" in d))throw Error("未知会话选项或资源注入");}
  const graph=copy(options.graph),policies=copy(options.policies),policyKey=options.policyKey,historyLimit=options.historyLimit??16,backend=options.backend,gate=options.gate,resolveCamera=options.resolveCamera,preserveDepartureCamera=options.preserveDepartureCamera===true;
  const camera:CameraTransition=options.camera??(async input=>({identity:copy(input.identity),camera:copy(input.camera)}));
  if(!Number.isInteger(historyLimit)||historyLimit<0||historyLimit>128)throw Error("historyLimit必须在0–128");
  const registry=await createPolicyRegistry(policies,{receiptLimit:options.receiptLimit??historyLimit+2});
  let adapter:Adapter;
  try{registry.resolve(policyKey);adapter=await prepareProjectedLayout(graph,registry,backend?{backend}:{});}catch(error){registry.dispose();throw error;}
  let generation=0,disposed=false,committed:Entry|null=null,stack:Entry[]=[],active:Job|null=null,pending:SessionState["pending"]=null,error:Failure|null=null;
  let disposal:Promise<void>|null=null;
  const listeners=new Set<(state:SessionState)=>void>(),jobs=new Set<Promise<Outcome>>(),refs=new Map<string,{count:number;layout:M3ProjectedLayout}>();
  let queue:Promise<unknown>=Promise.resolve();
  const mutate=<T>(fn:()=>Promise<T>|T):Promise<T>=>{const next=queue.then(fn);queue=next.catch(()=>undefined);return next;};
  const current=(j:Job)=>{if(disposed||j.generation!==generation||j.controller.signal.aborted)throw new Cancelled();};
  const read=():SessionState=>copy({generation,disposed,committed:committed?.frame??null,backDepth:stack.length,pending,error,resources:{receipts:registry.stats().receipts,references:[...refs.values()].reduce((n,r)=>n+r.count,0),distinct:refs.size,jobs:jobs.size}});
  const emit=()=>{if(disposed)return;const notification=read();for(const listener of [...listeners]){if(disposed||generation!==notification.generation)break;try{listener(copy(notification));}catch{/* Listener failure cannot roll back an atomic commit. */}}};
  const hold=async(layout:M3ProjectedLayout)=>{const key=await fingerprint(layout),r=refs.get(key);if(r)r.count++;else refs.set(key,{count:1,layout:copy(layout)});return key;};
  const release=async(key:string)=>{const r=refs.get(key);if(!r)throw Error("引用计数不匹配");if(r.count===1){await registry.release(r.layout);refs.delete(key);}else r.count--;};
  const drop=(j:Job)=>mutate(async()=>{if(j.key!==undefined){await release(j.key);delete j.key;}});
  const invalidate=(announce:boolean)=>{generation++;if(active){active.controller.abort();adapter.stop();void drop(active).catch(()=>undefined);}active=null;pending=null;error=null;if(announce)emit();};
  const cancel=()=>invalidate(true);
  const begin=():Job=>{invalidate(false);const j:Job={generation,controller:new AbortController(),identity:null};active=j;return j;};
  const wait=<T>(promise:Promise<T>,j:Job):Promise<T>=>new Promise((resolve,reject)=>{
    const abort=()=>reject(new Cancelled());
    if(j.controller.signal.aborted){promise.catch(()=>undefined);reject(new Cancelled());return;}
    j.controller.signal.addEventListener("abort",abort,{once:true});
    promise.then(resolve,reject).finally(()=>j.controller.signal.removeEventListener("abort",abort));
  });
  const stage=async(j:Job,s:Stage)=>{current(j);pending={generation:j.generation,stage:s,identity:j.identity?copy(j.identity):null,previewCamera:null};emit();current(j);if(gate)await wait(Promise.resolve().then(()=>{current(j);return gate(s,j.generation,j.controller.signal);}),j);current(j);};
  const requestFor=(intent:M3Intent):M3ProjectionRequest=>{const p=registry.resolve(policyKey);return {source:{sourceId:p.config.coordinate.sourceId,contentDigest:adapter.source.contentDigest},versions:{...adapter.source.versions,layoutVersion:p.layoutVersion},policy:{projectionRevision:"m3-projection-v1",layoutPolicyKey:p.key,layoutPolicyDigest:p.digest},intent:copy(intent)};};
  const history=(entry:Entry):LayoutHistory=>({request:entry.request,projection:entry.frame.projection,layout:entry.frame.context.committedLayout});
  const frameFor=(j:Job,context:M3NavigationContext,projection:M3ProjectionSuccess):Frame=>({generation:j.generation,context:copy(context),projection:copy(projection),view:{selectedNodeId:context.intent.selectedNodeId,focusNodeId:context.intent.focusNodeId,expandedCommunityIds:[...context.intent.expandedCommunityIds],lod:context.intent.lod,camera:copy(context.camera),searchQuery:"",history:[]}});

  async function run(j:Job,kind:"navigate"|"restore"|"back",input:unknown,target?:Entry):Promise<Outcome>{
    try{
      current(j);
      if(kind==="back"&&!target){active=null;emit();return {status:"no-op"};}
      if(kind!=="back"&&committed&&stack.length>=historyLimit)throw new Invalid("capacity");
      let saved:M3NavigationContext|null=null,intent:M3Intent,targetCamera:CameraState,departureCamera:CameraState|undefined;
      try{
        if(kind==="navigate"){
          const x=input as {intent:M3Intent;camera:CameraState};
          if(!equal(M3IntentSchema.parse(x.intent),x.intent)||!equal(CameraStateSchema.parse(x.camera),x.camera))throw Error("输入有损解析");
          intent=x.intent;targetCamera=x.camera;if(preserveDepartureCamera)departureCamera=copy(x.camera);
        }else{
          saved=input as M3NavigationContext;
          const parsed=M3NavigationContextSchema.parse(saved);if(!equal(parsed,saved))throw Error("上下文有损解析");intent=saved.intent;targetCamera=saved.camera;
        }
        if(!validateLayoutCamera(targetCamera))throw Error("相机非法");
      }catch{throw new Invalid("invalid-input");}
      const request=requestFor(intent);
      await stage(j,"projection");const projection=await adapter.source.project(request);current(j);
      if(projection.status!=="success")throw new Invalid(saved?"expired-context":"invalid-projection");
      j.identity=copy(projection.identity);
      if(saved&&!equal(saved.committedLayout.identity,projection.identity))throw new Invalid("expired-context");
      const prior=committed;let layout:M3ProjectedLayout;
      if(saved){
        if(!(await adapter.validate(request,projection,saved.committedLayout)).ok)throw new Invalid("expired-context");current(j);
        layout=copy(saved.committedLayout);await mutate(async()=>{current(j);j.key=await hold(layout);});current(j);
      }else{
        await stage(j,"layout");
        layout=await mutate(async()=>{
          current(j);if(registry.stats().receipts>=registry.stats().limit)throw new Invalid("capacity");
          const result=await adapter.layout(request,projection,prior?history(prior):null);
          if(result.status!=="success")throw new Invalid("layout-failed");
          // Even a result that became stale after issuance must acquire a tracked reference
          // before the generation check, so its finally path can reclaim it.
          j.key=await hold(result);current(j);return result;
        });current(j);
      }
      if(kind==="navigate"&&resolveCamera){
        await stage(j,"validation");
        if(!(await adapter.source.validate(request,projection)).ok||!(await adapter.validate(request,projection,layout)).ok)throw new Invalid("expired-context");current(j);
        try{
          const resolved=await wait(Promise.resolve().then(()=>{current(j);return resolveCamera({...copy({generation:j.generation,identity:projection.identity,intent,projection,layout,requestedCamera:targetCamera}),signal:j.controller.signal});}),j);current(j);
          const isolated=copy(resolved);
          if(!equal(CameraStateSchema.parse(isolated),isolated)||!validateLayoutCamera(isolated))throw Error("相机解析非法");
          targetCamera=isolated;
        }catch(e){if(e instanceof Cancelled)throw e;throw new Invalid("camera-failed");}
      }
      await stage(j,"camera");
      const completed=await wait(Promise.resolve().then(()=>{current(j);return camera({generation:j.generation,identity:copy(projection.identity),camera:copy(targetCamera),signal:j.controller.signal,progress:(identity,c)=>{
        try{current(j);if(!equal(identity,j.identity)||!validateLayoutCamera(c)||pending?.stage!=="camera")return false;pending.previewCamera=copy(c);emit();return true;}catch{return false;}
      }});}),j);current(j);
      if(!equal(completed.identity,projection.identity)||!validateLayoutCamera(completed.camera)||!equal(completed.camera,targetCamera))throw new Invalid("camera-failed");
      await stage(j,"validation");
      if(!(await adapter.source.validate(request,projection)).ok||!(await adapter.validate(request,projection,layout)).ok)throw new Invalid("expired-context");current(j);
      const context:M3NavigationContext={format:"m3-context-v1",intent:copy(intent),camera:copy(targetCamera),committedLayout:copy(layout)};
      if(!equal(M3NavigationContextSchema.parse(context),context))throw new Invalid("invalid-input");
      const frame=frameFor(j,context,projection);
      return await mutate(async()=>{
        current(j);if(j.key===undefined)throw Error("候选凭据缺失");
        const retired:string[]=[];
        if(kind==="back"){
          if(stack.at(-1)!==target)throw new Invalid("expired-context");
          stack.pop();if(committed)retired.push(committed.key);retired.push(target!.key);
        }else if(committed){if(stack.length>=historyLimit)throw new Invalid("capacity");const previous=copy(committed);
          if(departureCamera){previous.frame.context.camera=copy(departureCamera);previous.frame.view.camera=copy(departureCamera);}
          stack.push(previous);}
        // Stack/current/pending change synchronously. Async reclamation follows publication
        // while still holding the issuance lock; it can never leave a half-popped Back.
        committed={frame,request:copy(request),key:j.key};delete j.key;pending=null;active=null;error=null;emit();
        for(const key of retired)await release(key);
        return {status:"committed",frame:copy(frame)};
      });
    }catch(e){
      if(disposed||j.generation!==generation||j.controller.signal.aborted||e instanceof Cancelled)return {status:"cancelled"};
      const code:Failure=e instanceof Invalid?e.code:pending?.stage==="camera"?"camera-failed":"layout-failed";
      error=code;pending=null;active=null;emit();return {status:"failed",code};
    }finally{await drop(j);}
  }
  function dispatch(kind:"navigate"|"restore"|"back",value?:unknown):Promise<Outcome>{
    if(disposed)return Promise.resolve({status:"cancelled"});const j=begin();let input:unknown,target:Entry|undefined;
    try{target=kind==="back"?stack.at(-1):undefined;input=copy(kind==="back"?(target?.frame.context??null):value);}catch{error="invalid-input";active=null;emit();return Promise.resolve({status:"failed",code:"invalid-input"});}
    // Register before any synchronous stage notification can reenter dispose().
    const task=Promise.resolve().then(()=>run(j,kind,input,target));jobs.add(task);void task.then(()=>jobs.delete(task),()=>jobs.delete(task));return task;
  }
  return Object.freeze({
    navigate:(intent:M3Intent,camera:CameraState)=>dispatch("navigate",{intent,camera}),restore:(context:unknown)=>dispatch("restore",context),back:()=>dispatch("back"),cancel,read,
    subscribe(listener:(s:SessionState)=>void){if(disposed)return()=>{};listeners.add(listener);return()=>{listeners.delete(listener);};},
    guardCommitted(g:number,identity:M3ProjectionIdentity,effect:()=>void){if(disposed||g!==generation||committed?.frame.generation!==g||!equal(committed.frame.context.committedLayout.identity,identity))return false;effect();return true;},
    async discardOldest(count:number){if(disposed)return;if(!Number.isInteger(count)||count<0||count>stack.length)throw Error("裁剪数量不合法");cancel();await mutate(async()=>{const removed=stack.splice(0,count);for(const e of removed)await release(e.key);emit();});},
    dispose(){
      if(disposal)return disposal;
      let done!:()=>void,failed!:(error:unknown)=>void;
      disposal=new Promise<void>((resolve,reject)=>{done=resolve;failed=reject;});
      disposed=true;cancel();listeners.clear();adapter.dispose();registry.dispose();
      void(async()=>{await Promise.allSettled([...jobs]);await queue;refs.clear();stack=[];committed=null;pending=null;})().then(done,failed);
      return disposal;
    },
  });
}
