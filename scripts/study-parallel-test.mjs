import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import http from 'node:http';
import {extname, resolve, sep} from 'node:path';
import {chromium, webkit} from 'playwright';
import {toggleReadingSettings} from './header-test-helpers.mjs';

const root = resolve(import.meta.dirname, '..');
const prefix = '/bio-barrons-umf/';
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.ttf': 'font/ttf',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp'
};
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://local');
    const path = resolve(root, decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html');
    if (!url.pathname.startsWith(prefix) || !path.startsWith(root + sep)) throw Error('Outside the site');
    const file = await readFile(path);
    res.writeHead(200, {'Content-Type': types[extname(path)] || 'application/octet-stream'}).end(file);
  } catch {
    res.writeHead(404).end();
  }
});

await new Promise((done, reject) => server.once('error', reject).listen(0, '127.0.0.1', done));
const base = 'http://127.0.0.1:' + server.address().port + prefix;
const settings = '#bb-sidebar-settings-panel';
const pane = '#bb-study-lesson-pane';
const lessonFrame = pane + ' iframe';
let browser;

async function openParallel(page) {
  if (!await page.locator(settings).isVisible()) await toggleReadingSettings(page);
  const action = page.locator(settings).getByRole('button', {name:'Studiu în paralel', exact:true});
  assert.equal(await action.getAttribute('aria-expanded'), 'false');
  assert.equal(await action.locator('svg[aria-hidden="true"] rect').count(), 2);
  const typography = element => {
    const style = getComputedStyle(element);
    return [style.fontFamily, style.fontSize, style.fontWeight, style.lineHeight];
  };
  assert.deepEqual(await action.evaluate(typography), await page.locator('#nav-glossary-link').evaluate(typography));
  await action.click();
  await page.locator(lessonFrame).waitFor();
  const lesson = page.frameLocator(lessonFrame);
  await lesson.locator('body.bb-study-embedded').waitFor();
  return lesson;
}

async function closeParallel(page) {
  if (!await page.locator(settings).isVisible()) await toggleReadingSettings(page);
  const action = page.locator(settings).getByRole('button', {name:'Închide modul în paralel', exact:true});
  assert.equal(await action.getAttribute('aria-expanded'), 'true');
  assert.ok(await action.locator('svg').isVisible());
  await action.click();
}

async function textSize(locator) {
  return locator.evaluate(element => parseFloat(getComputedStyle(element).fontSize));
}

try {
  browser = await (process.env.BB_STUDY_ENGINE === 'webkit' ? webkit : chromium).launch();
  const context = await browser.newContext({viewport:{width:1366,height:840}, reducedMotion:'reduce', serviceWorkers:'block'});
  await context.route('https://**/*', route => route.abort());
  await context.addInitScript(() => {
    if (!localStorage.getItem('bb.reading.quiz.size.v1')) localStorage.setItem('bb.reading.size.v1', 'normal');
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));

  await page.goto(base + 'grile_celula.html#grile-61-70');
  const activeQuiz = page.locator('#quiz-content .page-section.active');
  const questions = activeQuiz.locator('.quiz-question');
  assert.equal(await questions.count(), 10);
  assert.equal(await page.locator(lessonFrame).count(), 0, 'Only load a lesson when study mode is opened');
  assert.equal(await page.getByRole('button', {name:'Studiu în paralel', exact:true}).isVisible(), false);
  const first = page.locator('#grila-61');
  const second = page.locator('#grila-62');
  await first.locator('input[value="C"]').check();
  await second.locator('input[value="B"]').check();
  await page.locator('#grila-63').evaluate(element => element.scrollIntoView());
  const top = () => page.locator('#grila-63').evaluate(element => element.getBoundingClientRect().top);
  const before = await top();
  const quizWidth = (await page.locator('#quiz-content').boundingBox()).width;
  const lesson = await openParallel(page);
  const afterOpening = await top();
  assert.ok(Math.abs(afterOpening - before) <= 5, `The question position when opening: ${before} → ${afterOpening}`);
  assert.equal(await activeQuiz.getByText('Alege grila', {exact:true}).count(), 0);
  assert.equal(await questions.count(), 10);
  assert.ok(await first.locator('input[value="C"]').isChecked());
  assert.ok(await second.locator('input[value="B"]').isChecked());
  const left = await page.locator(pane).boundingBox();
  const right = await page.locator('#quiz-content').boundingBox();
  assert.ok(left.x + left.width < right.x && left.width < right.width && right.width < quizWidth);

  const lessonContentsToggle = lesson.locator('#bb-site-header .lab-menu-trigger');
  const lessonContents = lesson.locator('#sidenav');
  await lessonContentsToggle.click();
  const contentsBounds = await lessonContents.evaluate(node => {
    const bounds = node.getBoundingClientRect();
    return {height: bounds.height, right: innerWidth - bounds.right, top: bounds.top, viewportHeight: innerHeight};
  });
  assert.ok(contentsBounds.height < contentsBounds.viewportHeight * .65);
  assert.ok(contentsBounds.right >= 11 && contentsBounds.top >= 60);
  assert.equal(await lesson.locator('#nav-overlay').evaluate(node => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
  await page.keyboard.press('Escape');
  assert.ok(await lessonContentsToggle.evaluate(node => node === document.activeElement));
  await lessonContentsToggle.click();
  await lesson.locator('#nav-overlay').click({position:{x:4, y:8}});
  assert.equal(await lessonContentsToggle.getAttribute('aria-expanded'), 'false');
  await lessonContentsToggle.click();
  await lessonContents.locator('a[href="#membrana"]').click();
  assert.equal(await lesson.locator('.page-section.active').getAttribute('id'), 'page-membrana');
  assert.equal(new URL(page.url()).hash, '#grile-61-70');
  await lesson.locator('.lesson-search-trigger').click();
  await lesson.locator('#lesson-search-input').fill('fosfolipide');
  await lesson.locator('.search-found').first().waitFor();
  await lesson.locator('#lesson-search-input').press('Escape');

  const reading = lesson.locator('.page-section.active .card p').first();
  const choice = first.locator('.quiz-option-text').first();
  const normalLesson = await textSize(reading);
  const normalQuiz = await textSize(choice);
  await toggleReadingSettings(page);
  await page.getByRole('group', {name:'Text lecție', exact:true}).getByRole('button', {name:'Text lecție mare'}).click();
  assert.ok((await textSize(reading)) > normalLesson);
  assert.equal(await textSize(choice), normalQuiz);
  const largeLesson = await textSize(reading);
  await page.getByRole('group', {name:'Text grile', exact:true}).getByRole('button', {name:'Text grile mare'}).click();
  assert.ok((await textSize(choice)) > normalQuiz);
  assert.equal(await textSize(reading), largeLesson);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(settings).isVisible(), false);

  const currentTop = await top();
  const lessonOffset = await lesson.locator('body').evaluate(() => {
    window.scrollTo({top: 220, behavior:'instant'});
    return window.scrollY;
  });
  assert.ok(lessonOffset > 0);
  assert.equal(await top(), currentTop, 'Scrolling the lesson leaves the quiz in place');
  await closeParallel(page);
  assert.equal(await page.locator(pane).isVisible(), false);
  const afterClosing = await top();
  assert.ok(Math.abs(afterClosing - currentTop) <= 5, `The question position when closing: ${currentTop} → ${afterClosing}`);
  assert.ok(await second.locator('input[value="B"]').isChecked());
  await openParallel(page);
  assert.equal(await lesson.locator('.page-section.active').getAttribute('id'), 'page-membrana');
  assert.equal(await lesson.locator('body').evaluate(() => window.scrollY), lessonOffset);
  await first.locator('.quiz-check').click();
  await first.locator('.is-correct').first().waitFor();
  await activeQuiz.locator('.quiz-page-nav a[href="#grile-71-80"]').click();
  assert.equal(await activeQuiz.getAttribute('id'), 'page-grile-71-80');
  assert.equal(await questions.count(), 10);
  await page.locator('#bb-site-header .lab-menu-trigger').click();
  await page.locator('#sidenav.open a[href="#grila-62"]').click();
  assert.equal(new URL(page.url()).hash, '#grila-62');
  assert.equal(await page.locator('#sidenav.open').count(), 0);
  assert.ok(await second.locator('input[value="B"]').isChecked());

  await page.setViewportSize({width:1024,height:768});
  await page.locator(lessonFrame).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  assert.ok(await lesson.locator('body').evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  if (process.env.BB_STUDY_SCREENSHOT) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await lesson.locator('body').evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({path: process.env.BB_STUDY_SCREENSHOT});
  }
  await page.setViewportSize({width:768,height:1024});
  await page.locator(pane).waitFor({state:'hidden'});
  await toggleReadingSettings(page);
  assert.match(await page.getByRole('link',{name:'Deschide lecția într-o filă nouă'}).getAttribute('href'), /celula_si_fiziologia_celulara\.html$/);
  assert.equal(await page.getByRole('group',{name:'Text lecție',exact:true}).isVisible(), false);
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:960,height:680});
  await page.locator(lessonFrame).waitFor();
  const menu = page.locator('#menu-toggle');
  await menu.focus();
  await page.keyboard.press('Enter');
  const readingSettings = page.locator('#mobile-menu').getByRole('button', {name:'Setări de lectură', exact:true});
  for (let step = 0; step < 10 && !await readingSettings.evaluate(element => document.activeElement === element); step++) {
    await page.keyboard.press('Tab');
  }
  assert.ok(await readingSettings.evaluate(element => document.activeElement === element));
  await page.keyboard.press('Enter');
  const closeAction = page.locator(settings).getByRole('button', {name:'Închide modul în paralel', exact:true});
  for (let step = 0; step < 8 && !await closeAction.evaluate(element => document.activeElement === element); step++) {
    await page.keyboard.press('Tab');
  }
  assert.ok(await closeAction.evaluate(element => document.activeElement === element));
  await page.keyboard.press('Enter');
  await page.locator(pane).waitFor({state:'hidden'});
  assert.ok(await page.locator('#menu-toggle').evaluate(element => document.activeElement === element));

  await page.setViewportSize({width:1280,height:800});
  await page.goto(base + 'grile_asociative.html');
  await toggleReadingSettings(page);
  assert.equal(await page.locator(settings).getByRole('group', {name:'Text grile', exact:true}).isVisible(), true);
  assert.equal(await page.locator(settings).getByRole('button', {name:'Studiu în paralel', exact:true}).count(), 0);
  for (const [quiz, file] of [
    ['grile_sistemul_urinar.html','sistemul_renal_complet.html'],
    ['nou/grile_sistemul_reproducator_masculin.html','nou/sistemul_reproducator_masculin.html']
  ]) {
    await page.goto(base + quiz);
    assert.equal(await page.locator('body').getAttribute('data-reading-size'), 'large');
    const legacy = await openParallel(page);
    assert.equal(await legacy.locator('.page-section.active').count(), 1);
    assert.equal(await page.locator(lessonFrame).getAttribute('src'), base + file);
    assert.equal(await legacy.locator('body').getAttribute('data-reading-size'), 'large');
    await legacy.locator('#bb-site-header .lab-menu-trigger').click();
    const route = legacy.locator('#sidenav.open a[onclick*="goto("]:not(.active)').first();
    const hash = await route.getAttribute('href');
    await route.click();
    assert.equal(await legacy.locator('.page-section.active').getAttribute('id'), 'page-' + decodeURIComponent(hash.slice(1)));
  }
  assert.deepEqual(errors, []);
  await context.close();

  const offline = await browser.newContext({viewport:{width:1280,height:800}});
  await offline.route('https://**/*', route => route.abort());
  const offlinePage = await offline.newPage();
  for (const edition of ['', 'nou/']) {
    const url = base + edition + 'grile_celula.html#grila-62';
    await offlinePage.goto(url);
    await offlinePage.waitForFunction(scope => navigator.serviceWorker.controller?.scriptURL === scope,
      base + edition + 'sw.js', {timeout:60000});
    await offline.setOffline(true);
    await offlinePage.reload();
    const cachedLesson = await openParallel(offlinePage);
    assert.equal(await cachedLesson.locator('.page-section.active').count(), 1);
    assert.equal(new URL(offlinePage.url()).hash, '#grila-62');
    await offline.setOffline(false);
  }
  await offline.close();
  console.log('PASS parallel study: existing quiz traversal, separate settings, chapter routers, iPad and desktop layouts, both editions offline.');
} finally {
  if (browser) await browser.close();
  await new Promise(done => server.close(done));
}
