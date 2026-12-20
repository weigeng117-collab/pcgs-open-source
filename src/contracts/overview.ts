import {z} from 'zod';
import {LayoutPointSchema} from './layout';
export const OverviewSchema=z.object({
 format:z.literal('overview-v1'),mode:z.enum(['demo','benchmark','user']),
 source:z.object({sourceId:z.string().min(1),contentDigest:z.string().regex(/^[a-f0-9]{64}$/)}).strict(),
 versions:z.object({graph:z.number().int().nonnegative(),community:z.number().int().nonnegative(),layout:z.literal(1),projection:z.literal(1)}).strict(),
 requestId:z.string().min(1),revision:z.number().int().nonnegative(),detailLevel:z.number().int().min(0).max(3),
 filter:z.object({communityId:z.string().nullable()}).strict(),
 budget:z.number().int().min(1).max(10000),total:z.number().int().nonnegative(),matched:z.number().int().nonnegative(),omitted:z.number().int().nonnegative(),
 protectedIds:z.array(z.string()),
 nodes:z.array(z.object({id:z.string().min(1),renderIndex:z.number().int().nonnegative(),point:LayoutPointSchema,domain:z.string().nullable(),layer:z.enum(['overview','focus'])}).strict()),
}).strict().superRefine((v,ctx)=>{
 const ids=new Set(v.nodes.map(n=>n.id));
 if(new Set(v.protectedIds).size!==v.protectedIds.length||ids.size!==v.nodes.length||v.nodes.some((n,i)=>n.renderIndex!==i)||v.nodes.length>v.budget||v.matched>v.total||v.matched-v.nodes.length!==v.omitted||v.omitted<0||v.protectedIds.some(id=>!ids.has(id)))ctx.addIssue({code:'custom',message:'Overview identity/index/count/protection mismatch'});
});
export type Overview=z.infer<typeof OverviewSchema>;
