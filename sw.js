importScripts('./assets/js/precache-manifest.js');

const CACHE_PREFIX = 'biologie-atlas-';
const SCOPE = self.registration.scope;
const STATE_CACHE = 'bb-offline-state:' + SCOPE;
const STATE_URL = SCOPE + '.offline-state';
const CACHE = self.BIO_PRECACHE.cacheName;
const ASSETS = self.BIO_PRECACHE.assets.map(path => new URL(path, SCOPE).href);
const HTML = new Set(ASSETS.filter(url => url.endsWith('.html')));
const integrity = self.BIO_PRECACHE.integrity;
const digests = new Map(ASSETS.map((url, i) => [url, integrity?.[i]]));
const publicPaths = new Set(ASSETS.map(url => new URL(url).pathname));
const handles = new Map();

function open(name) {
  if (!handles.has(name)) handles.set(name, caches.open(name));
  return handles.get(name);
}

// Keep only release names and anonymous browser client IDs. No visited URLs,
// search terms, session data or API responses are written to this cache.
let state;
async function readState() {
  const saved = await (await open(STATE_CACHE)).match(STATE_URL);
  return saved ? saved.json() : {active:null, pins:{}};
}

async function batches(items, operation) {
  for (let i = 0; i < items.length; i += 12) {
    await Promise.all(items.slice(i, i + 12).map(operation));
  }
}

// Reuse bytes only when the exact URL and its build-time digest match. A
// deployment changing while we download cannot silently mix two releases.
async function install() {
  const previous = await readState();
  const names = await caches.keys();
  const sourceName = previous.active || await legacyName(names);
  const source = sourceName && names.includes(sourceName) ? await open(sourceName) : null;
  if (!Array.isArray(integrity) || !ASSETS.length || integrity.length !== ASSETS.length ||
      integrity.some(hash => !/^sha256-[A-Za-z0-9+/]{43}=$/.test(hash))) {
    throw Error('Incomplete offline manifest');
  }
  const target = await open(CACHE);
  const missing = [];
  try {
    await batches(ASSETS, async url => {
      const expected = digests.get(url);
      if (source) {
        const response = await source.match(url, {ignoreVary:true});
        if (response?.ok) {
          const digest = await crypto.subtle.digest('SHA-256', await response.clone().arrayBuffer());
          if ('sha256-' + btoa(String.fromCharCode(...new Uint8Array(digest))) === expected) {
            if (sourceName !== CACHE) await target.put(url, response);
            return;
          }
        }
      }
      missing.push(new Request(url, {
        credentials:'omit', cache:'reload', redirect:'error', priority:'low', integrity:expected
      }));
    });
    if (missing.length) await target.addAll(missing);
  } catch (error) {
    if (!names.includes(CACHE)) await caches.delete(CACHE);
    throw error;
  }
  await self.skipWaiting();
}

self.addEventListener('install', event => event.waitUntil(install()));

// A legacy cache is eligible only in this edition and at this exact scope.
// Its contents still have to pass the same per-file integrity checks.
async function legacyName(names, cleanup = false) {
  for (const name of [...names].reverse()) {
    if (name === CACHE || !name.startsWith(CACHE_PREFIX) ||
        !/^(?:v[0-9]+|[0-9a-f]{12})$/.test(name.slice(CACHE_PREFIX.length))) continue;
    const cache = await open(name);
    if (await cache.match(SCOPE + 'index.html', {ignoreVary:true})) return name;
    if (cleanup && name === CACHE_PREFIX + 'v16' && !(await cache.keys()).length) await caches.delete(name);
  }
  return null;
}

// One-time transition from the network-first worker. Retire its mutable cache,
// retaining only public static files for documents already on screen.
async function migrateLegacy(windows) {
  const name = await legacyName(await caches.keys(), true);
  if (!name) return null;
  const cache = await open(name);
  const archive = STATE_CACHE + ':legacy';
  if (windows.length) {
    const target = await open(archive);
    const keys = (await cache.keys()).filter(request => {
      const url = new URL(request.url);
      return url.origin === self.location.origin && publicPaths.has(url.pathname) &&
        (!url.search || /^\?v=[\w.-]+$/.test(url.search));
    });
    try {
      await batches(keys, async key => {
        const response = await cache.match(key, {ignoreVary:true});
        if (response?.ok) await target.put(key.url, response);
      });
    } catch {
      // If a third copy won't fit, pin the legacy cache itself until the
      // previous documents close, without writing new entries into it.
      await caches.delete(archive);
      return name;
    }
  }
  await caches.delete(name);
  return windows.length ? archive : null;
}

async function activate() {
  const previous = await readState();
  const base = new URL(SCOPE).pathname;
  const windows = (await self.clients.matchAll({type:'window', includeUncontrolled:true}))
    .filter(client => client.url.startsWith(SCOPE) && !new URL(client.url).pathname.slice(base.length).includes('/'));
  const last = previous.active || await migrateLegacy(windows);
  const pins = {};
  if (last && await (await open(last)).match(SCOPE + 'index.html', {ignoreVary:true})) {
    for (const client of windows) {
      const name = previous.pins[client.id] || last;
      if (name !== CACHE) pins[client.id] = name;
    }
  }
  const next = {active:CACHE, pins};
  await (await open(STATE_CACHE)).put(STATE_URL, new Response(JSON.stringify(next)));
  state = Promise.resolve(next);
  await self.clients.claim();
  await retire([previous.active, ...Object.values(previous.pins)], new Set(Object.values(pins)));
}

async function retire(names, live) {
  for (const name of new Set(names)) {
    if (name && name !== CACHE && !live.has(name) &&
        (name.startsWith(CACHE_PREFIX) || name === STATE_CACHE + ':legacy')) {
      handles.delete(name);
      await caches.delete(name);
    }
  }
}

self.addEventListener('activate', event => event.waitUntil(activate()));

// The browser assigns a new client ID to each full navigation. Hash changes
// keep the current ID, including during a test or a lesson. Pins also survive
// termination and restart of the service worker between requests.
async function prune() {
  const {pins} = await (state ||= readState());
  if (!Object.keys(pins).length) return;
  const clients = await self.clients.matchAll({type:'window', includeUncontrolled:true});
  const ids = new Set(clients.map(client => client.id));
  const names = Object.values(pins);
  for (const id of Object.keys(pins)) if (!ids.has(id)) delete pins[id];
  await retire(names, new Set(Object.values(pins)));
}

async function serve(request, clientId, navigation) {
  const url = new URL(request.url);
  const name = navigation ? CACHE : (await (state ||= readState())).pins[clientId] || CACHE;
  const cache = await open(name);
  // Respect exact asset versions and explicit query entries. Only known static
  // documents share a shell. The browser keeps q/section/hit/goto and the hash.
  const exact = await cache.match(request, {ignoreVary:true});
  if (exact) return exact;
  const path = url.origin + url.pathname;
  const shell = path === SCOPE ? SCOPE + 'index.html' : path;
  if (navigation && HTML.has(shell) && shell !== url.href) {
    const page = await cache.match(shell, {ignoreVary:true});
    if (page) return page;
  }
  return fetch(request);
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || request.headers.has('authorization') ||
      request.headers.has('apikey') || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const navigation = request.mode === 'navigate';
  if (navigation) {
    const path = url.origin + url.pathname;
    if (path !== SCOPE && !HTML.has(path)) return;
    event.waitUntil(prune());
  } else if (!publicPaths.has(url.pathname) && !/\/assets\/.*\.(js|css|json|png|webp|jpe?g|svg|ttf|woff2?)$/.test(url.pathname)) {
    return;
  }
  event.respondWith(serve(request, event.clientId, navigation));
});
