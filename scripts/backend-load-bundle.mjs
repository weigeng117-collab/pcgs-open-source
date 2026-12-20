// Uses the existing Vitest/Vite toolchain; no new runtime dependency or output file.
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
export async function backendBundle() {
 const tooling=createRequire(createRequire(import.meta.url).resolve('vitest/package.json'));
 const {build}=await import(pathToFileURL(tooling.resolve('vite')).href);
 const result=await build({configFile:false,logLevel:'error',resolve:{alias:{'@':fileURLToPath(new URL('../src/',import.meta.url))}},build:{write:false,minify:false,lib:{entry:fileURLToPath(new URL('../e2e/backend-load.fixture.ts',import.meta.url)),formats:['iife'],name:'PCGSBackend'},rollupOptions:{output:{inlineDynamicImports:true}}}});
 const chunk=(Array.isArray(result)?result[0]:result).output.find(x=>x.type==='chunk');
 if(!chunk)throw Error('Backend test bundle missing');return chunk.code;
}
if(process.argv[1]===fileURLToPath(import.meta.url))process.stdout.write(await backendBundle());
