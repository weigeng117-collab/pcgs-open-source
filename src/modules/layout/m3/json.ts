/** Private policy/argument JSON boundary; R1-R4 still belong to the public 02 API. */
export function json(value: unknown): string {
  const stack = new Set<object>();
  function visit(v: unknown): string {
    if (v === null || typeof v === "string" || typeof v === "boolean" || typeof v === "number" && Number.isFinite(v)) return JSON.stringify(v);
    if (typeof v !== "object" || v === null || stack.has(v)) throw Error("布局输入必须为明确JSON");
    const array = Array.isArray(v), prototype = Object.getPrototypeOf(v);
    if (array ? prototype !== Array.prototype : prototype !== Object.prototype && prototype !== null) throw Error("布局输入不是plain JSON");
    const keys = Reflect.ownKeys(v);
    if (keys.some(k => typeof k !== "string")) throw Error("JSON不支持symbol");
    stack.add(v);
    const field = (k: string) => { const d = Object.getOwnPropertyDescriptor(v, k); if (!d || !("value" in d) || !d.enumerable) throw Error("JSON不支持getter/隐藏字段/空洞"); return visit(d.value); };
    let result: string;
    if (array) {
      if (keys.length !== v.length + 1) throw Error("JSON数组额外字段或空洞");
      result = `[${Array.from({length:v.length}, (_,i) => field(String(i))).join(",")}]`;
    } else result = `{${(keys as string[]).sort().map(k => `${JSON.stringify(k)}:${field(k)}`).join(",")}}`;
    stack.delete(v); return result;
  }
  return visit(value);
}
export const copy = <T>(v:T):T => JSON.parse(json(v)) as T;
export function freeze<T>(v:T):T { if (v !== null && typeof v === "object") { Object.values(v).forEach(freeze); Object.freeze(v); } return v; }
export async function digest(v:unknown):Promise<string> { const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(json(v))); return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join(""); }
