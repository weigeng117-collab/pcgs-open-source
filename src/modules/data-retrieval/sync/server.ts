import path from 'node:path';
import os from 'node:os';
import {z} from 'zod';
import {DeviceStore} from './server-store';
const RequestSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('pair'),code:z.string().regex(/^[a-f0-9]{24}$/),deviceId:z.string().uuid(),label:z.string().trim().min(1).max(80)}).strict(),
 z.object({action:z.literal('exchange'),cursor:z.number().int().nonnegative(),operations:z.array(z.unknown()).max(50)}).strict(),
 z.object({action:z.literal('status')}).strict(),
 z.object({action:z.literal('pairing')}).strict(),
 z.object({action:z.literal('devices')}).strict(),
 z.object({action:z.literal('revoke'),deviceId:z.string().uuid()}).strict(),
]);
let store:DeviceStore|undefined;const attempts:number[]=[];let active=0;
export function deviceStore(){if(!process.env.PCGS_DEVICE_ORIGIN)throw Error('Mac 同步服务尚未启用');const dir=process.env.PCGS_DEVICE_DATA_DIR??path.join(os.homedir(),'.local/share/pcgs/device-data');if(process.env.PCGS_SYNTHETIC!=='1'&&(/\/\.next(?:\/|$)|\/\.artifacts(?:\/|$)/.test(dir)||path.resolve(/* turbopackIgnore: true */ dir).startsWith(process.cwd()+path.sep)))throw Error('正式同步数据不能放在工程或临时目录');return store??=new DeviceStore(dir);}
export function authenticate(request:Request){const auth=request.headers.get('authorization');if(!auth?.startsWith('Bearer ')||auth.length>100)throw Error('设备未配对或已撤销');return deviceStore().authenticate(auth.slice(7));}
export function guardOrigin(request:Request){const allowed=process.env.PCGS_DEVICE_ORIGIN;if(!allowed)throw Error('Mac 同步服务尚未启用');const origin=new URL(allowed);if(request.headers.get('host')!==origin.host||request.headers.get('origin')!==origin.origin)throw Error('连接来源未获授权');}
export async function readLimitedJson(request:Request,max=2*1024*1024){if(!request.headers.get('content-type')?.startsWith('application/json'))throw Error('需要 JSON 请求');if(Number(request.headers.get('content-length')??0)>max)throw Error('请求过大');const reader=request.body?.getReader();if(!reader)throw Error('请求为空');const parts:Uint8Array[]=[];let size=0;try{for(;;){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>max){await reader.cancel();throw Error('请求过大');}parts.push(r.value);}}finally{reader.releaseLock();}return JSON.parse(Buffer.concat(parts).toString('utf8')) as unknown;}
export async function handleDevice(request:Request){const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};try{guardOrigin(request);if(active>=4)return Response.json({error:'同步服务繁忙，请稍后重试'},{status:429,headers});active++;try{const body=RequestSchema.parse(await readLimitedJson(request)),s=deviceStore();if(body.action==='pair'){const now=Date.now();while(attempts[0]&&attempts[0]<now-60000)attempts.shift();if(attempts.length>=8)return Response.json({error:'配对尝试过多，请一分钟后重试'},{status:429,headers});attempts.push(now);return Response.json(s.pair(body.code,body.deviceId,body.label),{headers});}let device;try{device=authenticate(request);}catch{return Response.json({error:'设备未配对或已撤销'},{status:401,headers});}
 if(body.action==='exchange')return Response.json(await s.exchange(body.operations,device.id,body.cursor),{headers});
 if(body.action==='status')return Response.json({deviceId:device.id,owner:device.owner,cursor:s.cursor(),records:Number((s.db.prepare('SELECT COUNT(*) AS n FROM entries').get() as {n:number}).n)},{headers});
 if(!device.owner)return Response.json({error:'此操作需要 Mac 管理设备'},{status:403,headers});
 if(body.action==='pairing')return Response.json(s.createPairing(),{headers});if(body.action==='devices')return Response.json({devices:s.listDevices()},{headers});s.revoke(body.deviceId);return Response.json({revoked:body.deviceId},{headers});
 }finally{active--;}}catch(e){const message=e instanceof z.ZodError?'请求格式无效':e instanceof Error?e.message:'操作失败';return Response.json({error:message},{status:message.includes('尚未启用')?503:message.includes('来源')?403:400,headers});}}
