import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import vm from 'node:vm';
import {chromium} from 'playwright';

const root = resolve(import.meta.dirname, '..');
const prefix = '/bio-barrons-umf/';
const output = process.env.BB_COMPACT_OUTPUT || '/tmp/bb-site-compact-review';
const registry = vm.runInNewContext(await readFile(resolve(root, 'assets/js/chapters-data.js'), 'utf8') + '\n({site:BIO_SITE,chapters:CHAPTERS})');
const lessons = registry.chapters.filter(chapter => chapter.done && chapter.url).map(chapter => chapter.url);
const quizzes = [...new Set(registry.chapters.flatMap(chapter => (chapter.resources || []).filter(resource => resource.kind === 'quiz').map(resource => resource.url)))];
const general = ['index.html', ...registry.site.pages.map(page => page.url)];
const pages = [...general, ...lessons, ...quizzes];
assert.deepEqual([lessons.length, general.length, new Set(pages).size], [17, 7, 24 + quizzes.length], 'The registry must cover all lesson, general and registered quiz pages');
assert.ok(general.includes('simulare.html'), 'Simulation is a public static page');

const types = {'.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp', '.json':'application/json', '.ttf':'font/ttf'};
const server = http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = resolve(root, pathname.slice(prefix.length) || 'index.html');
    if (!pathname.startsWith(prefix) || !file.startsWith(root + sep)) throw Error('not found');
    response.writeHead(200, {'Content-Type':types[extname(file)] || 'application/octet-stream'});
    response.end(await readFile(file));
  } catch { response.writeHead(404); response.end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}${prefix}`;
const browser = await chromium.launch({headless:true});
await mkdir(output, {recursive:true});
const failures = [];
let passed = 0;
async function check(name, run) {
  try { await run(); passed++; }
  catch (error) { failures.push({name, message:error.message}); console.error('FAIL ' + name + ': ' + error.message); }
}
async function contextAt(width) {
  const context = await browser.newContext({viewport:{width,height:900}, serviceWorkers:'block', reducedMotion:'reduce'});
  await context.route('**/assets/js/supabase-config.js*', route => route.fulfill({contentType:'text/javascript', body:"window.BB_SUPABASE_CONFIG = {url:'',publishableKey:''};"}));
  await context.route('https://**/*', route => route.abort('blockedbyclient'));
  await context.addInitScript({path:resolve(root, 'tests/supabase-mock.js')});
  return context;
}
async function ready(page, file) {
  const response = await page.goto(base + file, {waitUntil:'load'});
  assert.equal(response.status(), 200, file + ' must load under the Pages subpath');
  if (lessons.includes(file) || quizzes.includes(file)) await page.waitForFunction(() => document.body.dataset.bbSharedReady === 'true');
  if (await page.evaluate(() => !!window.BBAuth)) await page.evaluate(() => BBAuth.ready);
  if (file === 'glosar.html') await page.waitForSelector('.glossary-entry');
  if (file === 'statistici.html' || file === 'testare.html') await page.waitForFunction(() => document.body.dataset.analyticsReady === 'true');
  if (file === 'cont.html') await page.waitForSelector('main .bb-account-form');
  await page.evaluate(() => document.fonts.ready);
}
const representatives = new Set(['index.html','testare.html','celula_si_fiziologia_celulara.html','sistemul_nervos.html','sistemul_renal_complet.html','sistemul_reproducator_masculin.html','grile_celula.html','glosar.html','cont.html','statistici.html']);
async function capture(page, name, width) { await page.screenshot({path:resolve(output, name + '-' + width + '.png')}); }

async function checkHomepageLayout(page, width) {
  const [copy, title, demo, prompt, plate, choices] = await Promise.all([
    '.pilot-hero-copy', '#pilot-hero-title', '.pilot-hero > .pilot-demo', '#prompt', '#plate', '.pilot-demo .choices'
  ].map(selector => page.locator(selector).boundingBox()));
  const overlapsVertically = (a,b) => Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);
  for (const box of [copy, title, demo, prompt, plate, choices]) {
    assert.ok(box && box.width > 0 && box.height > 0 && box.x >= -1 && box.x + box.width <= width + 1,
      'Homepage content stays in bounds at ' + width + 'px: ' + JSON.stringify(box));
  }
  if (width > 740) {
    assert.ok(demo.x >= copy.x + copy.width - 1 && demo.x >= title.x + title.width - 1 && overlapsVertically(title, demo),
      'The title stays on the left and the demo on the right at ' + width + 'px');
  } else {
    assert.ok(demo.y >= copy.y + copy.height - 1, 'The mobile exercise follows the introduction');
    assert.ok(prompt.y + prompt.height <= Math.min(plate.y, choices.y) + 1, 'The prompt precedes the figure and choices');
    assert.ok(plate.x + plate.width <= choices.x + 1 && overlapsVertically(plate, choices),
      'The mobile figure sits to the left of the options at ' + width + 'px');
  }
}

try {
  for (const width of [1440,768,390,320]) {
    const context = await contextAt(width);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const file of pages) {
      await check(file + ' at ' + width, async () => {
        errors.length = 0;
        await ready(page, file);
        if ([1440,390].includes(width) && representatives.has(file)) await capture(page, file.replace('.html',''), width);
        assert.ok(await page.locator('main h1:visible').count(), 'A visible page heading is required');
        const geometry = await page.evaluate(() => {
          const header = document.querySelector('.lab-topbar'), box = header.getBoundingClientRect(), style = getComputedStyle(header);
          const heading = document.querySelector('main h1');
          return {width:innerWidth, scroll:document.documentElement.scrollWidth, header:{left:box.left,right:box.right,top:box.top,bottom:box.bottom,radius:parseFloat(style.borderTopLeftRadius),position:style.position},heading:heading?.textContent.trim()};
        });
        assert.ok(geometry.scroll <= width + 1, 'Horizontal overflow: ' + JSON.stringify(geometry));
        assert.equal(geometry.header.position, 'sticky', 'Shared header remains visible while scrolling');
        assert.ok(Math.abs(geometry.header.top - (width >= 1000 && await page.evaluate(() => scrollY > 10) ? 8 : 0)) <= .5, 'Header starts at its scroll-aware offset');
        if (width < 1000) {
          assert.ok(geometry.header.left <= .5 && geometry.header.right >= width - .5, 'Mobile header spans the viewport');
          assert.equal(geometry.header.radius, 0, 'Mobile header stays compact');
        } else {
          assert.ok(geometry.header.left >= 20 && geometry.header.right <= width - 20, 'Efferd header has desktop side margins');
        }
        await page.evaluate(() => scrollTo(0, Math.min(600, document.documentElement.scrollHeight - innerHeight)));
        await page.waitForFunction(() => document.querySelector('#bb-site-header').classList.contains('is-scrolled') === (scrollY > 10));
        const scrolledTop = await page.locator('.lab-topbar').evaluate(node => node.getBoundingClientRect().top);
        const expectedTop = width >= 1000 && await page.evaluate(() => scrollY > 10) ? 8 : 0;
        assert.ok(Math.abs(scrolledTop - expectedTop) <= .5, 'Efferd header stays visible at its responsive scroll offset');
        if ([1440,390].includes(width) && representatives.has(file)) await capture(page, file.replace('.html','') + '-scrolled', width);
        await page.evaluate(() => scrollTo(0, 0));
        await page.waitForFunction(() => !document.querySelector('#bb-site-header').classList.contains('is-scrolled'));
        assert.equal(await page.locator('.lab-topbar .lab-brand-name').textContent(), 'BioMed');
        assert.equal(await page.locator('.bm-primary-nav a').count(), 2);
        const covered = await page.locator('.lab-topbar a:visible,.lab-topbar button:visible').evaluateAll(nodes => nodes.filter(node => {
          const box = node.getBoundingClientRect();
          if (!box.width || !box.height || node.disabled) return false;
          return !node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
        }).map(node => node.getAttribute('aria-label') || node.textContent.trim()));
        assert.deepEqual(covered, [], 'Header controls must remain reachable without overlap');
        const overlapping = await page.locator('.lab-topbar a:visible,.lab-topbar button:visible').evaluateAll(nodes => {
          const controls = nodes.filter(node => !node.disabled).map(node => ({node, box:node.getBoundingClientRect(), name:node.getAttribute('aria-label') || node.textContent.trim()})).filter(control => control.box.width && control.box.height);
          const pairs = [];
          for (let i = 0; i < controls.length; i++) {
            for (let j = i + 1; j < controls.length; j++) {
              const a = controls[i], b = controls[j];
              if (a.node.contains(b.node) || b.node.contains(a.node)) continue;
              const width = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
              const height = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
              if (width > .5 && height > .5) pairs.push({first:a.name, second:b.name, width, height});
            }
          }
          return pairs;
        });
        assert.deepEqual(overlapping, [], 'The full rectangles of header controls must not overlap, including navigation links and action-button edges');
        if (width === 1440 && (lessons.includes(file) || quizzes.includes(file))) {
          const sidebar = await page.locator('#sidenav').evaluate(node => {
            const box = node.getBoundingClientRect();
            return {inert:node.inert,width:box.width,left:box.left,right:box.right,top:box.top,bottom:box.bottom,display:getComputedStyle(node).display};
          });
          assert.ok(!sidebar.inert && sidebar.display !== 'none' && sidebar.width > 150 && sidebar.left >= 0 && sidebar.right < width && sidebar.top < 200 && sidebar.bottom > sidebar.top, 'Desktop contents remain open: ' + JSON.stringify(sidebar));
        }
        if (file === 'cont.html') assert.equal(await page.locator('dialog[open]').count(), 0, 'Account form stays inline');
        if (file === 'index.html') {
          assert.equal((await page.locator('#pilot-hero-title').innerText()).replace(/\s+/g,' '), 'Biologie, pe înțelesul tău.', 'The original homepage introduction is retained');
          const chapters = page.locator('#lab-bento a.lab-item');
          assert.equal(await chapters.count(), lessons.length, 'Homepage lists every published chapter');
          assert.deepEqual(await chapters.evaluateAll(nodes => nodes.map(node => node.getAttribute('href'))), [...lessons]);
          assert.ok(await page.locator('#pilot-demo-question[data-question="rsp-121"]').isVisible(), 'The respiratory demo is visible in the homepage introduction');
          assert.equal(await page.locator('#pilot-demo-question input').count(), 5, 'All demo answers remain available');
          await checkHomepageLayout(page, width);
          await page.locator('.pilot-hero-copy a[href="#lab-bento"]').click();
          assert.equal(new URL(page.url()).hash, '#lab-bento', 'The hero links directly to the chapter catalog');
          assert.ok(await page.locator('#lab-bento').evaluate(node => { const box = node.getBoundingClientRect(); return box.top >= 0 && box.top < innerHeight; }), 'Hero action brings the catalog into view');
        }
        if (file === 'testare.html') {
          assert.equal((await page.locator('main > :first-child h1#testing-title').innerText()).replace(/\s+/g,' '), 'Grile pe capitole');
          assert.equal(await page.locator('.testing-hero, #filter, #rhythm, #config-summary').count(), 0);
          assert.equal(await page.locator('#testing-preview-summary #lifetime').isVisible(), true);
          assert.equal(await page.locator('#testing-activity').evaluate(el=>el.hidden), true, 'No invented daily activity');
          const preview = await page.locator('#testing-preview-summary').boundingBox();
          const first = await page.locator('#catalog .testing-chapter-row').first().boundingBox();
          assert.ok(first.y >= geometry.header.bottom && first.y + first.height <= 900, 'The first set is fully visible on entry');
          if (width >= 1000) {
            assert.ok(first.x > preview.x + preview.width && first.y <= 180, 'Progress sits to the left of the desktop catalog');
            const rows = await page.locator('#catalog .testing-chapter-row').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().bottom));
            assert.ok(rows.filter(bottom=>bottom<=800).length>=7, 'At least seven full chapters above 800 px');
            assert.ok(Math.max(...rows)<=1800, 'Last chapter within one more desktop viewport');
          } else {
            assert.ok(first.y >= preview.y + preview.height, 'The first chapter follows the compact summary on narrow screens');
          }
          const shortcuts = page.locator('#lab-testing-catalog .shortcuts a');
          assert.deepEqual(await shortcuts.evaluateAll(nodes => nodes.map(n=>n.getAttribute('href'))), ['#simulation-builder','#archive','statistici.html']);
          assert.ok(await shortcuts.evaluateAll(nodes => nodes.every(node => {
            const box=node.getBoundingClientRect();
            return box.height > 0 && box.top >= 0 && box.bottom <= innerHeight && node.contains(document.elementFromPoint(box.x+box.width/2, box.y+box.height/2));
          })), 'All shortcuts are directly reachable in the first viewport');
          await page.locator('#quick-test').click();
          assert.equal(new URL(page.url()).hash, '#simulation-builder');
          assert.ok(await page.locator('#simulation-title').evaluate(node => {
            const box=node.getBoundingClientRect();
            return box.top>=document.querySelector('#bb-site-header').getBoundingClientRect().bottom && box.bottom<=innerHeight;
          }), 'The test builder opens directly below the sticky header');
          await page.locator('.lab-skip').focus();
          await page.keyboard.press('Enter');
          assert.equal(new URL(page.url()).hash, '#lab-testing-catalog');
          assert.ok(await page.locator('#testing-quiz-1').evaluate(node => {
            const box=node.getBoundingClientRect();
            return box.top>=document.querySelector('#bb-site-header').getBoundingClientRect().bottom && box.bottom<=innerHeight;
          }), 'The skip link brings chapters back into view');
        }
        assert.deepEqual(errors, [], 'Page JavaScript must not throw');
      });
    }
    console.log('Checked all ' + pages.length + ' public pages at ' + width + 'px.');
    await context.close();
  }
  await check('Homepage switches layout between 740 and 741px', async () => {
    const context = await contextAt(741);
    try {
      const page = await context.newPage();
      await ready(page, 'index.html');
      await checkHomepageLayout(page, 741);
      await page.setViewportSize({width:740, height:900});
      await checkHomepageLayout(page, 740);
    } finally { await context.close(); }
  });
  for (const width of [1440,390]) {
    const context = await contextAt(width), page = await context.newPage();
    page.setDefaultTimeout(15000);
    await check('Homepage demo and visible resume at ' + width, async () => {
      await ready(page, 'index.html');
      const form = page.locator('#pilot-demo-question[data-question="rsp-121"]');
      const submit = form.locator('#pilot-demo-check');
      const feedback = form.locator('#pilot-demo-feedback[role="status"]');
      const choose = letter => form.locator(`.pilot-demo-option:has(input[value="${letter}"])`).click();
      assert.ok(await form.isVisible());
      assert.ok(await submit.isDisabled());
      await choose('A');
      await submit.click();
      assert.equal(await feedback.innerText(), 'Incorect', 'A partial answer must fail');
      assert.equal(await form.locator('[data-state="missed"]').count(), 3);
      await submit.click();
      assert.equal(await form.locator('input:checked').count(), 0);
      assert.ok(await submit.isDisabled());
      for (const letter of 'ABCD') await choose(letter);
      await submit.click();
      assert.equal(await feedback.innerText(), 'Corect');
      assert.deepEqual(await page.evaluate(() => ['bb.quiz.sistemul-respirator.v1','bb.quiz.sistem-nervos.v1'].map(key => BBUserStorage.get(key))), [null,null], 'Demo does not create quiz progress');
      assert.equal((await page.evaluate(() => BBAuth.perform('login','ana@example.test','Test-password-123!'))).ok, true);
      await page.waitForFunction(() => BBCloudSync.getState().status === 'synced');
      await page.evaluate(() => BBStudyState.recordVisit(3,'membrana'));
      await page.waitForSelector('#lab-continue:not([hidden])');
      assert.equal(await page.locator('#lab-continue').evaluate(node => !!node.closest('main') && !node.closest('dialog,.bb-account-panel,#pilot-account-panel')), true, 'Resume belongs to the homepage, outside account UI');
      assert.match(await page.locator('#lab-continue-link').getAttribute('href'), /celula_si_fiziologia_celulara\.html#membrana$/);
      await page.locator('#lab-continue-link').scrollIntoViewIfNeeded();
      assert.ok(await page.locator('#lab-continue-link').evaluate(node => { const box = node.getBoundingClientRect(); return node.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)); }), 'Saved study remains reachable without opening account UI');
      await capture(page, 'index-resume', width);
    });
    await check('Authenticated notebook and open paper at ' + width, async () => {
      await ready(page, 'notite.html');
      if (!await page.evaluate(() => !!BBAuth.getState().user)) {
        assert.equal((await page.evaluate(() => BBAuth.perform('login','ana@example.test','Test-password-123!'))).ok, true);
        await page.waitForFunction(() => BBCloudSync.getState().status === 'synced');
      }
      await page.waitForSelector('.nb-cover');
      assert.equal(await page.locator('.nb-cover').count(), lessons.length);
      await capture(page, 'notite-library', width);
      await page.locator('.nb-cover[data-chapter="3"]').click();
      await page.waitForFunction(() => document.querySelector('#notebooks')?.dataset.sectionsReady === 'true');
      assert.equal(await page.locator('.nb-entry').count(), 9);
      assert.equal(await page.locator('.nb-paper').evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(255, 254, 249)');
      assert.match(await page.locator('.nb-paper h1').evaluate(node => getComputedStyle(node).fontFamily), /Caveat/);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await capture(page, 'notite-paper', width);
      await page.evaluate(() => scrollTo(0, 600));
      await page.waitForFunction(() => document.querySelector('#bb-site-header').classList.contains('is-scrolled'));
      assert.ok(Math.abs((await page.locator('.lab-topbar').evaluate(node => node.getBoundingClientRect().top)) - (width >= 1000 ? 8 : 0)) <= .5, 'Open notebooks retain the shared sticky header');
      await capture(page, 'notite-paper-scrolled', width);
    });
    await context.close();
  }
  await writeFile(resolve(output, 'report.json'), JSON.stringify({pages:[...pages],widths:[1440,768,390,320],passed,failures}, null, 2) + '\n');
  assert.equal(failures.length, 0, 'Compact UI regressions; full details in ' + resolve(output,'report.json'));
  console.log('Compact site UI: ' + pages.length + ' pages × 4 widths, responsive Efferd headers, visible desktop contents, responsive homepage introduction and working demo, catalog CTA, direct resume and notebook paper passed. Captures: ' + output);
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
}
