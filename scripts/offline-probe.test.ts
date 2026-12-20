import {describe,it,expect} from 'vitest';
// @ts-expect-error Browser-native module deliberately has no build step.
import {parseBackup,openStore} from '../public/offline-check/store.mjs';
// @ts-expect-error Native Node helper deliberately has no build step.
import {configuration,handler} from './offline-probe-server.mjs';
describe('isolated offline probe',()=>{
 it('validates bounded synthetic backup and strips unknown properties',()=>{
  expect(parseBackup(JSON.stringify({kind:'pcgs-synthetic-offline',schema:1,draft:'中文🌱',saved:'原文',token:'not imported'}))).toEqual({draft:'中文🌱',saved:'原文'});
  for(const value of ['null','{}',JSON.stringify({kind:'pcgs-synthetic-offline',schema:1,draft:'x'.repeat(65537),saved:''}),'x'.repeat(300001)])expect(()=>parseBackup(value)).toThrow();
 });
 it('cannot open the real library',async()=>{await expect(openStore('pcgs-local-library')).rejects.toThrow();});
 it('defaults to loopback and refuses expanded listening or half TLS',()=>{
  expect(configuration({}).origin).toBe('http://127.0.0.1:3113');
  for(const config of [{host:'0.0.0.0'},{host:'192.168.1.2'},{cert:'x'},{name:'evil.test'},{port:'NaN'}])expect(()=>configuration(config)).toThrow();
  const lan={lan:true,host:'192.168.1.2',name:'pcgs-test.local',cert:'provided-cert',key:'provided-key'};
  expect(configuration(lan).origin).toBe('https://pcgs-test.local:3113');
  for(const config of [{...lan,host:'0.0.0.0'},{...lan,host:'8.8.8.8'},{...lan,host:'192.168.300.1'},{...lan,name:'example.com'},{...lan,cert:undefined}])expect(()=>configuration(config)).toThrow();
 });
 it('rejects Host, Origin, writes, bodies and non-whitelisted paths',()=>{
  const serve=handler('http://127.0.0.1:3113');
  function request(url:string,method='GET',headers:Record<string,string>={}){
   let status=0,body:unknown;const response={setHeader(){},writeHead(value:number){status=value;},end(value:unknown){body=value;}};
   serve({url,method,headers:{host:'127.0.0.1:3113',...headers}},response);return {status,body};
  }
  expect(request('/offline-check/index.html').status).toBe(200);
  expect(request('/offline-check/index.html','HEAD').body).toBeUndefined();
  expect(request('/offline-check/index.html','GET',{host:'evil.test'}).status).toBe(403);
  expect(request('/offline-check/index.html','GET',{origin:'https://evil.test'}).status).toBe(403);
  expect(request('/offline-check/index.html','POST').status).toBe(405);
  expect(request('/offline-check/index.html','GET',{'content-length':'5'}).status).toBe(413);
  for(const path of ['/atlas','/api/sync','/offline-check/../store.mjs','/.env'])expect(request(path).status).toBe(404);
 });
});
