// Offline shell: the app opens with no signal and shows the last schedule it saved.
// The schedule feed itself (Google) is never cached here; the app keeps its own copy.
const V = 'crew-hub-202612120143';
const SHELL = ['./', 'index.html', 'app.js', 'fonts/archivo.woff2', 'manifest.webmanifest', 'icon-192.png', 'apple-touch-icon.png'];
// cache: 'reload' skips the browser's own 10-minute copy, so an update never stores the old app.js again.
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  // Opening the app: the newest page when the network answers quickly, otherwise the saved one after 2.5 seconds,
  // so weak job-site signal never leaves a blank screen. The download keeps going and is saved for next time.
  if (req.mode === 'navigate') {
    const net = fetch(req).then(r => { if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(V).then(c => c.put('index.html', copy))); } return r; });
    e.respondWith(caches.match('index.html').then(saved => {
      if (!saved) return net;
      const slow = new Promise(res => setTimeout(() => res(saved), 2500));
      return Promise.race([net.catch(() => saved), slow]);
    }));
    e.waitUntil(net.catch(() => {}));
    return;
  }
  // App settings (icons, shortcuts) always come fresh when online, so changes reach installs.
  if (url.pathname.endsWith('.webmanifest')) {
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(V).then(c => c.put(req, copy)); return r; }).catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }
  // The wide map (computers only) is kept after its first download.
  if (url.pathname.endsWith('topo-desk.svg')) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(r => { const copy = r.clone(); caches.open(V).then(c => c.put(req, copy)); return r; })));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req)));
});

// Sign-out reminder: around 5 PM the hub sends this to phones that turned it on, only while that person is still signed in.
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Don't forget to sign out", {
    body: d.body || 'You are still signed in. Tap to sign out.', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'signout', renotify: true, data: { url: './?go=clock' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) { c.postMessage({ go: 'clock' }); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
