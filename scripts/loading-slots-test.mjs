import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { resolve, sep } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const base = 'https://biomed.test/bio-barrons-umf/';
const output = process.env.BB_UI_OUTPUT;
const browser = await chromium.launch();
const cases = [
  ['testare', 'testing-base', '#pending'],
  ['statistici', 'analytics-ui', '[data-loading-slot="report"]'],
  ['simulare', 'simulation-player', '[data-loading-slot="run"]'],
  ['cont', 'account-ui', '[data-loading-slot="account"]'],
  ['notite', 'notes', '[data-loading-slot="notes"]']
];
try {
  for (const width of [320,390,1440]) {
    const context = await browser.newContext({viewport:{width,height:900}, serviceWorkers:'block', reducedMotion:'reduce'});
    await context.addInitScript({path:resolve(root,'tests/supabase-mock.js')});
    await context.route('**/*', route => {
      const url = route.request().url();
      const path = resolve(root, decodeURIComponent(url.slice(base.length).split('?')[0]));
      return url.startsWith(base) && path.startsWith(root+sep) ? route.fulfill({path}) : route.abort();
    });
    for (const [file,script,selector] of cases) {
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      let release;
      const gate = new Promise(done => { release = done; });
      const pattern = '**/'+script+'.js*';
      await page.route(pattern, async route => { await gate; await route.fallback(); });
      await page.goto(base+file+'.html', {waitUntil:'commit'});
      const slot = page.locator(selector);
      await slot.waitFor();
      await page.evaluate(() => document.fonts.ready);
      const style = () => slot.evaluate(el=>getComputedStyle(el,'::after').content);
      assert.notEqual(await style(), 'none', file+' skeleton');
      if (output) await page.screenshot({path:resolve(output, file+'-'+width+'.png')});
      const rows = () => page.locator('.testing-chapter-row').evaluateAll(nodes=>nodes.slice(0,10).map(el=>{
        const {x,y,width,height}=el.getBoundingClientRect();
        return [x,y,width,height];
      }));
      const before = await rows();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth), 0, file+' overflow');
      await page.emulateMedia({media:'print'});
      assert.equal(await style(), 'none', file+' print');
      await page.emulateMedia({media:'screen'});
      release();
      await page.waitForLoadState('load');
      await slot.waitFor({state:'hidden'});
      assert.deepEqual(errors,[]);
      if (file==='testare') {
        assert.equal(before.length, 10);
        assert.deepEqual(await rows(),before,'Catalog rows stay in place when data arrives');
      }
      console.log(width,file,'OK');
      await page.close();
    }
    await context.close();
  }
} finally { await browser.close(); }
