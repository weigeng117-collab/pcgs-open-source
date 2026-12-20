import {expect,it} from 'vitest';
import {artifactConfig} from './playwright-artifacts';
import {mkdirSync,writeFileSync,symlinkSync,existsSync,unlinkSync,rmSync} from 'node:fs';
import path from 'node:path';
// @ts-expect-error Node CLI helper has no app types.
import {root,removeTemporary} from './test-artifacts.cjs';
it('overrides inherited and per-project recording and confines outputs',()=>{
 const c=artifactConfig('probe',{outputDir:'/tmp/elsewhere',reporter:'html',use:{video:'on',trace:'on'},projects:[{name:'a',use:{video:{mode:'on',size:{width:100,height:100}}}}]});
 expect(c.outputDir).toBe(path.join(root,'probe/run'));expect(c.preserveOutput).toBe('failures-only');expect(c.use?.video).toBe('off');expect(c.use?.trace).toBe('retain-on-failure');expect(c.projects?.[0]?.use?.video).toBe('off');expect(()=>artifactConfig('../escape',{})).toThrow();
});
it('refuses paths outside whitelist, traversal, symlinks and tracked assets',()=>{
 mkdirSync(root,{recursive:true});const target=path.join(root,'safety-sentinel');writeFileSync(target,'keep');const link=path.join(root,'safety-link');symlinkSync(target,link);
 try{expect(()=>removeTemporary('../outside')).toThrow();expect(()=>removeTemporary('.artifacts/../src')).toThrow();expect(()=>removeTemporary('src')).toThrow();expect(()=>removeTemporary('.artifacts/safety-link')).toThrow();expect(existsSync(target)).toBe(true);
 const disposable=path.join(root,'safety-disposable');mkdirSync(disposable,{recursive:true});writeFileSync(path.join(disposable,'tmp.txt'),'discard');removeTemporary('.artifacts/safety-disposable');expect(existsSync(disposable)).toBe(false);
 }finally{unlinkSync(link);rmSync(target);}
});
