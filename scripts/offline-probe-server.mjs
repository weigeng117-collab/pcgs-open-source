/** Public synthetic probe shell only. No journal, credentials, pairing or sync endpoint. */
import http from 'node:http';
import https from 'node:https';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const folder = new URL('../public/offline-check/', import.meta.url);
const types = {'index.html':'text/html; charset=utf-8','style.css':'text/css','app.mjs':'text/javascript','store.mjs':'text/javascript','sw.js':'text/javascript','manifest.webmanifest':'application/manifest+json'};
export function handler(origin) {
  const authority = new URL(origin).host;
  // Load only explicit public assets; request paths are never used as filesystem paths.
  const assets = new Map(Object.entries(types).map(([file,type]) => [`/offline-check/${file}`, {type, bytes:readFileSync(new URL(file, folder))}]));
  return (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    if (req.headers.host !== authority || (req.headers.origin && req.headers.origin !== origin)) {res.writeHead(403); res.end('Forbidden'); return;}
    if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405, {Allow:'GET, HEAD'}); res.end(); return;}
    if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0) !== 0) {res.writeHead(413); res.end(); return;}
    const asset = assets.get(req.url?.split('?')[0]);
    if (!asset) {res.writeHead(404); res.end(); return;}
    res.writeHead(200, {'Content-Type':asset.type});
    res.end(req.method === 'HEAD' ? undefined : asset.bytes);
  };
}
export function configuration(values) {
  const host = values.host || '127.0.0.1', port = Number(values.port || 3113);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid port');
  const lan = host !== '127.0.0.1';
  const octets = host.split('.').map(Number);
  const privateAddress = octets.length === 4 && octets.join('.') === host && octets.every(n => Number.isInteger(n) && n >= 0 && n <= 255) &&
    (octets[0] === 10 || (octets[0] === 192 && octets[1] === 168) || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31));
  if (lan && (!values.lan || !privateAddress || !values.cert || !values.key)) throw Error('LAN requires explicit --lan, a specific private interface and TLS; obtain user approval before running.');
  if (Boolean(values.cert) !== Boolean(values.key)) throw Error('Both certificate and key paths are required');
  const name = values.name || '127.0.0.1';
  if (lan ? !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.local$/i.test(name) : !['127.0.0.1','localhost'].includes(name)) throw Error('LAN requires a fixed .local name; loopback requires localhost or 127.0.0.1');
  return {host, port, origin:`${values.cert ? 'https' : 'http'}://${name}:${port}`};
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const {values} = parseArgs({options:{host:{type:'string'},port:{type:'string'},name:{type:'string'},cert:{type:'string'},key:{type:'string'},lan:{type:'boolean'}}});
  const config = configuration(values);
  const options = {maxHeaderSize:8192, requestTimeout:5000, headersTimeout:5000, keepAliveTimeout:1000};
  const tls = values.cert ? {cert:readFileSync(values.cert),key:readFileSync(values.key)} : null;
  // macOS may resolve its own .local name to 127.0.0.1; keep one HTTPS origin on both interfaces.
  const addresses = config.host === '127.0.0.1' ? [config.host] : [config.host,'127.0.0.1'];
  const servers = addresses.map(() => {
    const server = tls ? https.createServer({...options,...tls},handler(config.origin)) : http.createServer(options,handler(config.origin));
    server.maxConnections = 16;
    server.on('error', error => {console.error(`Probe listener failed: ${error.message}`);for(const item of servers)if(item.listening)item.close();process.exitCode=1;});
    return server;
  });
  let listening = 0;
  servers.forEach((server,index) => server.listen(config.port,addresses[index],() => {
    if (++listening === servers.length) process.stdout.write(`Synthetic probe: ${config.origin}/offline-check/index.html\n`);
  }));
}
