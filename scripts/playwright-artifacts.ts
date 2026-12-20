import type {PlaywrightTestConfig} from '@playwright/test';
import path from 'node:path';
// @ts-expect-error Runtime-only Node helper.
import {root,repo} from './test-artifacts.cjs';
/** All configurations use the same bounded evidence policy, including project overrides. */
export function artifactConfig(name:string,config:PlaywrightTestConfig):PlaywrightTestConfig{
 if(!/^[a-z0-9-]+$/.test(name))throw Error('Invalid artifact namespace');
 const output=path.join(root,name);
 const media={video:'off' as const,screenshot:'only-on-failure' as const,trace:process.env.PCGS_PROFILE==='1'?'off' as const:'retain-on-failure' as const};
 return {...config,preserveOutput:'failures-only',outputDir:path.join(output,'run'),reporter:[['list'],[path.join(repo,'scripts/artifact-reporter.ts'),{name}]],use:{...config.use,...media},projects:config.projects?.map(p=>({...p,use:{...p.use,...media}}))};
}
