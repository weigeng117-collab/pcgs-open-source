// Private value copying/fingerprinting, not a replacement for 02/01 identity validators.
export function stable(value:unknown):string{
  const ancestors=new Set<object>();
  const visit=(v:unknown):string=>{
    if(v===null||typeof v==="boolean"||typeof v==="string"||typeof v==="number"&&Number.isFinite(v))return JSON.stringify(v);
    if(typeof v!=="object"||v===null||ancestors.has(v))throw Error("上下文只接受明确JSON");
    const array=Array.isArray(v),proto=Object.getPrototypeOf(v);
    if(array?proto!==Array.prototype:proto!==null&&proto!==Object.prototype)throw Error("非plain上下文");
    const keys=Reflect.ownKeys(v);if(keys.some(k=>typeof k!=="string"))throw Error("不接受symbol");
    const field=(k:string)=>{const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!d.enumerable||!("value" in d))throw Error("不接受getter/隐藏字段/空洞");return visit(d.value);};
    ancestors.add(v);let result:string;
    if(array){if(keys.length!==v.length+1)throw Error("数组字段不明确");result=`[${Array.from({length:v.length},(_,i)=>field(String(i))).join(",")}]`;}
    else result=`{${(keys as string[]).sort().map(k=>`${JSON.stringify(k)}:${field(k)}`).join(",")}}`;
    ancestors.delete(v);return result;
  };return visit(value);
}
export const copy=<T>(v:T):T=>JSON.parse(stable(v)) as T;
export const equal=(a:unknown,b:unknown)=>stable(a)===stable(b);
export async function fingerprint(v:unknown):Promise<string>{const result=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(stable(v)));return Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,"0")).join("");}
