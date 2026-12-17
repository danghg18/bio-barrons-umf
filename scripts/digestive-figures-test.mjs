// Run with node scripts/digestive-figures-test.mjs against the static Pages tree.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '..');
const prefix = '/bio-barrons-umf/';
const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2'
};
const server = http.createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, path.slice(prefix.length));
    if (!path.startsWith(prefix) || !file.startsWith(root + sep)) throw Error();
    res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});

async function checkWidth(app, step) {
  const view = app.locator('.fs-viewport');
  assert.equal(await view.evaluate(node => getComputedStyle(node).overflow), 'clip', step + ' should not scroll internally');
  assert.deepEqual(await view.evaluate(node => {
    node.scrollTo(10, 10);
    return [node.scrollLeft, node.scrollTop];
  }), [0, 0], step + ' moved at 100%');
  const overflow = await app.evaluate(el => {
    const containers = [document.documentElement, el.closest('dialog'), el].filter(Boolean);
    return containers.map(node => node.scrollWidth - node.clientWidth);
  });
  assert.ok(overflow.every(px => px <= 1), step + ' horizontal overflow (px): ' + overflow);
}

async function exercise(browser, url, viewport) {
  const mobile = viewport.width <= 1024;
  const context = await browser.newContext({
    viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce', serviceWorkers: 'block'
  });
  try {
    await context.route('**/*', route => {
      const target = new URL(route.request().url());
      if (target.origin !== new URL(url).origin) return route.abort();
      if (target.pathname.endsWith('/supabase-config.js')) {
        return route.fulfill({ contentType: 'text/javascript', body: "window.BB_SUPABASE_CONFIG={url:'',publishableKey:''};" });
      }
      return route.continue();
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.setDefaultTimeout(10000);
    await page.goto(url);
    const expected = JSON.parse(await readFile(resolve(root, 'tests/educational-content.json'), 'utf8'))['sistemul_digestiv.html'];
    const sections = await page.locator('.page-section').evaluateAll(nodes => nodes.map(n => ({
      text: n.textContent.replace(/\s+/g,' ').trim(),
      images: [...n.querySelectorAll('img')].map(img => img.getAttribute('src'))
    })));
    sections.forEach((section, i) => {
      assert.equal(createHash('sha256').update(section.text).digest('hex'), expected[i].text);
      assert.deepEqual(section.images, expected[i].images);
    });
    const figures = page.locator('figure[data-atlas]');
    const routes = await figures.evaluateAll(nodes => nodes.map(node =>
      node.closest('.page-section[id^="page-"]').id.slice(5)));
    assert.equal(routes.length, 10, 'Expected 10 interactive digestive figures');

    let total = 0;
    for (const [index, route] of routes.entries()) {
      const name = viewport.width + 'px, figure ' + (index + 1);
      await page.goto(url + '#' + route);
      const app = figures.nth(index).locator('.fs-app');
      const action = id => app.locator('[data-action="' + id + '"]');
      const img = app.locator('img').first();
      await img.scrollIntoViewIfNeeded();
      await img.evaluate(node => node.decode());
      assert.match(await img.evaluate(node => node.currentSrc), /atlas\/.*webp(?:\?.*)?$/);
      await checkWidth(app, name + ' image');
      if (index === 0 && !mobile) {
        const view = app.locator('.fs-viewport');
        await view.evaluate(node => node.scrollIntoView({block:'center', behavior:'instant'}));
        await view.hover();
        const before = await page.evaluate(() => window.scrollY);
        await page.mouse.wheel(0, 100);
        await page.waitForFunction(y => window.scrollY > y, before);
        assert.equal(await view.evaluate(node => node.scrollTop), 0);
      }

      if (process.env.FIGURE_PREVIEWS) {
        await app.screenshot({path: process.env.FIGURE_PREVIEWS + '/' + viewport.width + '-' + index + '-plain.png'});
      }
      await action('learn').click();
      const labels = app.locator('.fs-label[data-i]');
      await app.locator('.fs-label[data-i="0"]').click();
      await app.locator('.fs-ring').first().waitFor({ state: 'visible' });
      await checkWidth(app, name + ' learn');
      if (process.env.FIGURE_PREVIEWS) {
        await app.screenshot({path: process.env.FIGURE_PREVIEWS + '/' + viewport.width + '-' + index + '-learn.png'});
      }
      const count = await labels.count();

      await action('full').click();
      const enlarged = page.locator('dialog[open] .fs-app');
      await enlarged.waitFor({ state: 'visible' });
      await checkWidth(enlarged, name + ' full');
      await enlarged.locator('.fs-plus').click();
      assert.equal(await enlarged.locator('.fs-fit').innerText(), '150%');
      assert.ok(await enlarged.locator('.fs-viewport').evaluate(node => {
        node.scrollTo(10, 10);
        return node.scrollLeft > 0 && node.scrollTop > 0;
      }), name + ' should pan when enlarged');
      await enlarged.locator('.fs-fit').click();
      await checkWidth(enlarged, name + ' reset');
      await page.keyboard.press('Escape');
      await enlarged.waitFor({ state: 'hidden' });
      await app.waitFor({ state: 'visible' });

      await action('test').click();
      await app.locator('.fs-slot[data-i="0"]').waitFor({ state: 'visible' });
      assert.equal(await app.locator('.fs-slot[data-i]').count(), count, name + ' slots');
      assert.equal(await app.locator('.fs-chip[data-i]').count(), count, name + ' choices');
      assert.equal(await action('grade').count(), 0, name + ' should grade automatically');
      assert.equal(await app.evaluate(el => el.classList.contains('fs-sequential')), mobile);
      const slot = i => app.locator('.fs-slot[data-i="' + i + '"]');
      const chip = i => app.locator('.fs-chip[data-i="' + i + '"]');
      const active = async i => assert.equal(await slot(i).getAttribute('aria-pressed'), 'true', name + ' active ' + i);
      if (mobile) await active(0);
      await checkWidth(app, name + ' test');
      if (index === 4) {
        const clearance = await app.evaluate(el => {
          const board = el.querySelector('.fs-board').getBoundingClientRect();
          return board.top + board.height * 2208 / 3450 - el.querySelector('.fs-slot[data-i="25"]').getBoundingClientRect().bottom;
        });
        assert.ok(clearance > 0, 'Marker 26 covers the mucosa');
      }
      const cleanDrawing = [1,3,4,5,6].includes(index);
      assert.equal(await img.isVisible(), false, name + ' original must be hidden in test');
      assert.equal(await app.locator('.fs-mask').count(), 0);
      assert.equal(await app.locator('.fs-art').isVisible(), true);
      if (cleanDrawing) {
        await app.locator('.fs-art').evaluate(async (art, id) => {
          const image = new Image();
          image.src = art.style.backgroundImage.split('"')[1];
          if (!new URL(image.src).pathname.endsWith('/test-18-' + id + '.webp')) throw Error('Wrong drawing');
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const ctx = canvas.getContext('2d', {willReadFrequently:true});
          ctx.drawImage(image, 0, 0);
          for (const [label,x,y,w,h] of BBDigestiveFigures[id].labels) {
            const color = id !== 6 ? [255,255,255,255] : y < 1000 ? [255,238,209,255] :
              y < 1840 ? [255,225,220,255] : [222,243,233,255];
            const pixels = ctx.getImageData(x,y,w,h).data;
            if (!pixels.every((value,k) => value === color[k % 4])) throw Error('Text remaining: ' + label);
          }
        }, index + 1);
      }
      await action('full').click();
      await checkWidth(enlarged, name + ' full test');
      assert.equal(await enlarged.locator('.fs-guides g, .fs-line:not(.fs-guides)').count(),count,name + ' guide for each number');
      if (mobile) {
        await enlarged.locator('.fs-chip[data-i="0"]').tap();
        assert.ok(await enlarged.locator('.fs-board .fs-note').isVisible(), name + ' selected answer on diagram');
        assert.equal(await enlarged.locator('.fs-slot[data-i="1"]').getAttribute('aria-pressed'), 'true');
        await enlarged.locator('.fs-undo').tap();
      }
      await enlarged.locator('.fs-plus').click();
      assert.equal(await enlarged.locator('img').isVisible(), false, name + ' original must be hidden in fullscreen');
      assert.equal(await enlarged.locator('.fs-art').isVisible(), true);
      await enlarged.locator('.fs-art').evaluate(async el => {
        const image = new Image();
        image.src = el.style.backgroundImage.split('"')[1];
        await image.decode();
      });
      await enlarged.locator('.fs-fit').click();
      if (process.env.FIGURE_PREVIEWS) {
        await page.screenshot({path: process.env.FIGURE_PREVIEWS + '/' + viewport.width + '-' + index + '-full.png'});
      }
      await enlarged.locator('.fs-full').click();
      await app.waitFor({state:'visible'});
      if (process.env.FIGURE_PREVIEWS) {
        await app.screenshot({path: process.env.FIGURE_PREVIEWS + '/' + viewport.width + '-' + index + '.png'});
      }
      const overlap = await app.evaluate(el => {
        if (el.classList.contains('fs-columns')) return false;
        const slots = [...el.querySelectorAll('.fs-slot')].map(b => b.getBoundingClientRect());
        return slots.some((a,i) => slots.slice(i+1).some(b => Math.hypot(a.x-b.x,a.y-b.y) < a.width-1));
      });
      assert.equal(overlap, false, name + ' overlapping buttons');
      const collisions = await app.evaluate(el => {
        const slots = [...el.querySelectorAll('.fs-slot')].map(b => b.getBoundingClientRect());
        const hits = [];
        el.querySelectorAll('.fs-guides g').forEach((group,i) => {
          for (const line of group.querySelectorAll('polyline')) {
            const points = Array.from(line.points, p => p.matrixTransform(line.getScreenCTM()));
            for (let k=1; k<points.length; k++) {
              const {x,y} = points[k-1], dx = points[k].x-x, dy = points[k].y-y;
              slots.forEach((rect,j) => {
                if (i===j) return;
                const u = rect.x + rect.width/2 - x, v = rect.y + rect.height/2 - y;
                const f = Math.max(0,Math.min(1,(u*dx+v*dy)/(dx*dx+dy*dy || 1)));
                if (Math.hypot(u-dx*f,v-dy*f) < rect.width/2) hits.push([i+1,j+1]);
              });
            }
          }
        });
        return hits;
      });
      assert.deepEqual(collisions, [], name + ' guide passes under a different number');
      if (index !== 2) {
        await app.evaluate(el => {
          const slots = [...el.querySelectorAll('.fs-slot')];
          const chips = [...el.querySelectorAll('.fs-chip')].sort((a,b) => a.dataset.i - b.dataset.i);
          slots.forEach((slot,i) => {
            if (!el.classList.contains('fs-sequential')) slot.click();
            chips[i === 0 ? 1 : i === 1 ? 0 : i].click();
          });
        });
      } else {
        if (mobile) {
          await slot(2).tap();
          await active(2);
          await chip(2).tap();
          await active(3);
          await action('review').tap();
          await page.locator('.fs-sheet .fs-edit[data-i="2"]').tap();
          await active(2);
          await action('withdraw').tap();
          assert.equal(await slot(2).getAttribute('data-state'), '');
          await slot(0).tap();
          await chip(1).tap();
        } else {
          await chip(1).dragTo(slot(0));
        }
        assert.equal(await slot(0).getAttribute('data-state'), 'filled');
        for (let j = 1; j < count; j++) {
          await chip(j === 1 ? 0 : j).click();
          if (!mobile) await slot(j).click();
        }
      }
      assert.equal(await app.locator('.fs-slot[data-state="wrong"]').count(), 2);
      assert.equal(await img.isVisible(), true, name + ' annotated original on grading');
      assert.equal(await app.locator('.fs-keys:visible,.fs-bank:visible').count(),0);
      const terms = await page.evaluate(id => BBDigestiveFigures[id].labels.slice(0,2).map(row => row[0]),index+1);
      assert.equal(await app.locator('.fs-note:visible .fs-term').innerText(),terms[0]);
      assert.ok((await app.locator('.fs-miss').innerText()).includes(terms[1]));
      await action('forward').click();
      assert.equal(await app.locator('.fs-note:visible .fs-term').innerText(),terms[1]);
      await action('solve').click();
      assert.equal(await img.isVisible(), true);
      assert.equal(await app.locator('.fs-overlay').isVisible(), false);
      assert.equal(await app.locator('.fs-slot[data-state="wrong"]').count(), 2, 'Solution preserves wrong answers');
      await action('retry').click();
      assert.equal(await app.locator('.fs-slot:enabled').count(), 2);
      if (mobile) {
        await active(0);
        await chip(0).tap();
        await active(1);
        await chip(1).tap();
        assert.equal(await app.locator('.fs-slot[data-state="right"]').count(), count);
      }
      await action('reset').click();
      if (mobile) await page.locator('.fs-sheet .fs-restart').tap();
      // Chips shuffle and the app can rerender both controls after each selection.
      for (let i = 0; i < count; i++) {
        if (mobile) await active(i);
        await chip(i).dispatchEvent('click');
        if (!mobile) await slot(i).dispatchEvent('click');
      }
      assert.equal(await app.locator('.fs-slot[data-state="right"]').count(), count);
      const score = app.locator('.fs-score');
      await score.waitFor({ state: 'visible' });
      if (mobile) assert.equal(await score.innerText(), 'Toate corecte!');
      else {
        const points = (await score.innerText()).match(/(\d+)\s*\/\s*(\d+)/);
        assert.deepEqual(points?.slice(1).map(Number), [count, count], name + ' score');
      }
      await action('image').click();
      await img.waitFor({ state: 'visible' });
      assert.equal(await app.locator('.fs-slot:visible').count(), 0, name + ' image restored');
      total += count;
    }
    assert.deepEqual(errors, [], 'Browser runtime errors');
    console.log('PASS ' + viewport.width + 'px: 10 figures, ' + total + ' labels, learn, fullscreen, grading and image.');
  } finally {
    await context.close();
  }
}

async function offline(browser, url) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.route('**/*', route => new URL(route.request().url()).origin === new URL(url).origin ? route.continue() : route.abort());
    await page.goto(url);
    await page.evaluate(async () => {
      await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
    });
    await context.setOffline(true);
    await page.reload();
    await page.waitForSelector('.fs-app');
    const decoded = await page.evaluate(async () => {
      const urls = new Set([...document.querySelectorAll('figure[data-atlas]')].flatMap(f => [f.dataset.src, f.dataset.studySrc, f.dataset.testSrc]).filter(Boolean));
      await Promise.all([...urls].map(async src => {
        const image = new Image();
        image.src = src;
        await image.decode();
      }));
      return urls.size;
    });
    assert.equal(decoded, 20);
    console.log('PASS offline: 10 figures and 10 separate study drawings.');
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch();
try {
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const url = 'http://127.0.0.1:' + server.address().port + prefix + 'sistemul_digestiv.html';
  await offline(browser, url);
  for (const viewport of [
    { width: 390, height: 844 }, { width: 844, height: 390 }, { width: 768, height: 1024 },
    { width: 1024, height: 768 }, { width: 430, height: 932 },
    { width: 1366, height: 768 }, { width: 1280, height: 720 }, { width: 1440, height: 900 }
  ]) {
    await exercise(browser, url, viewport);
  }
} finally {
  await browser.close();
  await new Promise(done => server.close(done));
}
