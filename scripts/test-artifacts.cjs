/* eslint-disable @typescript-eslint/no-require-imports -- Shared Node CLI used by Playwright's CommonJS config loader. */
const {existsSync,lstatSync,readdirSync,readFileSync,rmSync,statSync}=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const repo=path.resolve(__dirname,'..');
const root=path.join(repo,'.artifacts');
const budget=2*1024**3;
const legacy=['test-results','playwright-report','output/batch1-before','output/batch1-exp1','output/batch1','output/construction','output/construction-endurance','output/construction-walkthrough','output/endurance','output/free-flight','output/interaction-art','output/living-cosmos','output/local-scale','output/navigation-profile','output/nebula','output/performance','output/refinement-memory','output/refinement','output/v2','output/closed-loop','output/playwright/atlas'];
function bytes(dir){
 let s;try{s=lstatSync(dir);}catch(error){if(error.code==='ENOENT')return 0;throw error;}
 if(s.isSymbolicLink())return 0;
 if(!s.isDirectory())return s.size;
 let children;try{children=readdirSync(dir);}catch(error){if(error.code==='ENOENT')return 0;throw error;}
 // Playwright moves trace resources while packaging them. A vanished entry is
 // no longer disk usage; permission and other filesystem errors still surface.
 return children.reduce((n,f)=>n+bytes(path.join(dir,f)),0);
}
function checked(relative){
 if(typeof relative!=='string'||relative.split(/[\\/]/).some(segment=>segment==='..'))throw Error('Refusing directory traversal');
 const target=path.resolve(repo,relative);
 if(!relative||(!relative.startsWith('.artifacts/')&&relative!=='.artifacts'&&!legacy.includes(relative)))throw Error('Not an allowlisted test directory');
 if(!target.startsWith(repo+path.sep))throw Error('Outside repository');
 let p=repo;for(const segment of path.relative(repo,target).split(path.sep)){p=path.join(p,segment);if(existsSync(p)&&lstatSync(p).isSymbolicLink())throw Error('Refusing symlink: '+p);}
 const tracked=execFileSync('git',['ls-files','--',path.relative(repo,target)],{cwd:repo,encoding:'utf8'}).trim();
 if(tracked)throw Error('Refusing tracked assets: '+relative);
 return target;
}
function removeTemporary(relative){const target=checked(relative);if(existsSync(target))rmSync(target,{recursive:true,force:true});}
function enforceBudget(active){
 checked('.artifacts');if(!existsSync(root))return {bytes:0,removed:[]};
 const directories=readdirSync(root).filter(n=>!n.startsWith('.')&&n!==active).map(n=>({name:n,path:path.join(root,n)})).filter(x=>lstatSync(x.path).isDirectory()&&!lstatSync(x.path).isSymbolicLink()).sort((a,b)=>statSync(a.path).mtimeMs-statSync(b.path).mtimeMs);
 const removed=[];
 for(const d of directories){const summary=path.join(d.path,'summary.json');let passed=false;try{passed=JSON.parse(readFileSync(summary,'utf8')).status==='passed';}catch{}
  if((passed&&Date.now()-statSync(d.path).mtimeMs>3*86400000)||bytes(root)>budget){removeTemporary('.artifacts/'+d.name);removed.push(d.name);}
 }
 const size=bytes(root);if(size>budget)throw Error('Test artifacts exceed 2 GiB. Stop recording and run artifacts:clean.');return {bytes:size,removed};
}
if(require.main===module){
 if(existsSync(path.join(root,'.active')))throw Error('An artifact-managed test run is active; cleanup refused.');
 const apply=process.argv.includes('--apply');const targets=process.argv.includes('--legacy')?legacy:['.artifacts'];
 for(const relative of targets){const target=checked(relative);if(existsSync(target)){console.log(JSON.stringify({directory:relative,bytes:bytes(target),action:apply?'remove':'dry-run'}));if(apply)removeTemporary(relative);}}
}

module.exports={repo,root,budget,bytes,removeTemporary,enforceBudget};
