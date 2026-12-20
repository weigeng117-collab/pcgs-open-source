// Fixed-origin TLS proxy. No public listener, no request/body logging, no TLS bypass.
import https from 'node:https';
import http from 'node:http';
import {readFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const args=process.argv.slice(2),value=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback;
const port=Number(value('--port','3113')),upstream=Number(value('--upstream','3124')),name=value('--name','gengdemacbook-air.local'),host=value('--host','127.0.0.1'),lan=args.includes('--lan');
if(!Number.isInteger(port)||port<1024||port>65535||!Number.isInteger(upstream)||upstream<1024||upstream>65535||!name.endsWith('.local')||!/^[a-z0-9.-]+$/.test(name))throw Error('Invalid local server options');
if(host!=='127.0.0.1'){const addresses=Object.values(os.networkInterfaces()).flat().filter(a=>a&&!a.internal&&a.family==='IPv4').map(a=>a.address);if(!lan||!addresses.includes(host)||!(/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)))throw Error('Only an explicitly selected private address is allowed');}
const tlsDir=path.join(os.homedir(),'.local/share/pcgs-offline-probe/tls'),cert=readFileSync(value('--cert',path.join(tlsDir,'server.pem'))),key=readFileSync(value('--key',path.join(tlsDir,'server-key.pem'))),authority=`${name}:${port}`;
const servers=[];
const handler=(request,response)=>{
 if(request.headers.host!==authority){response.writeHead(421);response.end('Unrecognized application host');return;}
 let url;try{if(!request.url?.startsWith('/')||request.url.startsWith('//'))throw Error();url=new URL(request.url,`https://${authority}`);}catch{response.writeHead(400);response.end();return;}
 const allowed=url.pathname==='/journal'||url.pathname==='/atlas'||url.pathname==='/journal-sw.js'||url.pathname==='/journal-manifest.webmanifest'||url.pathname==='/journal-icon.svg'||url.pathname==='/icon.svg'||url.pathname.startsWith('/_next/static/')||url.pathname.startsWith('/offline-check/')||['/api/device','/api/extraction','/api/graph-sync'].includes(url.pathname);
 if(url.pathname==='/'){response.writeHead(302,{Location:'/journal'});response.end();return;}
 if(!allowed){response.writeHead(404);response.end();return;}
 const headers={...request.headers,host:authority,'x-forwarded-proto':'https','x-forwarded-host':authority};delete headers['x-forwarded-for'];
 const downstream=http.request({hostname:'127.0.0.1',port:upstream,method:request.method,path:request.url,headers},incoming=>{response.writeHead(incoming.statusCode??502,{...incoming.headers,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',...(url.pathname==='/journal-sw.js'?{'Cache-Control':'no-store','Service-Worker-Allowed':'/journal'}:{}),...(url.pathname.startsWith('/api/')?{'Cache-Control':'no-store'}:{})});incoming.pipe(response);});
 downstream.on('error',()=>{if(!response.headersSent)response.writeHead(503,{'Content-Type':'text/plain; charset=utf-8'});response.end('Mac 应用服务尚未就绪，请保持 Mac 开机后重试。');});request.on('aborted',()=>downstream.destroy());request.pipe(downstream);
};
for(const address of host==='127.0.0.1'?[host]:['127.0.0.1',host]){const server=https.createServer({cert,key,minVersion:'TLSv1.2'},handler);server.requestTimeout=90000;server.headersTimeout=15000;server.maxConnections=16;server.listen(port,address,()=>process.stdout.write(`PCGS https://${authority}/journal ready on ${address}; paired requests only.\n`));servers.push(server);}
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{for(const s of servers)s.close();});
