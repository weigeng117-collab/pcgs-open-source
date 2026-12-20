import {z} from 'zod';
import {SYSTEM_PROMPT,alignCandidates,type SourceWindow} from './extraction';
export const ProviderSettingsSchema=z.object({model:z.string().min(1).max(100),monthlyBudgetRmb:z.number().positive().max(1000),perRequestBudgetRmb:z.number().positive().max(20),inputRmbPerMillion:z.number().positive(),outputRmbPerMillion:z.number().positive(),maxOutputTokens:z.number().int().min(256).max(6000),priceCheckedAt:z.string(),enabled:z.boolean()}).strict();
export type ProviderSettings=z.infer<typeof ProviderSettingsSchema>;
export function messages(sources:SourceWindow[]){return [{role:'system',content:SYSTEM_PROMPT},{role:'user',content:JSON.stringify({sources:sources.map(s=>({sourceId:s.sourceId,dateKey:s.dateKey,text:s.rawContent.slice(s.start,s.end)}))})}];}
export function reserveCost(sources:SourceWindow[],settings:ProviderSettings){const maxInputTokens=new TextEncoder().encode(JSON.stringify(messages(sources))).length;return (maxInputTokens*settings.inputRmbPerMillion+settings.maxOutputTokens*settings.outputRmbPerMillion)/1e6;}
export async function extractDeepSeek(sources:SourceWindow[],settings:ProviderSettings,key:string,signal?:AbortSignal,fetcher:typeof fetch=fetch){if(!settings.enabled||!key)throw Error('DeepSeek 尚未在 Mac 配置启用');
 const response=await fetcher('https://api.deepseek.com/chat/completions',{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({model:settings.model,messages:messages(sources),response_format:{type:'json_object'},thinking:{type:'disabled'},max_tokens:settings.maxOutputTokens,stream:false}),signal:AbortSignal.any([AbortSignal.timeout(45000),...(signal?[signal]:[])])});
 if(!response.ok)throw Error(`DeepSeek 请求失败（HTTP ${response.status}）；不自动重试`);
 const responseSchema=z.object({model:z.string().optional(),choices:z.array(z.object({finish_reason:z.string(),message:z.object({content:z.string().nullable()})})).min(1),usage:z.object({prompt_tokens:z.number().int().nonnegative(),completion_tokens:z.number().int().nonnegative(),total_tokens:z.number().int().nonnegative()})});
 const data=responseSchema.parse(await response.json()),choice=data.choices[0]!;if(choice.finish_reason!=='stop'||!choice.message.content?.trim())throw Error('模型输出为空、截断或未完成，未接纳候选');
 if(choice.message.content.length>200000||data.usage.completion_tokens>settings.maxOutputTokens)throw Error('模型响应超过本批上限');
 const candidates=await alignCandidates(JSON.parse(choice.message.content),sources,data.model??settings.model);
 const estimatedCostRmb=(data.usage.prompt_tokens*settings.inputRmbPerMillion+data.usage.completion_tokens*settings.outputRmbPerMillion)/1e6;
 return {candidates,usage:data.usage,estimatedCostRmb,model:data.model??settings.model};
}
