import {z} from "zod";
import {copy,digest,freeze,json} from "./json";
const id=z.string().min(1);
const Config=z.object({
  coordinate:z.object({sourceId:id,seed:id,context:id,spawnRadius:z.number().positive().max(1e6),anchorRadius:z.number().positive().max(1e6),placement:z.literal("global-anchor-v1").optional(),nodeAnchors:z.record(id,z.array(id)).default({})}).strict(),
  local:z.object({backendRevision:z.literal("m2-c02-7c8ec53"),maxTicks:z.number().int().min(1).max(10000),maxMs:z.number().min(1).max(60000),sliceMs:z.number().int().min(1).max(32),alphaDecay:z.number().min(.001).max(.2)}).strict(),
  anchorRevision:z.literal("membership-v1"),
}).strict();
export type PolicyConfig=z.input<typeof Config>;
export type PolicyRegistration={key:string;layoutVersion:number;config:PolicyConfig};
type Entry={key:string;layoutVersion:number;digest:string;config:z.output<typeof Config>};
export interface PolicyRegistry { resolve(key:string):Readonly<Entry>;release(candidate:unknown):Promise<void>;dispose():void;stats():{receipts:number;limit:number;disposed:boolean} }
type State={entries:Map<string,Entry>;issued:Set<string>;limit:number;disposed:boolean;stops:Set<()=>void>};
const states=new WeakMap<PolicyRegistry,State>();
export function registryState(registry:PolicyRegistry):State {const s=states.get(registry);if(!s||s.disposed)throw Error("未知策略注册表或会话已销毁");return s;}
/** Bootstrap-only registration, never populated from projection/history declarations. */
export async function createPolicyRegistry(raw:readonly PolicyRegistration[],options:{receiptLimit?:number}={}):Promise<PolicyRegistry>{
  const limit=options.receiptLimit??256;if(!Number.isInteger(limit)||limit<1||limit>1024)throw Error("凭据上限必须为1–1024");
  const input=copy(raw),entries=new Map<string,Entry>();
  for(const item of input){
    if(!id.safeParse(item.key).success||!Number.isInteger(item.layoutVersion)||item.layoutVersion<0||entries.has(item.key))throw Error("策略key重复或版本不合法");
    const config=Config.parse(item.config);
    // Only the documented missing nodeAnchors default may change parsed content.
    // Check before sorting/digest/registration: record parsing may erase own keys.
    const expected=copy(item.config);
    if(!Object.hasOwn(expected.coordinate,"nodeAnchors"))expected.coordinate.nodeAnchors={};
    if(json(config)!==json(expected))throw Error("布局策略解析丢失或改变显式配置，拒绝登记");
    for(const keys of Object.values(config.coordinate.nodeAnchors)){if(new Set(keys).size!==keys.length)throw Error("anchor集合重复");keys.sort();}
    entries.set(item.key,freeze({key:item.key,layoutVersion:item.layoutVersion,digest:await digest(config),config}));
  }
  const state:State={entries,issued:new Set(),limit,disposed:false,stops:new Set()};
  const registry=Object.freeze({
    resolve(key:string){const e=entries.get(key);if(state.disposed||!e)throw Error("未注册布局策略或会话已销毁");return e;},
    async release(candidate:unknown){const key=await digest(copy(candidate));state.issued.delete(key);},
    dispose(){if(state.disposed)return;state.disposed=true;for(const stop of state.stops)stop();state.stops.clear();state.issued.clear();},
    stats(){return {receipts:state.issued.size,limit:state.limit,disposed:state.disposed};},
  });
  states.set(registry,state);return registry;
}
