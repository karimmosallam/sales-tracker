// Service worker: caches the app shell for fast start and offline reading, and shows push notifications.
// Bump VERSION on every release so phones pick up the new files.

const VERSION = 'st-v0.2.17';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/styles.css',
  './js/app.js', './js/config.js', './js/store.js', './js/ui.js', './js/forms.js', './js/models.js',
  './js/lists.js', './js/dates.js', './js/money.js', './js/due.js', './js/router.js', './js/push.js',
  './js/lock.js', './js/theme.js', './js/excel.js', './js/xlsxmap.js',
  './js/screens/actions.js', './js/screens/home.js', './js/screens/search.js', './js/screens/projects.js',
  './js/screens/quotes.js', './js/screens/money.js', './js/screens/contacts.js', './js/screens/competitors.js',
  './js/screens/activities.js', './js/screens/review.js', './js/screens/settings.js', './js/screens/more.js',
  './import/columns.json', './icons/icon-192.png', './js/backup.js',
  './vendor/supabase-js-2.120.1.mjs',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' skips the browser's HTTP cache, so a new release never stores old files.
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// App files (supabase-js included, from vendor/): cache first, then network. Data (Supabase) and SheetJS: network only.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});

self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch { data = { title: 'Sales', body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(data.title || 'Sales', {
    body: data.body || '',
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    data: { url: data.url || './#/home' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL(e.notification.data?.url || './#/home', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
    for (const w of wins) { if ('focus' in w) { w.navigate(target); return w.focus(); } }
    return self.clients.openWindow(target);
  }));
});
