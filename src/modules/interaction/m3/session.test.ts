import {afterEach,expect,it,vi} from "vitest";
import {GraphDataSchema,type CameraState,type M3Intent,type M3NavigationContext} from "@/contracts";
import {createContextSession,type ContextSession,type SessionOptions,type Frame,type Outcome,type CameraTransition} from "./index";
import examples from "../../../../docs/milestones/M3-contract/EXAMPLES.json";
const sessions:ContextSession[]=[];
afterEach(async()=>{await Promise.all(sessions.splice(0).map(s=>s.dispose()));vi.useRealTimers();});
const graph=()=>GraphDataSchema.parse(structuredClone(examples.fixtures.F2));
const camera=(z=20):CameraState=>({position:{x:0,y:0,z},target:{x:0,y:0,z:0},up:{x:0,y:1,z:0}});
const intent=(expandedCommunityIds:string[]=[]):M3Intent=>({selectedNodeId:null,focusNodeId:null,expandedCommunityIds,lod:1,excludedNodeIds:[],excludedEdgeIds:[],requiredBridges:[],contextLandmarkIds:["r"],budget:{device:"desktop",entities:180,drawnEdges:360,witnessEdges:360,labels:80}});
function options():SessionOptions{return {graph:graph(),policies:[{key:"m3",layoutVersion:1,config:{coordinate:{sourceId:"test",seed:"seed",context:"m3",spawnRadius:.2,anchorRadius:10},local:{backendRevision:"m2-c02-7c8ec53",maxTicks:100,maxMs:2000,sliceMs:1,alphaDecay:.06},anchorRevision:"membership-v1"}}],policyKey:"m3",backend:async nodes=>({tick(){for(const n of nodes)if(n.fx===undefined)n.x+=.01;return {alpha:0,speed:0};},dispose(){}})};}
async function session(overrides:Partial<SessionOptions>={}){const s=await createContextSession({...options(),...overrides});sessions.push(s);return s;}
function accepted(out:Outcome):Frame{expect(out.status).toBe("committed");if(out.status!=="committed")throw Error(JSON.stringify(out));return out.frame;}
function deferred<T=void>(){let resolve!:(v:T)=>void,reject!:(e:Error)=>void;const promise=new Promise<T>((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}

it("F2 S0 S1 S2 Back restores entire saved intent/camera/layout without push loops",async()=>{
  const s=await session(),s0=accepted(await s.navigate(intent(["A"]),camera(20))),s1=accepted(await s.navigate(intent(["A","B"]),camera(21))),s2=accepted(await s.navigate(intent(["B"]),camera(22)));
  expect(s2.context.committedLayout.canonical.positions.s).toEqual(s0.context.committedLayout.canonical.positions.s);expect(s2.context.committedLayout.canonical.positions.r).toEqual(s0.context.committedLayout.canonical.positions.r);expect(s2.projection.graph.nodes.some(n=>n.id==="s")).toBe(true);
  expect(s.read().backDepth).toBe(2);const b1=accepted(await s.back());expect(b1.context).toEqual(s1.context);expect(b1.projection).toEqual(s1.projection);expect(b1.generation).toBeGreaterThan(s2.generation);expect(s.read().backDepth).toBe(1);
  const b0=accepted(await s.back());expect(b0.context).toEqual(s0.context);expect(s.read().backDepth).toBe(0);expect(await s.back()).toEqual({status:"no-op"});expect(s.read().committed!.context).toEqual(s0.context);expect(s.read().resources.receipts).toBe(1);
});
it("F3 pure SuperNode baseline is atomic success and no legacy history flattening",async()=>{
  const s=await session({graph:GraphDataSchema.parse(structuredClone(examples.fixtures.F3))}),i={...intent(),contextLandmarkIds:[]};const f=accepted(await s.navigate(i,camera()));expect(f.projection.graph.nodes).toHaveLength(0);expect(f.projection.graph.supernodes).toHaveLength(3);expect(f.context.committedLayout.supernodePositions).toHaveProperty("A");expect(f.view.history).toEqual([]);expect(f.view.searchQuery).toBe("");
});
it("pending camera/progress never replaces committed or becomes Back history",async()=>{
  const gate=deferred<{identity:Parameters<CameraTransition>[0]["identity"];camera:CameraState}>();let input!:Parameters<CameraTransition>[0];let count=0;
  const s=await session({camera:async x=>{if(++count===1)return {identity:x.identity,camera:x.camera};input=x;return gate.promise;}}),old=accepted(await s.navigate(intent(["A"]),camera()));
  const pending=s.navigate(intent(["A","B"]),camera(30));await vi.waitFor(()=>expect(input).toBeDefined());expect(input.progress(input.identity,camera(25))).toBe(true);expect(s.read().pending!.previewCamera).toEqual(camera(25));expect(s.read().committed!.context).toEqual(old.context);expect(s.read().backDepth).toBe(0);
  gate.resolve({identity:input.identity,camera:input.camera});accepted(await pending);expect(s.read().backDepth).toBe(1);
});
it.each(["resolve","reject"])("out-of-order old projection %s cannot publish/fail newer request",async finish=>{
  const delayed=deferred();let entered=false;const s=await session({gate:async(stage,g)=>{if(stage==="projection"&&g===1){entered=true;await delayed.promise;}}});const old=s.navigate(intent(["A"]),camera());await vi.waitFor(()=>expect(entered).toBe(true));const next=accepted(await s.navigate(intent(["B"]),camera(21)));expect(await old).toEqual({status:"cancelled"});if(finish==="resolve")delayed.resolve();else delayed.reject(Error("late"));await Promise.resolve();expect(s.read().committed).toEqual(next);expect(s.read().error).toBeNull();expect(s.read().resources.receipts).toBe(1);
});
it("Back during forward camera cancels unsaved candidate and restores last committed stack target",async()=>{
  let held!:Parameters<CameraTransition>[0];const d=deferred<Awaited<ReturnType<CameraTransition>>>();const s=await session({camera:async x=>{if(x.camera.position.z===99){held=x;return d.promise;}return {identity:x.identity,camera:x.camera};}});
  const first=accepted(await s.navigate(intent(["A"]),camera())),second=accepted(await s.navigate(intent(["A","B"]),camera(21))),forward=s.navigate(intent(["B"]),camera(99));await vi.waitFor(()=>expect(held).toBeDefined());
  const back=accepted(await s.back());expect(back.context).toEqual(first.context);expect(await forward).toEqual({status:"cancelled"});expect(held.signal.aborted).toBe(true);expect(held.progress(held.identity,camera(88))).toBe(false);d.resolve({identity:held.identity,camera:held.camera});expect(s.read().committed!.context).not.toEqual(second.context);expect(s.read().resources.receipts).toBe(1);
});
it("repeated pending Back targets same stack entry; Back after commit targets next",async()=>{
  let delay=false,entered=false;const d=deferred();const s=await session({gate:async(stage)=>{if(delay&&stage==="projection"){delay=false;entered=true;await d.promise;}}});const a=accepted(await s.navigate(intent(["A"]),camera())),b=accepted(await s.navigate(intent(["B"]),camera(21)));await s.navigate(intent(["A","B"]),camera(22));delay=true;const old=s.back();await vi.waitFor(()=>expect(entered).toBe(true));const latest=accepted(await s.back());expect(latest.context).toEqual(b.context);expect(await old).toEqual({status:"cancelled"});d.resolve();expect(s.read().backDepth).toBe(1);expect(accepted(await s.back()).context).toEqual(a.context);
});
it("empty Back cancels initial pending work without inventing a baseline",async()=>{const d=deferred(),s=await session({gate:()=>d.promise}),old=s.navigate(intent(),camera());expect(await s.back()).toEqual({status:"no-op"});expect(await old).toEqual({status:"cancelled"});d.resolve();expect(s.read().committed).toBeNull();expect(s.read().resources.receipts).toBe(0);});
it.each(["camera-reject","camera-mismatch","camera-invalid","projection","layout-budget"])("%s failure never pushes or publishes half-frame",async kind=>{
  let fail=false;const opts=options();if(kind==="layout-budget")opts.policies[0]!.config.local.maxTicks=2;
  const s=await session({...opts,camera:async x=>{if(fail&&kind==="camera-reject")throw Error("camera");return {identity:x.identity,camera:fail&&kind==="camera-mismatch"?camera(33):fail&&kind==="camera-invalid"?{...x.camera,up:{x:0,y:0,z:0}}:x.camera};}}),base=accepted(await s.navigate(intent(["A"]),camera()));fail=true;
  const i=intent(["A","B"]);if(kind==="projection")i.focusNodeId="unknown";const out=await s.navigate(i,camera(21));expect(out.status).toBe("failed");expect(s.read().committed!.context).toEqual(base.context);expect(s.read().backDepth).toBe(0);expect(s.read().resources.receipts).toBe(1);
});
it.each(["source","versions","policy","intent","forged-coordinate"])("restore %s mismatch is expired and leaves current untouched",async kind=>{
  const s=await session(),base=accepted(await s.navigate(intent(["A"]),camera())),x=structuredClone(base.context);if(kind==="source")x.committedLayout.identity.source.contentDigest="0".repeat(64);if(kind==="versions")x.committedLayout.identity.versions.graphVersion++;if(kind==="policy")x.committedLayout.identity.policy.layoutPolicyDigest="1".repeat(64);if(kind==="intent")x.intent.expandedCommunityIds=["B"];if(kind==="forged-coordinate")x.committedLayout.canonical.positions.a!.x++;
  expect(await s.restore(x)).toEqual({status:"failed",code:"expired-context"});expect(s.read().committed!.context).toEqual(base.context);expect(s.read().backDepth).toBe(0);
});
it.each([null,{}, {focusNodeId:"a",camera:camera(),lod:1}])("malformed/legacy context %j is not migrated",async x=>{const s=await session();expect(await s.restore(x)).toEqual({status:"failed",code:"invalid-input"});expect(s.read().committed).toBeNull();});
it("context lossy extra fields, nonfinite and getter inputs reject without invoking accessor",async()=>{
  const s=await session(),base=accepted(await s.navigate(intent(["A"]),camera()));const x=structuredClone(base.context);Object.assign(x.camera,{extra:"ignored"});expect((await s.restore(x)).status).toBe("failed");const y=structuredClone(base.context);y.camera.position.x=Infinity;expect((await s.restore(y)).status).toBe("failed");let called=false;Object.defineProperty(y,"intent",{get(){called=true;return base.context.intent;},enumerable:true});expect((await s.restore(y)).status).toBe("failed");expect(called).toBe(false);
});
it("captured input and emitted/read snapshots are isolated",async()=>{
  const opts=options(),init=createContextSession(opts);(opts.graph as ReturnType<typeof graph>).nodes[0]!.title="after";const s=await init;sessions.push(s);const i=intent(["A"]),c=camera(),run=s.navigate(i,c);i.expandedCommunityIds=[];c.position.z=100;const f=accepted(await run);expect(f.context.intent.expandedCommunityIds).toEqual(["A"]);expect(f.context.camera.position.z).toBe(20);f.context.camera.position.z=500;const snap=s.read();snap.committed!.projection.graph.nodes[0]!.title="fake";expect(s.read().committed!.context.camera.position.z).toBe(20);expect(s.read().committed!.projection.graph.nodes[0]!.title).not.toBe("fake");
});
it("same-content current/history/pending references release only at final retirement",async()=>{
  const s=await session(),a=accepted(await s.navigate(intent(["A"]),camera()));accepted(await s.restore(structuredClone(a.context)));accepted(await s.restore(structuredClone(a.context)));expect(s.read().resources).toMatchObject({receipts:1,references:3,distinct:1});
  await s.discardOldest(1);expect(s.read().resources).toMatchObject({receipts:1,references:2});expect(accepted(await s.back()).context).toEqual(a.context);expect(s.read().resources).toMatchObject({receipts:1,references:1});
});
it("history capacity refuses without eviction; explicit prune releases retired receipt",async()=>{
  const s=await session({historyLimit:1}),a=accepted(await s.navigate(intent(["A"]),camera())),b=accepted(await s.navigate(intent(["B"]),camera(21)));expect(await s.navigate(intent(),camera())).toEqual({status:"failed",code:"capacity"});expect(s.read().backDepth).toBe(1);expect(s.read().committed!.context).toEqual(b.context);await s.discardOldest(1);expect(s.read().resources.receipts).toBe(1);expect(await s.restore(a.context)).toEqual({status:"failed",code:"expired-context"});accepted(await s.navigate(intent(["A","B"]),camera(22)));
});
it("receipt capacity preserves current, restore/back reuse existing receipt without new slot",async()=>{const s=await session({historyLimit:3,receiptLimit:1}),a=accepted(await s.navigate(intent(),camera()));expect(await s.navigate(intent(["A"]),camera())).toEqual({status:"failed",code:"capacity"});accepted(await s.restore(a.context));expect(accepted(await s.back()).context).toEqual(a.context);expect(s.read().resources.receipts).toBe(1);});
it("cancelled issued candidate returns slot before reissuance, including equal timestamp",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(new Date("2026-09-09T00:00:00Z"));let first=true;const d=deferred<Awaited<ReturnType<CameraTransition>>>();const s=await session({receiptLimit:1,camera:async x=>{if(first){first=false;return d.promise;}return {identity:x.identity,camera:x.camera};}});const old=s.navigate(intent(),camera());await vi.waitFor(()=>expect(s.read().pending?.stage).toBe("camera"));const next=accepted(await s.navigate(intent(),camera()));expect(await old).toEqual({status:"cancelled"});expect(s.read().resources).toMatchObject({receipts:1,references:1});accepted(await s.restore(next.context));
});
it.each(["registry","adapter"])("factory rejects %s injection and returned API exposes no signing/release handles",async key=>{const opts=options();Object.assign(opts,{[key]:{}});await expect(createContextSession(opts)).rejects.toThrow("注入");const s=await session();expect(Object.keys(s).sort()).toEqual(["navigate","restore","back","cancel","discardOldest","read","subscribe","guardCommitted","dispose"].sort());expect(Object.isFrozen(s)).toBe(true);});
it("cross-session contexts cannot claim trust and destroying one leaves other intact",async()=>{const a=await session(),b=await session(),first=accepted(await a.navigate(intent(),camera())),second=accepted(await b.navigate(intent(["A"]),camera()));expect(await b.restore(first.context)).toEqual({status:"failed",code:"expired-context"});await a.dispose();accepted(await b.restore(second.context));expect(b.read().resources.receipts).toBe(1);});
it("dispose cancels camera, blocks stale progress/commit callbacks and unsubscribes",async()=>{let input!:Parameters<CameraTransition>[0];const d=deferred<Awaited<ReturnType<CameraTransition>>>(),listener=vi.fn(),s=await session({camera:async x=>{input=x;return d.promise;}});s.subscribe(listener);const pending=s.navigate(intent(),camera());await vi.waitFor(()=>expect(input).toBeDefined());const before=listener.mock.calls.length;await s.dispose();expect(await pending).toEqual({status:"cancelled"});expect(input.progress(input.identity,camera())).toBe(false);d.resolve({identity:input.identity,camera:input.camera});expect(listener).toHaveBeenCalledTimes(before);expect(s.read()).toMatchObject({disposed:true,committed:null,backDepth:0,resources:{receipts:0,references:0,jobs:0}});});
it("committed side-effect guard rejects old generation even when identity repeats",async()=>{const s=await session(),a=accepted(await s.navigate(intent(),camera())),effect=vi.fn();expect(s.guardCommitted(a.generation,a.context.committedLayout.identity,effect)).toBe(true);const b=accepted(await s.restore(a.context));expect(s.guardCommitted(a.generation,a.context.committedLayout.identity,effect)).toBe(false);expect(s.guardCommitted(b.generation,b.context.committedLayout.identity,effect)).toBe(true);expect(effect).toHaveBeenCalledTimes(2);});
it("subscriber mutation/errors cannot poison commit; unsubscribe and reentrant navigation remain atomic",async()=>{const s=await session(),outcomes:Promise<Outcome>[]=[];let fired=false;const off=s.subscribe(state=>{if(state.committed&&!state.pending&&!fired){fired=true;state.committed.context.camera.position.z=999;outcomes.push(s.navigate(intent(["B"]),camera(21)));}throw Error("observer");});accepted(await s.navigate(intent(["A"]),camera()));accepted(await outcomes[0]!);off();expect(s.read().committed!.context.intent.expandedCommunityIds).toEqual(["B"]);expect(s.read().backDepth).toBe(1);});
it("camera progress wrong identity never updates even current pending",async()=>{let input!:Parameters<CameraTransition>[0];const d=deferred<Awaited<ReturnType<CameraTransition>>>(),s=await session({camera:async x=>{input=x;return d.promise;}}),run=s.navigate(intent(),camera());await vi.waitFor(()=>expect(input).toBeDefined());const wrong=structuredClone(input.identity);wrong.requestDigest="0".repeat(64);expect(input.progress(wrong,camera(22))).toBe(false);expect(s.read().pending!.previewCamera).toBeNull();d.resolve({identity:wrong,camera:input.camera});expect(await run).toEqual({status:"failed",code:"camera-failed"});expect(s.read().resources.receipts).toBe(0);});
// Keep explicit type-level reminder that public history is non-recursive and complete.
const contextTypeCheck=(context:M3NavigationContext)=>context.format;
void contextTypeCheck;

it("async last-reference release is serialized before equal-content reissuance",async()=>{
  vi.useFakeTimers({toFake:["Date"]});vi.setSystemTime(new Date("2026-09-09T00:00:00Z"));
  let first=true,firstCamera=false;const cameraDone=deferred<Awaited<ReturnType<CameraTransition>>>(),releaseDone=deferred();
  const s=await session({receiptLimit:1,camera:async x=>{if(first){first=false;firstCamera=true;return cameraDone.promise;}return {identity:x.identity,camera:x.camera};}});
  const old=s.navigate(intent(),camera());await vi.waitFor(()=>expect(firstCamera).toBe(true));
  const native=crypto.subtle.digest.bind(crypto.subtle);let blocked=false;
  const spy=vi.spyOn(crypto.subtle,"digest").mockImplementation(async(algorithm,data)=>{
    const text=new TextDecoder().decode(data);if(!blocked&&text.includes('"canonical"')&&text.includes('"supernodePositions"')){blocked=true;await releaseDone.promise;}return native(algorithm,data);
  });
  try{
    let finished=false;const newer=s.navigate(intent(),camera()).then(o=>{finished=true;return o;});await vi.waitFor(()=>expect(blocked).toBe(true));await vi.waitFor(()=>expect(s.read().pending?.stage).toBe("layout"));
    expect(finished).toBe(false);expect(s.read().resources.receipts).toBe(1);releaseDone.resolve();accepted(await newer);expect(await old).toEqual({status:"cancelled"});expect(s.read().resources).toMatchObject({receipts:1,references:1});
  }finally{releaseDone.resolve();spy.mockRestore();}
});
it.each(["resolve","reject"])("late production solver factory %s after replacement cannot overwrite committed",async how=>{
  const backend=deferred<Awaited<ReturnType<NonNullable<SessionOptions["backend"]>>>>();let called=false;const dispose=vi.fn();
  const s=await session({backend:()=>{called=true;return backend.promise;}}),a=accepted(await s.navigate(intent(["A"]),camera())),old=s.navigate(intent(["A","B"]),camera(21));await vi.waitFor(()=>expect(called).toBe(true));
  const next=accepted(await s.navigate(intent(["A"]),camera(22)));expect(await old).toEqual({status:"cancelled"});
  if(how==="resolve"){backend.resolve({tick(){throw Error("must not tick");},dispose});await vi.waitFor(()=>expect(dispose).toHaveBeenCalledOnce());}else backend.reject(Error("late backend failure"));
  expect(s.read().committed).toEqual(next);expect(next.context.committedLayout.canonical.positions).toEqual(a.context.committedLayout.canonical.positions);expect(s.read().resources.receipts).toBe(2);
});
it("Back observer starts next request during asynchronous retirement without half-popped state",async()=>{
  const s=await session(),a=accepted(await s.navigate(intent(["A"]),camera()));await s.navigate(intent(["B"]),camera(21));let ran=false;const next:Promise<Outcome>[]=[];
  const off=s.subscribe(state=>{if(!ran&&!state.pending&&state.committed?.context.camera.position.z===20){ran=true;expect(state.backDepth).toBe(0);next.push(s.navigate(intent(["A","B"]),camera(22)));}});
  expect(accepted(await s.back()).context).toEqual(a.context);accepted(await next[0]!);off();expect(s.read().backDepth).toBe(1);expect(s.read().resources.references).toBe(2);
});
it.each(["content","version","seed"])("new actual %s source/session rejects old context without disturbing new baseline",async kind=>{
  const old=await session(),f=accepted(await old.navigate(intent(["A"]),camera())),opts=options();if(kind==="content")(opts.graph as ReturnType<typeof graph>).nodes[0]!.title="new content";if(kind==="version")opts.policies[0]!.layoutVersion=2;if(kind==="seed")opts.policies[0]!.config.coordinate.seed="new seed";
  const fresh=await session(opts),base=accepted(await fresh.navigate(intent(["A"]),camera()));expect(await fresh.restore(f.context)).toEqual({status:"failed",code:"expired-context"});expect(fresh.read().committed!.context).toEqual(base.context);
});
it("Back retains full non-default intent and camera, not only expanded IDs",async()=>{
  const s=await session(),i:M3Intent={...intent(),focusNodeId:"s",selectedNodeId:"b",lod:2,excludedNodeIds:["a"],excludedEdgeIds:["e3"],requiredBridges:[{edgeId:"e2",sourceCommunityId:"A",targetCommunityId:"B"}],budget:{device:"mobile",entities:120,drawnEdges:100,witnessEdges:80,labels:35}};
  const a=accepted(await s.navigate(i,camera(27)));await s.navigate(intent(["A","B"]),camera(40));const back=accepted(await s.back());expect(back.context).toEqual(a.context);expect(back.view).toMatchObject({selectedNodeId:"b",focusNodeId:"s",lod:2,searchQuery:"",camera:camera(27)});expect(back.projection.graph.bridges).toHaveLength(1);
});
it("obsolete queued projection gate does not start",async()=>{const gate=vi.fn(async()=>{}),s=await session({gate}),old=s.navigate(intent(["A"]),camera());accepted(await s.navigate(intent(["B"]),camera()));expect(await old).toEqual({status:"cancelled"});expect(gate.mock.calls.some(call=>(call as unknown[])[1]===1)).toBe(false);});
it("cancelled before camera start never invokes transition hook",async()=>{const cameraHook=vi.fn<CameraTransition>(async x=>({identity:x.identity,camera:x.camera})),s=await session({camera:cameraHook});const off=s.subscribe(state=>{if(state.pending?.stage==="camera")s.cancel();});expect(await s.navigate(intent(),camera())).toEqual({status:"cancelled"});off();expect(cameraHook).not.toHaveBeenCalled();expect(s.read().resources.receipts).toBe(0);});
it("synchronous first-stage observer disposal waits for the registered job",async()=>{const s=await session(),disposed=deferred<void>();s.subscribe(state=>{if(state.pending?.stage==="projection")void s.dispose().then(()=>disposed.resolve());});const task=s.navigate(intent(),camera());await disposed.promise;expect(s.read().resources.jobs).toBe(0);expect(await task).toEqual({status:"cancelled"});});

it('Atlas opt-in history restores the actual departure camera without changing the legacy default',async()=>{
 const s=await session({preserveDepartureCamera:true});
 accepted(await s.navigate(intent(["A"]),camera(20)));
 const departure=camera(37);accepted(await s.navigate(intent(["B"]),departure));
 departure.position.z=999;
 const restored=accepted(await s.back());expect(restored.context.camera.position.z).toBe(37);
 expect(restored.view.camera).toEqual(restored.context.camera);
});
