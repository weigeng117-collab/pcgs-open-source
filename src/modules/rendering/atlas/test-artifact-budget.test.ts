import {describe,it,expect} from 'vitest';
import * as fs from 'node:fs';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {dirname} from 'node:path';
import {runInNewContext} from 'node:vm';

const filename=fileURLToPath(new URL('../../../../scripts/test-artifacts.cjs',import.meta.url));
const source=fs.readFileSync(filename,'utf8'),requireNode=createRequire(import.meta.url);
const directory={isSymbolicLink:()=>false,isDirectory:()=>true,size:0};
const missing=()=>{throw Object.assign(new Error('entry moved'),{code:'ENOENT'});};
function counter(overrides:Record<string,unknown>){
 const loadedModule={exports:{}};
 runInNewContext(source,{module:loadedModule,exports:loadedModule.exports,__dirname:dirname(filename),require:(id:string)=>id==='node:fs'?{...fs,...overrides}:requireNode(id)});
 return (loadedModule.exports as {bytes:(path:string)=>number}).bytes;
}
describe('test evidence budget survives trace packaging',()=>{
 it('counts surviving files when an enumerated trace resource disappears',()=>{
  const bytes=counter({lstatSync:(p:string)=>p.endsWith('moved')?missing():p.endsWith('kept')?{...directory,isDirectory:()=>false,size:128}:directory,readdirSync:()=>['moved','kept']});
  expect(bytes('/virtual/run')).toBe(128);
 });
 it('allows a directory removed before stat or enumeration without following links',()=>{
  expect(counter({lstatSync:missing})('/virtual/run')).toBe(0);
  expect(counter({lstatSync:()=>directory,readdirSync:missing})('/virtual/run')).toBe(0);
  expect(counter({lstatSync:()=>({...directory,isSymbolicLink:()=>true}),readdirSync:()=>{throw Error('must not follow symlinks');}})('/virtual/link')).toBe(0);
 });
 it('does not hide permission failures from the budget monitor',()=>{
  expect(()=>counter({lstatSync:()=>{throw Object.assign(new Error('permission denied'),{code:'EACCES'});}})('/virtual/run')).toThrow('permission denied');
 });
});
