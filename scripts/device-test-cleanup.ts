import {rmSync} from 'node:fs';
import path from 'node:path';
export default function cleanup(){const target=path.resolve('.artifacts/device-sync/server-data');if(!target.startsWith(path.resolve('.artifacts')+path.sep))throw Error('Unsafe test cleanup');rmSync(target,{recursive:true,force:true});}
