// Production-only offline shell derived from the actual Next build. No new dependency.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const html=await readFile(new URL('../.next/server/app/journal.html',import.meta.url),'utf8');
const manifest=await readFile(new URL('../.next/server/app/journal/page_client-reference-manifest.js',import.meta.url),'utf8');
const assets=[...new Set(['/journal','/journal-manifest.webmanifest','/journal-icon.svg',...Array.from((html+manifest).matchAll(/\/_next\/static\/[^\s"'<>\\]+\.(?:js|css|woff2)/g),m=>m[0])])].sort();
const version=createHash('sha256').update(html+manifest).digest('hex').slice(0,16);
const worker=`const ASSETS=${JSON.stringify(assets)},CACHE='pcgs-journal-${version}';
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(ASSETS))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{const old=(await caches.keys()).filter(k=>k.startsWith('pcgs-journal-')&&k!==CACHE);await Promise.all(old.slice(0,-1).map(k=>caches.delete(k)));await self.clients.claim();})()));
self.addEventListener('message',event=>{if(event.data?.type==='status')event.waitUntil((async()=>{const cache=await caches.open(CACHE),ready=(await Promise.all(ASSETS.map(a=>cache.match(a)))).every(Boolean);event.ports[0]?.postMessage({ready,version:'${version}'});})());});
self.addEventListener('fetch',event=>{const u=new URL(event.request.url);if(event.request.method!=='GET'||u.origin!==self.location.origin)return;
 if(event.request.mode==='navigate'&&u.pathname==='/journal'){event.respondWith(caches.open(CACHE).then(c=>c.match('/journal')).then(r=>r||fetch(event.request)));return;}
 if(ASSETS.includes(u.pathname)&&u.pathname!=='/journal')event.respondWith(caches.open(CACHE).then(c=>c.match(u.pathname)).then(r=>r||fetch(event.request)));
});\n`;
await writeFile(new URL('../public/journal-sw.js',import.meta.url),worker);
process.stdout.write(`Offline journal: ${assets.length} bounded assets, build ${version}\n`);
