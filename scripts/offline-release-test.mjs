/* A real two-tab installation, an interrupted rollout and a same-URL JS change. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import http from 'node:http';
import {extname, resolve, sep} from 'node:path';
import vm from 'node:vm';
import {chromium} from 'playwright';

const root = resolve(process.env.BB_PAGES_ROOT || resolve(import.meta.dirname, '..')), prefix = '/bio-barrons-umf/';
const manifest = 'assets/js/precache-manifest.js';
const source = {self:{}};
vm.runInNewContext(await readFile(resolve(root,manifest),'utf8'), source);
const first = source.self.BIO_PRECACHE;
const lesson = 'sistemul_renal_complet.html', script = 'assets/js/offline.js';
const second = structuredClone(first);
second.cacheName += '-next';
const changed = new Map([
  [lesson, (await readFile(resolve(root,lesson),'utf8')).replace('<body ', '<body data-release="next" ')],
  [script, (await readFile(resolve(root,script),'utf8')) + '\n/* next version */\n']
]);
for (const [file, body] of changed) {
  const index = first.assets.indexOf(file);
  assert.notEqual(index,-1);
  second.integrity[index] = 'sha256-' + createHash('sha256').update(body).digest('base64');
}
const types = {'.html':'text/html', '.js':'text/javascript', '.css':'text/css', '.json':'application/json',
  '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.woff2':'font/woff2', '.ttf':'font/ttf'};
let stage = 'first';
const downloads = [];
let assetBytes = 0, updateBytes = 0;
const server = http.createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://localhost'), relative = decodeURIComponent(url.pathname.slice(prefix.length));
    const file = resolve(root, relative || 'index.html');
    if (!url.pathname.startsWith(prefix) || !file.startsWith(root+sep)) throw Error('outside project');
    const exact = relative + url.search;
    if (req.headers.authorization || req.method !== 'GET' || relative === 'private.json') {
      res.writeHead(200); res.end('uncached response'); return;
    }
    const next = stage !== 'first';
    if (next && first.assets.includes(exact)) downloads.push(exact);
    let body;
    if (relative === manifest) body = 'self.BIO_PRECACHE=' + JSON.stringify(stage === 'missing' ? {...second, integrity:undefined} : next ? second : first) + ';';
    else if (stage === 'broken' && exact === lesson) body = 'partial release with HTTP 200';
    else if (next && changed.has(exact)) body = changed.get(exact);
    else body = await readFile(file);
    if (stage === 'second') {
      if (first.assets.includes(exact)) assetBytes += Buffer.byteLength(body);
      if (relative === manifest || relative === 'sw.js') updateBytes += Buffer.byteLength(body);
    }
    res.writeHead(200, {'Content-Type':types[extname(file)] || 'application/octet-stream','Cache-Control':'no-store'});
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(done => server.listen(0,'127.0.0.1',done));
const base = 'http://127.0.0.1:' + server.address().port + prefix;
const browser = await chromium.launch();
const context = await browser.newContext({reducedMotion:'reduce'});
const simulation = await context.newPage(), reader = await context.newPage();
const query = lesson + '?q=nefron&section=nefron&hit=0#nefron';
const version = page => page.evaluate(async script => (await (await fetch(script)).text()).includes('next version'), script);
const update = () => reader.evaluate(async () => {
  const registration = await navigator.serviceWorker.getRegistration();
  const installed = new Promise((resolve,reject) => {
    const timer = setTimeout(() => reject(Error('Worker installation timed out')),45000);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      const check = () => {
        if (worker.state === 'activated' || worker.state === 'redundant') {
          clearTimeout(timer);
          resolve(worker.state);
        }
      };
      worker.addEventListener('statechange',check);
      check();
    }, {once:true});
  });
  await registration.update();
  return installed;
});
try {
  await simulation.goto(base+'testare.html');
  await simulation.waitForFunction(() => !!navigator.serviceWorker.controller);
  await simulation.getByLabel('Introducere în anatomie și fiziologie',{exact:true}).check();
  await simulation.getByRole('button',{name:'Începe testul',exact:true}).click();
  await simulation.waitForSelector('.sim-question');
  const selection = simulation.locator('.sim-question input').first();
  await selection.check();
  await simulation.waitForSelector('.sim-map a.is-answered');
  await simulation.evaluate(() => {window.keepDocument = true;});
  await reader.goto(base+lesson+'#nefron');
  await reader.waitForSelector('#page-nefron.active');
  assert.equal(await version(reader),false);
  assert.equal(await version(simulation),false);

  stage = 'missing';
  assert.equal(await update(),'redundant','An unverified manifest must not replace an installed release');
  assert.equal(await version(reader),false);
  stage = 'broken';
  assert.equal(await update(),'redundant','A mismatched response must reject the entire release');
  assert.ok(!(await reader.evaluate(() => caches.keys())).includes(second.cacheName));
  await context.setOffline(true);
  await reader.goto(base+query);
  await reader.waitForSelector('#page-nefron.active .search-found-current');
  assert.equal(await reader.locator('body').getAttribute('data-release'),null);
  assert.equal(reader.url(),base+query);
  assert.equal(await version(reader),false);

  // Reconnection checks updates automatically, even when the student stays
  // on one question. The lesson tab is the first one to navigate afterwards.
  downloads.length = 0;
  stage = 'second';
  await reader.evaluate(() => {
    let started;
    addEventListener('online', () => { started = performance.now(); }, {once:true});
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const worker = navigator.serviceWorker.controller;
      const check = () => {
        if (worker.state === 'activated') window.activationMs = performance.now() - started;
      };
      worker.addEventListener('statechange',check);
      check();
    }, {once:true});
  });
  await context.setOffline(false);
  await reader.waitForFunction(() => Number.isFinite(window.activationMs),null,{timeout:45000});
  const activationMs = await reader.evaluate(() => Math.round(window.activationMs));
  console.log('Update from online event to activation (localhost, uncompressed HTTP bodies, headers excluded):',
    JSON.stringify({activationMs, downloaded:downloads.length, reused:first.assets.length-downloads.length,
      assetBytes, workerAndManifestBytes:updateBytes, totalBytes:assetBytes+updateBytes}));
  assert.deepEqual(downloads.sort(),[...changed.keys()].sort(),'Unchanged assets are reused without a download');
  assert.equal(await version(reader),false,'The document has not navigated yet');
  assert.equal(await version(simulation),false);
  const responses = await reader.evaluate(async script => Promise.all([
    fetch(script,{headers:{Authorization:'Bearer fixture'}}), fetch(script,{method:'POST'}), fetch('private.json')
  ].map(async response => (await response).text())),script);
  assert.deepEqual(responses,Array(3).fill('uncached response'));
  await context.setOffline(true);
  await reader.reload();
  await reader.waitForSelector('#page-nefron.active .search-found-current');
  assert.equal(reader.url(),base+query);
  assert.equal(await reader.locator('body').getAttribute('data-release'),'next');
  assert.equal(await version(reader),true);
  assert.equal(await version(simulation),false,'The other tab still reads the original asset');
  assert.ok(await simulation.evaluate(() => window.keepDocument),'The simulation was not reloaded');
  assert.ok(await selection.isChecked());
  const secondSelection = simulation.locator('#intrebarea-2 input').first();
  await secondSelection.check();
  await simulation.waitForSelector('.sim-map a[href="#intrebarea-2"].is-answered');
  await simulation.reload();
  await simulation.waitForSelector('.sim-question');
  assert.equal(await version(simulation),true);
  assert.ok(await selection.isChecked());
  assert.ok(await secondSelection.isChecked());
  await reader.goto(base+'index.html');
  await reader.waitForFunction(async name => !(await caches.keys()).includes(name), first.cacheName);
  const cached = await reader.evaluate(async () => (await Promise.all((await caches.keys())
    .map(async name => (await (await caches.open(name)).keys()).map(key => key.url)))).flat());
  assert.ok(!cached.some(url => /[?&](q|test)=|private\.json/.test(url)), 'Search terms, test IDs and private data stay out of public caches');
  console.log('PASS offline releases: two live tabs, stale HTTP 200 rejected, unseen search, background reconnection, exact JS, private requests, simulation continuity and cache cleanup.');
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
}
