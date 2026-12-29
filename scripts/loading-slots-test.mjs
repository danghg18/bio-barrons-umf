import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
    if (width === 390) {
      const report = await context.newPage();
      const analytics = await readFile(resolve(root,'assets/js/analytics-ui.js'),'utf8');
      await report.route('**/analytics-ui.js*',route=>route.fulfill({contentType:'text/javascript',body:
        'const realReport = window.BBQuizAnalytics.getReport; window.BBQuizAnalytics.getReport = function (...args) { if (!window.allowReport) return Promise.reject(Error("mock")); return realReport.apply(this,args); };\n'+analytics
      }));
      await report.goto(base+'statistici.html');
      const tryReport = report.locator('#analytics-storage-note .bb-loading-retry');
      await tryReport.waitFor();
      await report.locator('[data-loading-slot="report"]').waitFor({state:'hidden'});
      await report.evaluate(() => {window.allowReport=true;});
      await tryReport.click();
      await report.locator('#analytics-report-content').waitFor();
      assert.equal(await tryReport.count(),0);
      await report.close();
      console.log('Report retry without reload OK');
      // A transport failure is different from a slow script. Only the missing
      // region should offer a retry. All URLs are served by the local fixture.
      for (const [file,script,selector] of [...cases,['testare','testing-progress','#pending'],['statistici','quiz-analytics','[data-loading-slot=report]']]) {
        const page = await context.newPage();
        page.setDefaultTimeout(15000);
        const pattern = '**/'+script+'.js*';
        await page.route(pattern, route=>route.abort('failed'), {times:1});
        await page.goto(base+file+'.html');
        const retry = page.getByRole('button',{name:'Reîncearcă',exact:true});
        await retry.waitFor();
        assert.equal(await page.locator('.bb-loading-retry').count(),1);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0,file+' retry overflow');
        if (file==='testare') {
          assert.ok(await page.locator('#testing-quiz-1').isVisible());
          assert.equal(await page.locator('.fraction').first().evaluate(el=>getComputedStyle(el,'::after').content),'none');
        }
        const selection = page.getByLabel('Introducere în anatomie și fiziologie',{exact:true});
        if (script==='testing-progress') await selection.check();
        const response = page.waitForResponse(pattern);
        await retry.click();
        assert.equal((await response).ok(),true);
        if (file==='testare' || file==='statistici') await page.waitForSelector('body[data-analytics-ready=true]');
        if (file==='cont') await page.waitForSelector('#bb-account-content');
        if (file==='notite') await page.waitForSelector('#notebooks .nb-heading');
        if (file==='simulare') await page.waitForSelector('#sim-unavailable:not([hidden])');
        await page.locator(selector).waitFor({state:'hidden'});
        assert.equal(await page.locator('.bb-loading-retry').count(),0);
        if (script==='testing-progress') {
          assert.ok(await selection.isChecked(), 'Retry leaves the configured test intact');
          // Let the player bind its events but hold restoration beyond window.load.
          const player = await readFile(resolve(root,'assets/js/simulation-player.js'),'utf8');
          await page.route('**/simulation-player.js*',route=>route.fulfill({
            contentType:'text/javascript',
            body:'window.BBAuth.ready=new Promise(done=>{window.restoreTest=done});\n'+player
          }));
          await page.getByRole('button',{name:'Începe testul',exact:true}).click();
          await page.waitForURL(/simulare.html\?test=/);
          await page.waitForSelector('[data-loading-slot=run]');
          assert.equal(await page.locator('.bb-loading-retry').count(),0,'Restoration is still in progress');
          await page.evaluate(()=>window.restoreTest());
          await page.waitForSelector('.sim-question');
          assert.equal(await page.locator('.bb-loading-retry').count(),0, 'No reload action for an active simulation');
        }
        console.log('Abort and retry',file,script,'OK');
        await page.close();
      }
    }
    await context.close();
  }
} finally { await browser.close(); }
