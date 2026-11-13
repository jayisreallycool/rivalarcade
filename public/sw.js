/* RivalArcade service worker: push notifications + an offline screen.
   The only requests it handles are page loads (navigations) on this site, outside /__/ (Firebase
   sign-in) and /api/: they always go to the network first, and only if the network fails is the
   offline screen shown. Nothing is cached except that one page, so the app is never served stale. */
const OFFLINE = '/offline.html';
const CACHE = 'ra-offline-v1';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add(new Request(OFFLINE, { cache: 'reload' }))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ra-offline-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.mode !== 'navigate' || req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/__/') || url.pathname.startsWith('/api/')) return;
  event.respondWith(fetch(req).catch(() => caches.match(OFFLINE).then((r) => r || Response.error())));
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'RivalArcade', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'RivalArcade';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      // The app is open and in front: it shows its own in-app notification instead.
      const visible = wins.some((w) => w.visibilityState === 'visible' && w.focused);
      wins.forEach((w) => w.postMessage({ type: 'ra-push', payload: data }));
      if (visible) return;
      return self.registration.showNotification(title, {
        body: data.body || '',
        tag: data.tag || undefined,
        renotify: !!data.tag,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        data: { url: data.url || '/' },
      });
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  // Only ever open pages on this site, whatever the payload says.
  let url = new URL('/', self.location.origin).href;
  try {
    const u = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin);
    if (u.origin === self.location.origin) url = u.href;
  } catch {
    /* keep the home page */
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (win) {
        win.postMessage({ type: 'ra-open', url });
        return win.focus();
      }
      return self.clients.openWindow(url);
    }),
  );
});
