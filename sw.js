// Only the standalone draft editor belongs in Cache Storage. Never cache
// authenticated pages, login redirects, attachments, or the database.
const CACHE = 'ultranote-lite-drafts-3';
const files = ['/offline.html', '/offline.js', '/theme-cache.js', '/dialogs.js'];
self.addEventListener('install', event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    for (const path of files) {
      const response=await fetch(path,{redirect:'error'});
      if(!response.ok) throw Error('Draft editor unavailable');
      await cache.put(path,response);
    }
    await self.skipWaiting();
  })());
});
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for (const key of await caches.keys()) {
      if(key.startsWith('ultranote-lite-') && key!==CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  const url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==self.location.origin) return;
  const target=files.includes(url.pathname)?url.pathname:
    req.mode==='navigate' && ['/','/index.html'].includes(url.pathname)?files[0]:null;
  if(target) event.respondWith(fetch(req).catch(async()=>{
    const cache=await caches.open(CACHE);
    return await cache.match(target) || Response.error();
  }));
});
