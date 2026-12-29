import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
const root=resolve(import.meta.dirname,'..'),prefix='/bio-barrons-umf/';
const server=http.createServer(async(req,res)=>{try{const path=new URL(req.url,'http://local').pathname;if(!path.startsWith(prefix))throw Error();const file=resolve(root,path.slice(prefix.length)||'index.html');if(!file.startsWith(root+'/'))throw Error();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webp':'image/webp'})[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}${prefix}`;
const browser=await chromium.launch();
const output=process.env.BB_UI_OUTPUT;if(output)await mkdir(output,{recursive:true});
const capture=async(page,name)=>{if(output){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:resolve(output,name+'.png')});}};
async function localContext(options={}) {
 const context=await browser.newContext({serviceWorkers:'block',...options});
 await context.addInitScript({path:resolve(root,'tests/supabase-mock.js')});
 await context.route('https://**/*',route=>route.abort('blockedbyclient'));
 return context;
}
try{
 const context=await localContext({viewport:{width:390,height:844},reducedMotion:'reduce'});const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const ready=()=>page.waitForFunction(()=>document.body.dataset.analyticsReady==='true');
 await page.goto(base+'testare.html');await ready();
 assert.equal(await page.locator('.testing-chapter-row:visible').count(),18,'Show all 18 quiz sets without a catalog filter');
 assert.equal(await page.getByRole('group',{name:'Capitole afișate',exact:true}).count(),0);
 assert.equal(await page.locator('[data-catalog-filter],#filter,#rhythm,#config-summary,.testing-hero').count(),0);
 assert.equal(await page.locator('#catalog .testing-category').count(),7);
 assert.equal(await page.locator('#catalog .testing-chapter-row:visible').count(),17);
 assert.equal(await page.locator('#collections #testing-quiz-1000').innerText(),'Grile asociative');
 assert.equal(await page.locator('#testing-preview-summary strong').innerText(),'0');
 await page.keyboard.press('Tab');
 assert.equal(await page.locator('.lab-skip').evaluate(el=>el===document.activeElement),true);
 await page.keyboard.press('Enter');
 assert.equal(new URL(page.url()).hash,'#lab-testing-catalog');
 assert.ok(await page.locator('#lab-testing-catalog').evaluate(node=>{const box=node.getBoundingClientRect();return box.top>=0&&box.top<innerHeight;}),'The skip link leads straight to the catalog');
 assert.equal(await page.locator('.testing-chapter-row[data-stage="new"]').count(),18);
 assert.match(await page.locator('#testing-stats-1').getAttribute('aria-label'),/0 din 60 verificate/);
 assert.equal(await page.locator('#testing-stats-18').getAttribute('href'),'statistici.html?capitol=18');
 await page.locator('#testing-stats-18').click();
 await ready();
 assert.equal(await page.locator('#analytics-chapter').inputValue(),'18');
 await page.goBack();
 await ready();
 await page.waitForFunction(()=>document.activeElement.id==='testing-stats-18');
 for(const chapter of [18,17]) {
  const add=page.locator(`[data-add="${chapter}"]`);
  await add.click();
  assert.equal(await add.getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator(`[name="simulation-chapter"][value="${chapter}"]`).isChecked(),true);
 }
 assert.equal(await page.locator('#tokens i[data-chapter]').count(),35);
 await page.locator('#quick-test').click();
 assert.equal(new URL(page.url()).hash,'#simulation-builder');
 assert.equal(await page.locator('#sim-chapter-list input:checked').count(),2);
 const parts=await page.locator('[data-allocation]').evaluateAll(nodes=>nodes.map(el=>+el.dataset.count));
 assert.equal(parts.reduce((sum,n)=>sum+n,0),35);
 for(const chapter of [18,17]) {
  const allocated=Number(await page.locator(`[data-allocation="${chapter}"]`).getAttribute('data-count'));
  assert.ok(allocated>0);
  assert.equal(await page.locator(`#tokens i[data-chapter="${chapter}"]`).count(),allocated);
 }
 await page.locator('.shortcuts a[href="#archive"]').click();
 assert.equal(new URL(page.url()).hash,'#archive');
 const archive=page.locator('#archive');
 assert.deepEqual(await archive.getByRole('tab').allTextContents(),['2026','2025','2024','2023']);
 assert.equal(await archive.locator('[data-simulation]').count(),22);
 await archive.getByRole('tab',{name:'2026'}).focus();
 await page.keyboard.press('ArrowRight');
 assert.equal(new URL(page.url()).hash,'#an-2025');
 assert.equal(await archive.getByRole('tab',{selected:true}).textContent(),'2025');
 assert.equal(await archive.getByRole('tabpanel').count(),1);
 assert.deepEqual(await archive.getByRole('tabpanel').locator('h3').allTextContents(),['Admitere Iulie 2025','Simulare Mai 2025','Presimulare Martie 2025']);
 assert.deepEqual(await archive.getByRole('tabpanel').locator('ul').first().locator('.archive-name').allTextContents(),['Medicină generală','Medicină dentară']);
 assert.deepEqual(await archive.getByRole('tabpanel').locator('.archive-month').evaluateAll(months=>months.map(month=>{
  const [left,right]=Array.from(month.querySelectorAll('li'),item=>item.getBoundingClientRect());
  return !month.querySelector('.archive-flower')?.getClientRects().length && left.width>0 && right.width>0 &&
   left.right<=right.left && right.right<=innerWidth && Math.abs(left.top-right.top)<1;
 })),[true,true,true],'On mobile all 2025 sessions show the specialties side by side without flowers');
 assert.equal(await page.locator('#testing-preview-summary strong').innerText(),'0','Selection and archive browsing must not create progress');
 await page.goto(base+'statistici.html');await ready();
 assert.equal(await page.locator('#analytics-onboarding').isVisible(),true);
 assert.equal(await page.getByRole('link',{name:'Rezolvă prima grilă',exact:true}).isVisible(),true);
 await capture(page,'analytics-empty-390');
 await page.goto(base+'grile_sistemul_nervos.html#grila-51');await page.waitForFunction(()=>document.body.dataset.bbSharedReady==='true');
 await page.locator('input[type="checkbox"]:visible').first().check();await page.getByRole('button',{name:'Verifică răspunsul',exact:true}).first().click();await page.waitForFunction(()=>document.querySelector('main').innerText.includes('Combinația corectă este'));
 await page.goto(base+'statistici.html?capitol=11');await ready();assert.equal(await page.locator('[data-metric="attempts"]').innerText(),'1');
 assert.ok((await page.locator('#analytics-next-step a').first().boundingBox()).y<844,'Review action comes before charts');
 assert.match(await page.locator('#analytics-next-step a').first().getAttribute('href'),/grile_sistemul_nervos.html(?:#grila-\d+)?$/,'Finish the initial run before correction practice');
 await page.getByRole('tab',{name:'Greșeli',exact:true}).click();assert.equal(await page.locator('#analytics-period').isVisible(),false,'Current mistakes are independent from the historical period filter');await page.getByRole('tab',{name:'Rezumat',exact:true}).click();
 await page.locator('#analytics-chapter').selectOption('3');await ready();assert.equal(await page.locator('#analytics-onboarding').isVisible(),true);assert.match(await page.locator('#analytics-onboarding a').first().getAttribute('href'),/grile_celula.html/);
 await page.locator('#analytics-chapter').selectOption('all');await ready();assert.equal(await page.locator('#analytics-onboarding').isVisible(),false);
 for(const file of ['sistemul_nervos.html','sistemul_renal_complet.html','sistemul_reproducator_masculin.html','oasele_si_articulatiile.html']){
  await page.goto(base+file);await page.waitForFunction(()=>document.body.dataset.bbSharedReady==='true');
  const practice=page.locator('.bb-practice-lesson');assert.equal(await practice.count(),1);
  if(await practice.count()){const href=await practice.getAttribute('href');assert.equal((await page.request.get(base+href)).status(),200);}
  await page.waitForSelector('#bb-notes-toggle');assert.equal(await page.locator('#bb-notes-toggle').evaluate(e=>getComputedStyle(e).position),'static');
  await page.locator('#bb-notes-toggle').click();assert.equal(await page.locator('#bb-notes-panel').isVisible(),true);await page.keyboard.press('Escape');
  assert.equal(await page.locator('#bb-notes-toggle').evaluate(e=>e===document.activeElement),true);
  if(file==='sistemul_nervos.html'&&output){await page.locator('.bb-lesson-completion').scrollIntoViewIfNeeded();await capture(page,'lesson-completion-390');await page.setViewportSize({width:1440,height:900});await page.locator('.bb-lesson-completion').scrollIntoViewIfNeeded();await capture(page,'lesson-completion-1440');await page.setViewportSize({width:390,height:844});}
 }
 await page.goto(base+'index.html');await page.waitForSelector('.pilot-demo-option');assert.ok((await page.locator('.pilot-demo-option').first().boundingBox()).height>=44);assert.ok((await page.locator('#pilot-demo-check').boundingBox()).height>=44);
 for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:900});for(const file of ['index.html','testare.html','statistici.html','sistemul_nervos.html']){await page.goto(base+file);if(['testare.html','statistici.html'].includes(file))await ready();else await page.waitForSelector(file==='index.html'?'.pilot-hero .pilot-demo':'#bb-notes-toggle',{state:'attached'});if(file==='sistemul_nervos.html'&&!await page.locator('#bb-notes-toggle').isVisible()){await page.locator('#menu-toggle').click();await page.locator('#mobile-menu').getByRole('button',{name:'Deschide notițele',exact:true}).click();await page.waitForSelector('#bb-notes-panel[open]');await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('#bb-notes-panel').open);assert.equal(await page.locator('#menu-toggle').evaluate(n=>n===document.activeElement),true,'Tablet notes return to the visible menu');}await page.evaluate(()=>document.fonts.ready);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${file} overflow at ${width}`);if(output&&[1440,390].includes(width))await page.screenshot({path:resolve(output,`${file}-${width}.png`)});}}
 const historicalContext=await localContext();const historical=await historicalContext.newPage();
 await historical.goto(base+'statistici.html');await historical.waitForFunction(()=>document.body.dataset.analyticsReady==='true');
 await historical.evaluate(async()=>{
  const q=BB_QUIZ_INDEX[0],a=BBQuizAnalytics;await a.recordAttempt({storageKey:q.storageKey,questionId:q.questions[0].id,attemptId:a.newAttemptId(),correct:true,selected:q.questions[0].correct});
  await new Promise((resolve,reject)=>{const request=indexedDB.open('bb.quiz.analytics.v1',2);request.onerror=()=>reject(request.error);request.onsuccess=()=>{const db=request.result,tx=db.transaction('attempts','readwrite'),store=tx.objectStore('attempts');store.getAll().onsuccess=event=>{for(const attempt of event.target.result){const date=new Date();date.setDate(date.getDate()-45);attempt.at=date.toISOString();BBUserStorage.set('bb.analytics.v1:attempt:'+attempt.id,{version:1,...attempt});store.put(attempt);}};tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};});
 });
 await historical.goto(base+'statistici.html?perioada=30');await historical.waitForFunction(()=>document.body.dataset.analyticsReady==='true');
 assert.equal(await historical.locator('#analytics-onboarding').isVisible(),false,'Older history must not be mistaken for a new student');
 await historical.getByRole('tab',{name:'Istoric',exact:true}).click();await historical.locator('#analytics-period').selectOption('all');await historical.waitForFunction(()=>document.body.dataset.analyticsReady==='true' && new URL(location.href).searchParams.get('perioada')==='all');assert.equal(await historical.locator('[data-metric="attempts"]').textContent(),'1');
 await historicalContext.close();
 await page.setViewportSize({width:1440,height:900});await page.goto(base+'testare.html');await ready();
 assert.equal(await page.locator('#testing-preview-summary strong').innerText(),'1','Preview counts distinct verified questions');
 assert.equal(await page.locator('#testing-activity .testing-activity-strip').isVisible(),true,'The activity preview shows recorded answers');
 assert.equal(await page.locator('#testing-activity .testing-activity-day.is-active').count(),1,'The single verification appears on its actual practice day');
 assert.deepEqual(await page.locator('#testing-activity tbody td').allTextContents(),[...Array(29).fill('0'),'1'],'The real verification is on the final day');
 assert.equal(await page.locator('#testing-stats-11 .fraction').innerText(),'1 / 100');
 const preview=await page.locator('#testing-preview-summary').boundingBox(),catalog=await page.locator('#catalog').boundingBox();
 assert.ok(catalog.x>preview.x+preview.width && catalog.y<preview.y+preview.height,'Progress and catalog share the first desktop viewport');
 assert.deepEqual(errors,[]);console.log('Study flow: unfiltered chapter catalog, empty/active/chapter analytics, real review links, legacy and shared lesson practice, mobile notes and responsive widths passed.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
