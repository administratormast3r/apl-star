self.addEventListener('push', (event) => {
  const scopeUrl = (self.registration && self.registration.scope) || self.location.origin + '/';
  const defaultIcon = new URL('pwa-192x192.png', scopeUrl).href;
  const defaultOpenUrl = new URL('./', scopeUrl).href;

  let payload = {
    title: 'STAR - Notifikasi Kehadiran',
    body: 'Ada pembaruan status kehadiran ananda.',
    tag: `star-${Date.now()}`,
    url: defaultOpenUrl,
    tab: 'notifikasi',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = { ...payload, ...parsed };
      }
    } catch {
      const txt = event.data.text();
      if (txt) payload.body = txt;
    }
  }

  const resolvedUrl = payload.url && payload.url !== '/'
    ? new URL(payload.url, scopeUrl).href
    : defaultOpenUrl;

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: defaultIcon,
      badge: defaultIcon,
      tag: payload.tag,
      renotify: true,
      vibrate: [200, 100, 200],
      data: {
        url: resolvedUrl,
        tab: payload.tab || 'notifikasi',
      },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const scopeUrl = (self.registration && self.registration.scope) || self.location.origin + '/';
  const data = event.notification.data || {};
  const targetTab = data.tab || 'notifikasi';
  const targetUrl = data.url ? new URL(data.url, scopeUrl).href : new URL('./', scopeUrl).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({ type: 'STAR_OPEN_TAB', tab: targetTab });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
