import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '..');
const prefix = '/bio-barrons-umf/';
const types = {'.html':'text/html','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.json':'application/json'};
const server = http.createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, path.slice(prefix.length) || 'index.html');
    if (!path.startsWith(prefix) || !file.startsWith(root + sep)) throw new Error('Not found');
    res.writeHead(200, {'Content-Type': types[extname(file)] || 'application/octet-stream'});
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}${prefix}`;
const browser = await chromium.launch({headless:true});
const output = process.env.BB_REDESIGN_OUTPUT || process.env.BB_PILOT_OUTPUT;
if (output) await mkdir(output, {recursive:true});
try {
  const context = await browser.newContext({viewport:{width:1440,height:900}, serviceWorkers:'block', reducedMotion:'reduce'});
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base);
  assert.equal(await page.locator('.lab-topbar .lab-brand-name').textContent(), 'BioMed', 'Shared identity must use BioMed');
  const capture = async name => { if(output) await page.screenshot({path:resolve(output,name+'.png'), fullPage:false}); };
  await page.goto(base+'sistemul_nervos.html');
  await page.waitForFunction(() => document.body.dataset.bbSharedReady === 'true');
  assert.ok(await page.locator('.lab-menu-trigger').isVisible(), 'Desktop sidebar must have a visible toggle');
  const before = await page.locator('main').boundingBox();
  await page.locator('.lab-menu-trigger').click();
  assert.equal(await page.locator('#sidenav').evaluate(node => node.inert), true);
  assert.ok((await page.locator('main').boundingBox()).width > before.width, 'Hiding contents must expand reading space');
  await capture('lesson-focus');
  await page.goto(base+'sistemul_nervos.html#sistem-nervos-periferic');
  assert.equal(await page.locator('.lab-menu-trigger').getAttribute('aria-expanded'), 'false', 'Section navigation preserves focus mode');
  await page.reload();
  assert.equal(await page.locator('.lab-menu-trigger').getAttribute('aria-expanded'), 'true', 'Desktop contents open on a fresh visit');
  await page.locator('.pilot-subtopics:not([hidden]) button').first().click();
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H2');
  await page.locator('.bb-settings-toggle').click();
  await page.locator('[data-reading-size="large"]').click();
  assert.equal(await page.locator('body').getAttribute('data-reading-size'), 'large');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#bb-sidebar-settings-panel').evaluate(node=>node.hidden), true);
  await page.reload();
  assert.equal(await page.locator('body').getAttribute('data-reading-size'), 'large');
  await page.locator('.bb-settings-toggle').click();
  await page.keyboard.press('/');
  assert.equal(await page.locator('#bb-sidebar-settings-panel').evaluate(node=>node.hidden),true, 'Keyboard search must close settings');
  await page.keyboard.press('Escape');
  await page.goto(base+'sistemul_nervos.html');
  await page.locator('.bb-settings-toggle').click();
  await page.locator('[data-reading-size="normal"]').click();
  await page.keyboard.press('Escape');
  await capture('lesson-desktop');
  await page.locator('.lesson-search-trigger').click();
  await page.locator('#lesson-search-input').fill('măduva');
  await page.waitForFunction(() => document.querySelectorAll('.search-found').length > 0);
  await capture('lesson-search');
  await page.keyboard.press('Escape');
  await page.locator('.bb-settings-toggle').click();
  await capture('lesson-settings');
  await page.keyboard.press('Escape');
  await page.goto(base);
  await capture('home-desktop');
  if(output) await page.screenshot({path:resolve(output,'home-full.png'), fullPage:true});
  await page.locator('#pilot-account-toggle').click();
  await capture('home-account');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#pilot-account-toggle').evaluate(node=>node===document.activeElement),true);
  const demo = page.locator('#pilot-demo-question[data-question="rsp-121"]');
  const checkDemo = demo.locator('#pilot-demo-check');
  const feedback = demo.locator('#pilot-demo-feedback[role="status"]');
  const answer = letter => demo.locator(`.pilot-demo-option input[value="${letter}"]`);
  assert.ok(await demo.isVisible(), 'Homepage presents the respiratory quiz alongside its introduction');
  const question = await page.evaluate(() => {
    const item = window.BB_QUIZ.questions.find(q => q.id === 'rsp-121');
    return {prompt:item.prompt, labels:item.options.map(o => o.letter + '. ' + o.text)};
  });
  assert.equal(await demo.locator('#prompt').textContent(), question.prompt);
  assert.equal(await demo.getAttribute('aria-labelledby'), 'prompt');
  assert.equal(await demo.locator('fieldset').getAttribute('aria-labelledby'), 'prompt');
  assert.deepEqual(await demo.locator('label.pilot-demo-option').allTextContents(), question.labels, 'Each option includes its letter and original text');
  assert.equal(await demo.getByRole('checkbox').count(), 5);
  assert.ok(await checkDemo.isDisabled(), 'Empty submissions are disabled');
  await answer('A').press('Space');
  assert.ok(await checkDemo.isEnabled());
  await page.keyboard.press('Tab');
  assert.ok(await answer('B').evaluate(node => node === document.activeElement), 'Keyboard order follows the printed letters');
  await answer('E').press('Space');
  await page.keyboard.press('Tab');
  assert.ok(await checkDemo.evaluate(node => node === document.activeElement));
  await page.keyboard.press('Enter');
  assert.equal(await feedback.innerText(), 'Incorect');
  assert.equal(await demo.locator('input:disabled').count(), 5);
  for (const [letter, state, description] of [
    ['A','right','corect'], ['B','missed','răspuns corect omis'], ['E','wrong','greșit']
  ]) {
    assert.equal(await answer(letter).evaluate(node => node.parentElement.dataset.state), state);
    assert.equal(await answer(letter).getAttribute('aria-label'), question.labels['ABCDE'.indexOf(letter)] + ', ' + description);
  }
  assert.equal(await checkDemo.innerText(), 'Reîncearcă');
  await checkDemo.press('Enter');
  assert.equal(await feedback.textContent(), '');
  assert.equal(await demo.locator('input:is(:checked,:disabled,[aria-label]), .pilot-demo-option[data-state]').count(), 0, 'Retry clears answers and accessible review annotations');
  assert.ok(await answer('A').evaluate(node => node === document.activeElement), 'Retry restores focus to the first option');
  assert.equal(await checkDemo.innerText(), 'Verifică');
  assert.ok(await checkDemo.isDisabled());
  for (const letter of 'ABCD') await answer(letter).press('Space');
  await checkDemo.click();
  assert.equal(await feedback.innerText(), 'Corect');
  assert.equal(await demo.locator('[data-state="right"]').count(), 4);
  assert.deepEqual(await page.evaluate(() => ['bb.quiz.sistemul-respirator.v1','bb.quiz.sistem-nervos.v1'].map(key => localStorage.getItem(key))), [null,null], 'Demo must not change quiz progress');
  await page.locator('#lab-bento').scrollIntoViewIfNeeded();
  await capture('catalog-desktop');
  const plate = demo.locator('a#plate');
  assert.equal(await plate.getAttribute('href'), 'sistemul_respirator.html#anatomie');
  assert.match(await plate.getAttribute('aria-label'), /Sistemul respirator/i);
  assert.deepEqual(await plate.locator('img').evaluate(img => [img.naturalWidth, img.naturalHeight]), [1934,1333]);
  await plate.press('Enter');
  await page.waitForURL(base + 'sistemul_respirator.html#anatomie');
  await page.waitForSelector('#page-anatomie.active figure[data-source-figure="17.1"]');
  await page.goBack();
  assert.ok(await demo.isVisible(), 'Back returns to the homepage demo');
  await page.goto(base+'index.html?design=member');
  await page.locator('#pilot-account-toggle').click();
  await capture('home-account-member');
  await page.keyboard.press('Escape');
  for (const width of [390,768,1024,1280]) {
    await page.setViewportSize({width,height:844});
    for (const file of ['index.html','sistemul_nervos.html']) {
      await page.goto(base+file);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1), file+' horizontal overflow at '+width);
      if(width===390) await capture(file==='index.html'?'home-mobile':'lesson-mobile');
    }
  }
  await page.setViewportSize({width:390,height:844});
  await page.locator('.lab-menu-trigger').click();
  await capture('lesson-mobile-drawer');
  await page.keyboard.press('Shift+Tab');
  assert.ok(await page.locator('#sidenav').evaluate(node=>node.contains(document.activeElement) && document.activeElement.getClientRects().length>0), 'Drawer traps focus on visible items');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('main').evaluate(node=>node.inert),false);
  await page.goto(base);
  await page.locator('#pilot-account-toggle').click();
  await capture('home-account-mobile');
  assert.ok(await page.locator('#pilot-account-panel').evaluate(node => node.getBoundingClientRect().left>=0 && node.getBoundingClientRect().right<=innerWidth));
  await page.keyboard.press('Escape');
  // Exercise every public surface, including both legacy chapter controllers and both quiz players.
  const files = ['index.html','testare.html','introducere_anatomie_fiziologie.html',
    'celula_si_fiziologia_celulara.html','oasele_si_articulatiile.html','tesutul_muscular.html',
    'tesutul_nervos.html','sistemul_nervos.html','organele_de_simt.html','sistemul_renal_complet.html',
    'sistemul_reproducator_masculin.html','sistemul_reproducator_feminin.html',
    'grile_sistemul_nervos.html','grile_organele_de_simt.html',
    'grile_introducere_anatomie_fiziologie.html','grile_sistemul_urinar.html',
    'grile_sistemul_reproducator_masculin.html','grile_sistemul_reproducator_feminin.html'];
  for (const width of [1440,390]) {
    await page.setViewportSize({width,height:900});
    for (const file of files) {
      await page.goto(base+file);
      const reader = !['index.html','testare.html'].includes(file);
      if(reader) await page.waitForFunction(()=>document.body.dataset.bbSharedReady==='true');
      await page.evaluate(()=>document.fonts.ready);
      assert.equal(await page.locator('.lab-topbar .lab-brand-name').textContent(),'BioMed',file+' brand');
      assert.equal(await page.locator('.bm-primary-nav a').count(),2,file+' primary navigation');
      assert.ok(await page.locator('.lab-topbar .lab-brand').evaluate(n=>Boolean(n.compareDocumentPosition(document.querySelector('.bm-primary-nav')) & Node.DOCUMENT_POSITION_FOLLOWING)),file+' keyboard navigation order');
      assert.equal(await page.locator('.bm-primary-nav a[aria-current]').textContent(),file.startsWith('grile_')||file==='testare.html'?'Testare':'Lecții');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),file+' overflow '+width);
      if (width >= 1000) {
        const navRect=await page.locator('.bm-primary-nav').boundingBox();
        const actionsRect=await page.locator('.lab-topbar-actions').boundingBox();
        const brandRect=await page.locator('.lab-topbar .lab-brand').boundingBox();
        const separate=(a,b)=>a.x+a.width<=b.x+1||b.x+b.width<=a.x+1||a.y+a.height<=b.y+1||b.y+b.height<=a.y+1;
        assert.ok(separate(navRect,actionsRect),file+' navigation overlaps actions');
        assert.ok(separate(brandRect,navRect),file+' logo overlaps navigation');
        if(file==='index.html') assert.ok(await page.locator('.lab-topbar-actions #bb-notes-toggle').isVisible(),'Desktop homepage notes stay in the topbar');
        for(const link of await page.locator('.bm-primary-nav a').all()) {
          assert.ok(await link.evaluate(n=>{const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),file+' navigation link is covered');
        }
      } else {
        assert.equal(await page.locator('.bm-primary-nav').isVisible(),false);
        await page.locator('#menu-toggle').click();
        assert.equal(await page.locator('#mobile-menu .bb-header-links a').count(),5);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#menu-toggle').getAttribute('aria-expanded'),'false');
      }
      assert.equal(await page.locator('#pilot-account-toggle').count(),1,file+' shared account scope');
      await capture(file.replace('.html','')+'-'+width);
      if(!reader) continue;
      const menu=page.locator('.lab-menu-trigger');
      if(width===1440){
        const reading=await page.locator('main').boundingBox();
        await menu.click();
        assert.equal(await page.locator('#sidenav').evaluate(n=>n.inert),true,file+' collapsed sidebar');
        assert.ok((await page.locator('main').boundingBox()).width>reading.width,file+' expanded reading');
        await capture(file.replace('.html','')+'-focus');
        await menu.click();
      }else{
        await menu.click();
        await page.keyboard.press('Shift+Tab');
        assert.ok(await page.locator('#sidenav').evaluate(n=>n.contains(document.activeElement)),file+' focus trap');
        await capture(file.replace('.html','')+'-drawer');
        await page.keyboard.press('Escape');
        assert.equal(await menu.evaluate(n=>n===document.activeElement),true,file+' drawer return focus');
      }
      if (width < 1000) {
        await page.locator('#menu-toggle').click();
        await page.locator('#mobile-menu').getByRole('button',{name:'Setări de lectură',exact:true}).click();
      } else await page.locator('.bb-settings-toggle').click();
      const settings = page.locator('#bb-sidebar-settings-panel');
      assert.ok(await settings.isVisible(),file+' settings');
      await settings.locator('[data-reading-size="large"]:visible').click();
      await capture(file.replace('.html','')+'-settings-'+width);
      await settings.locator('[data-reading-size="normal"]:visible').click();
      await page.keyboard.press('/');
      assert.equal(await page.locator('#bb-sidebar-settings-panel').evaluate(n=>n.hidden),true,file+' search/settings exclusion');
      assert.ok(await page.locator('#lesson-search-input').isVisible(),file+' search');
      if(width===390) {
        assert.equal(await page.locator('.lab-topbar .lab-brand').isVisible(),false,file+' covered brand must leave tab order');
        assert.equal(await page.locator('.bb-settings-toggle').isVisible(),false,file+' covered settings must leave tab order');
      }
      await capture(file.replace('.html','')+'-search-'+width);
      await page.keyboard.press('Escape');
      if(file==='sistemul_renal_complet.html'||file==='sistemul_reproducator_masculin.html'){
        if(width===390) await menu.click();
        await page.locator('#sidenav > a[href^="#"], #sidenav > .nav-group > a[href^="#"]').nth(1).click();
        await page.waitForFunction(()=>document.querySelector('#sub-nav')?.children.length>0 && document.querySelector('#sub-nav').previousElementSibling?.classList.contains('active'));
        assert.equal(await page.locator('.pilot-subtopics').count(),0,file+' duplicated legacy contents');
        assert.ok(await page.locator('#sub-nav').evaluate(n=>n.previousElementSibling?.classList.contains('active')),file+' legacy subtopics placement');
      }
    }
  }
  const touchContext=await browser.newContext({viewport:{width:320,height:800},hasTouch:true,isMobile:true,serviceWorkers:'block',reducedMotion:'reduce'});
  const touch=await touchContext.newPage();
  for(const file of files){
    await touch.goto(base+file);
    if(!['index.html','testare.html'].includes(file)) await touch.waitForFunction(()=>document.body.dataset.bbSharedReady==='true');
    assert.ok(await touch.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),file+' touch overflow');
    await touch.locator('#menu-toggle').click();
    for(const link of await touch.locator('#mobile-menu .bb-header-links a').all()) {
      assert.ok(await link.evaluate(n=>{const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),file+' touch navigation is covered');
    }
    await touch.keyboard.press('Escape');
  }
  await touchContext.close();
  assert.deepEqual(errors,[]);
  console.log('BioMed rollout: desktop focus mode, subsection navigation, reading preferences, account menu, quiz demo and responsive layout passed.');
} finally { await browser.close(); await new Promise(done=>server.close(done)); }
