import {handleDevice} from '@/modules/data-retrieval/sync/server';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function POST(request:Request){return handleDevice(request);}
