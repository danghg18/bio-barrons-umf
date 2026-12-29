import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '..');
const prefix = '/bio-barrons-umf/';
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.webp':'image/webp'};
const server = http.createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, pathname.slice(prefix.length) || 'index.html');
    if (!pathname.startsWith(prefix) || !file.startsWith(root + sep)) throw Error('Invalid path');
    res.writeHead(200, {'Content-Type':mime[extname(file)] || 'application/octet-stream'});
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end('Not found'); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}${prefix}`;
const browser = await chromium.launch({headless:true});
const output = process.env.BB_UI_OUTPUT || resolve(root, 'output/testing-redesign');
if (output) await mkdir(output, {recursive:true});
async function capture(page, name) {
  if (!output) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({path:resolve(output, name+'.png'), animations:'disabled'});
}
try {
  for (const edition of ['', 'nou/']) {
    const name = edition ? 'softly' : 'classic';
    const context = await browser.newContext({serviceWorkers:'block', reducedMotion:'reduce'});
    await context.addInitScript({path:resolve(root, 'tests/supabase-mock.js')});
    await context.route('https://**/*', route => route.abort('blockedbyclient'));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({width:1440,height:1000});
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const script = '**/testing-base.js*';
    const requested = page.waitForRequest(script);
    await page.route(script, async route => { await gate; await route.continue(); });
    await page.goto(base + edition + 'testare.html', {waitUntil:'commit'});
    await requested;
    await page.locator('#testing-quiz-1').waitFor();
    assert.equal(await page.locator('#lab-testing-catalog .lab-bento-cat').count(), 0, 'No legacy colored cards before analytics loads');
    assert.equal(await page.locator('.testing-chapter-row').count(), 18);
    assert.deepEqual(await page.locator('.testing-unstarted').allInnerTexts(),Array(18).fill('Se încarcă progresul…'));
    await capture(page, `after-${name}-startup`);
    release();
    await page.waitForFunction(() => document.body.dataset.analyticsReady === 'true');
    await page.unroute(script);
    const inventory = await page.evaluate(() => BB_QUIZ_INDEX.map(quiz => ({chapter:quiz.chapterNum,url:quiz.url,total:quiz.questions.length})));
    assert.equal(inventory.length,18);
    assert.deepEqual(await page.locator('.testing-chapter-row').evaluateAll(rows => rows.map(row=>Number(row.dataset.row))),
      inventory.map(q=>q.chapter), 'Hydrated order matches the quiz registry');
    const staticPage = await context.newPage();
    await staticPage.route('**/*.js*', route => route.abort());
    await staticPage.goto(base + edition + 'testare.html');
    for (const catalog of [staticPage, page]) {
      const groups = catalog.locator('#catalog .testing-category');
      assert.equal(await catalog.locator('main h1#testing-title').count(), 1);
      assert.ok(await groups.count() > 0);
      assert.equal(await groups.locator('h2').count(), await groups.count(), 'Every chapter group follows the page title at level two');
    }
    for(const quiz of inventory) {
      const row = staticPage.locator(`#testing-quiz-${quiz.chapter}`);
      assert.equal(await row.isVisible(),true);
      assert.equal(await row.getAttribute('href'), quiz.url);
      assert.equal(await row.locator('.lab-item-tags').innerText(), `${quiz.total} de grile`);
      assert.equal(await page.locator(`#testing-quiz-${quiz.chapter}`).getAttribute('href'), quiz.url);
      assert.equal(await page.locator(`#testing-stats-${quiz.chapter}`).getAttribute('href'), 'statistici.html?capitol='+quiz.chapter);
    }
    await staticPage.close();
    assert.equal(await page.locator('#testing-activity').evaluate(el=>el.hidden),true,'No chart for a fresh account');
    assert.equal(await page.locator('.testing-activity-day.is-active').count(),0);
    assert.equal(await page.locator('#testing-preview-summary strong').innerText(),'0');
    await capture(page, `after-${name}-empty`);
    // Synthetic browser-test attempts only; no real account or remote project is touched.
    await page.evaluate(async () => {
      const q = BB_QUIZ_INDEX[0];
      for(let i=0;i<8;i++) await BBQuizAnalytics.recordAttempt({storageKey:q.storageKey,questionId:q.questions[i].id,selected:q.questions[i].correct,correct:true,attemptId:BBQuizAnalytics.newAttemptId()});
    });
    await page.reload(); await page.waitForFunction(() => document.body.dataset.analyticsReady === 'true');
    assert.equal(await page.locator('.testing-activity-day').count(),30);
    assert.equal(await page.locator('.testing-activity-day.is-active').count(),1);
    assert.equal(await page.locator('#testing-activity').isVisible(),true);
    assert.match(await page.locator('#activity .days-label').innerText(), /8 verificări/);
    assert.equal(await page.locator('#testing-activity details, #testing-activity summary').count(),0,'The chart has no visible data disclosure');
    const table = page.locator('#testing-activity').getByRole('table');
    assert.deepEqual(await table.locator('tbody td').allTextContents(),[...Array(29).fill('0'),'8'],'Days are chronological and include inactive days');
    assert.equal(await table.evaluate(node => {
      for (let el=node; el && el.id!=='testing-activity'; el=el.parentElement) {
        const style=getComputedStyle(el);
        if (style.position==='absolute' && (style.clipPath==='inset(50%)' || style.clip==='rect(0px, 0px, 0px, 0px)')) return true;
      }
      return false;
    }),true,'Daily data remains available to assistive technology only');
    assert.equal(await table.locator('a,button,[tabindex]').count(),0,'Hidden data has no focusable controls');
    const expectedChapters = await page.evaluate(() => BB_QUIZ_INDEX.filter(q=>q.bankUrl).map(q=>q.chapterNum));
    for(const width of [1440,761,760,390,320]) {
      await page.setViewportSize({width,height:1000});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name} overflow at ${width}`);
      const choices = await page.locator('#sim-chapter-list .choice').evaluateAll(nodes => nodes.map(node => {
        const {left,top} = node.getBoundingClientRect();
        return {id:Number(node.querySelector('input').value),left,top};
      }));
      const columns = width > 760 ? 2 : 1;
      assert.equal(new Set(choices.map(c=>c.left)).size, columns, `Builder column count at ${width}`);
      assert.deepEqual(choices.map(c=>c.id), expectedChapters, 'Tab order matches the chapter registry');
      choices.sort((a,b)=>a.left-b.left || a.top-b.top);
      assert.deepEqual(choices.map(c=>c.id), expectedChapters, `Read down each column before moving right at ${width}`);
      await capture(page, `after-${name}-test-fixture-${width}`);
    }
    assert.deepEqual(errors,[]);
    await context.close();
  }
  console.log('Testing startup, static inventory, empty/real history projection, screen-reader data, and responsive classic/Softly passed.');
} finally { await browser.close(); server.close(); }
