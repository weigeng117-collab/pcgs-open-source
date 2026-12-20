import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
const tooling=createRequire(createRequire(import.meta.url).resolve('vitest/package.json'));
const {build}=await import(pathToFileURL(tooling.resolve('vite')).href);
const result=await build({configFile:false,logLevel:'error',resolve:{alias:{'@':fileURLToPath(new URL('../src/',import.meta.url))}},build:{write:false,minify:false,lib:{entry:fileURLToPath(new URL('../e2e/device-sync.fixture.ts',import.meta.url)),formats:['iife'],name:'PCGSDeviceTest'},rollupOptions:{output:{inlineDynamicImports:true}}}});
const chunk=(Array.isArray(result)?result[0]:result).output.find(x=>x.type==='chunk');if(!chunk)throw Error('Test bundle missing');process.stdout.write(chunk.code);
