import { z } from "zod";
import { LayoutSnapshotSchema, type LayoutSnapshot, type VisibleGraph } from "@/contracts";
import { validateCurrentSnapshot } from "@/modules/layout/basic/foundation";
import type { fixture } from "./fixture";

type Fixture=ReturnType<typeof fixture>;
export const normalRunPolicy={maxTicks:600,maxMs:10000,sliceMs:8,alphaDecay:0.06} as const;
export type CacheStorage=Pick<Storage,"getItem"|"setItem"|"removeItem">;
export type CacheState="reading"|"empty"|"restored"|"saved"|"invalid"|"unavailable"|"write-failed"|"cleared"|"clear-failed"|"benchmark"|"available";
export const cacheMessages:Record<CacheState,string>={reading:"正在读取本地布局…",empty:"无本地缓存，使用初始布局。",restored:"已恢复本地布局，未启动求解。",saved:"已保存当前提交到本机。",invalid:"缓存不兼容或损坏，已回到初始布局。",unavailable:"无法读取本地缓存，使用初始布局。", "write-failed":"本地保存失败，已回到初始布局。",cleared:"已清除当前样本与视口缓存。","clear-failed":"清除缓存失败；已显示初始布局。",benchmark:"性能模式的结果未写入缓存。",available:"切换样本从初始开始；刷新可恢复缓存。"};

// Full canonical content, not a short hash and not an authenticity signature.
export function canonical(value:unknown):string {
  if(Array.isArray(value))return `[${Array.from(value,canonical).join(",")}]`;
  if(value!==null&&typeof value==="object"&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null))return `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical((value as Record<string,unknown>)[k])}`).join(",")}}`;
  if(value===null||typeof value==="string"||typeof value==="boolean"||typeof value==="number"&&Number.isFinite(value))return JSON.stringify(value);
  throw new Error("缓存身份仅支持明确的JSON内容");
}
const byId=<T extends {id:string}>(items:T[])=>[...items].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
function content(graph:VisibleGraph){return canonical({...graph,nodes:byId(graph.nodes),edges:byId(graph.edges),supernodes:byId(graph.supernodes),bridges:[...graph.bridges].sort((a,b)=>a.edgeId<b.edgeId?-1:a.edgeId>b.edgeId?1:0)});}
const Scope=z.object({sourceId:z.string(),seed:z.string(),policy:z.string(),workingSet:z.string()}).strict();
const Envelope=z.object({format:z.literal(1),added:z.boolean(),scope:Scope,snapshot:LayoutSnapshotSchema}).strict();

export class LayoutCache {
  readonly key:string;
  readonly counters={reads:0,writes:0,removes:0};
  private readonly data:Fixture;
  private readonly scopes:Record<"initial"|"full",z.infer<typeof Scope>>;
  constructor(data:Fixture,private readonly storage:()=>CacheStorage){
    this.data=structuredClone(data);
    this.key=`pcg:layout-lab:mock:v1:${encodeURIComponent(data.policy.seed)}:cap-${data.cap}`;
    const policy=canonical({coordinate:{...data.policy,nodeAnchors:Object.fromEntries(Object.entries(data.policy.nodeAnchors??{}).map(([id,keys])=>[id,[...new Set(keys)].sort()]))},solverRevision:"m2-c02-runtime-7c8ec53",normal:normalRunPolicy,activeIds:[...data.activeIds].sort(),boundaryIds:[...data.boundaryIds].sort()});
    const common={sourceId:data.policy.sourceId,seed:data.policy.seed,policy};
    this.scopes={initial:{...common,workingSet:content(data.initial)},full:{...common,workingSet:content(data.full)}};
  }
  load():{state:CacheState;added:boolean;snapshot:LayoutSnapshot}{
    const fallback=(state:CacheState)=>({state,added:false,snapshot:structuredClone(this.data.baseline)});
    let text:string|null;
    try{this.counters.reads++;text=this.storage().getItem(this.key);}catch{return fallback("unavailable");}
    if(text===null)return fallback("empty");
    try{
      if(text.length>1_000_000)throw Error("cache size");
      const envelope=Envelope.parse(JSON.parse(text)),kind=envelope.added?"full":"initial";
      if(canonical(envelope.scope)!==canonical(this.scopes[kind]))throw Error("cache identity");
      // Only now is the locally generated source/policy attested.
      validateCurrentSnapshot(this.data[kind],envelope.snapshot);
      return {state:"restored",added:envelope.added,snapshot:structuredClone(envelope.snapshot)};
    }catch{return fallback("invalid");}
  }
  save(snapshot:LayoutSnapshot,added:boolean):CacheState {
    try{
      const kind=added?"full":"initial";
      validateCurrentSnapshot(this.data[kind],snapshot);
      const text=JSON.stringify({format:1,added,scope:this.scopes[kind],snapshot:structuredClone(snapshot)});
      if(text.length>1_000_000)throw Error("cache size");
      this.counters.writes++;this.storage().setItem(this.key,text);
      return "saved";
    }catch{return "write-failed";}
  }
  clear():CacheState {
    try{this.counters.removes++;this.storage().removeItem(this.key);return "cleared";}catch{return "clear-failed";}
  }
}
