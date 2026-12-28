// Do not cache HTML containing QR links, authentication, attendance requests, or user data.
const CACHE='ican-material-v10-static';
const ASSETS=['./workspace.js','./workspace.css','./rescue.js','./school-logo.svg','./offline.html','./material.css','./icon-192.png','./icon-512.png','./manifest.webmanifest'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('ican-material-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const req=event.request,u=new URL(req.url);
 if(req.method!=='GET'||u.origin!==self.location.origin)return;
 if(req.mode==='navigate'){event.respondWith(fetch(req,{cache:'no-store'}).catch(()=>caches.match('./offline.html')));return;}
 const allowed=ASSETS.some(path=>new URL(path,self.registration.scope).href===u.href);
 if(allowed)event.respondWith(caches.match(req).then(cached=>cached||fetch(req)));
});
