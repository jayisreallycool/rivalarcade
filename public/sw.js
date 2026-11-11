/* RivalArcade service worker: push notifications only. It has no fetch handler, so it never
   touches page loads, the API or Firebase sign-in. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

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
  const url = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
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
