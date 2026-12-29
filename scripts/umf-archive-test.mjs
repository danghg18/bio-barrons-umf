import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
const root=resolve(import.meta.dirname,'..'),prefix='/bio-barrons-umf/';
const server=http.createServer(async(req,res)=>{try{const pathname=new URL(req.url,'http://local').pathname;if(!pathname.startsWith(prefix))throw Error();const file=resolve(root,pathname.slice(prefix.length)||'index.html');if(!file.startsWith(root+'/'))throw Error();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'})[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}${prefix}`;
const browser=await chromium.launch();
try {
  if(process.env.BB_ARCHIVE_OUTPUT) await mkdir(process.env.BB_ARCHIVE_OUTPUT,{recursive:true});
  const keys=JSON.parse(await readFile(resolve(root,'tests/umf-archive-keys.json'),'utf8'));
  const ctx=await browser.newContext({serviceWorkers:'block',reducedMotion:'reduce'});
  const page=await ctx.newPage(), errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(15000);
  await page.goto(base+'testare.html#archive');
  await page.evaluate(()=>BBAuth.ready);
  const papers=await page.evaluate(()=>BBSimulationCore.archive);
  assert.equal(papers.length,22);
  assert.equal(new Set(papers.map(p=>p.storageKey)).size,18);
  assert.equal(await page.locator('#archive-error').count(),1);
  assert.equal(await page.locator('[data-simulation] button').count(),22);
  assert.equal(await page.locator('#archive select').count(),0);
  assert.equal(await page.locator('#archive-title').textContent(),'Subiecte din anii trecuți');
  assert.equal(papers.filter(p=>p.kind==='Admitere').length,8);
  assert.equal(new Set(papers.map(p=>p.id)).size,papers.length);
  for (const paper of papers) {
    const [year,month,code]=paper.id.split('-');
    const type=month==='7'?'admitere':'simulare';
    const spec=code==='g'?'generala':'dentara';
    assert.equal(paper.pdf.split('/').pop(),type+'-cluj-napoca-medicina-'+spec+'-'+year+'-'+month+'-biologie-barrons-GinaMed.pdf');
    assert.equal(paper.count,year==='2023'?25:35);
    assert.equal(paper.kind,({'3':'Presimulare','5':'Simulare','7':'Admitere'})[month]);
    const label=page.locator('[data-simulation="'+paper.id+'"] .archive-start');
    assert.equal((await label.textContent()).replace(/\s+/g,' ').trim(),paper.specialty+' '+paper.count+' de grile');
    assert.equal(await label.locator('svg').count(),0);
    const bank=JSON.parse(await readFile(resolve(root,paper.bankUrl),'utf8'));
    assert.equal(bank.storageKey,paper.storageKey);
    assert.deepEqual(bank.questions.map(q=>q.correct.join('')),keys[paper.storageKey]);
    for (const [i,q] of bank.questions.entries()) {
      assert.equal(q.number,i+1);
      assert.ok(q.pdfPage>=2 && q.pdfPage<=8);
      assert.equal(q.options.map(o=>o.letter).join(''),'ABCDE');
      for (const option of q.options) {
        assert.match(option.why,/^.{18,} Sursa: [^0-9].+\.$/u);
        assert.doesNotMatch(option.text,/urmează baremul|ginamed|Pagina \d+ din/i);
      }
    }
    const check=await page.evaluate(({bank,id})=>{
      const run=BBSimulationCore.createArchive(id,bank,500,'test');
      run.answers=run.questions.map(q=>q.correct);
      return [run.questions.length,run.deadline,run.startedAt,BBSimulationCore.result(run).grade];
    },{bank,id:paper.id});
    assert.deepEqual(check,[paper.count,null,500,10]);
  }
  async function layouts(state) {
    for(const width of [1440,840,560,390,320]) {
      await page.setViewportSize({width,height:940});
      await page.evaluate(()=>document.fonts.ready);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),state+' overflow '+width);
      if (state==='graded') {
        const grade=page.locator('.archive-grade:visible');
        const count=page.locator('[data-simulation="2023-5-g"] .archive-count');
        const left=await count.boundingBox(),right=await grade.boundingBox();
        assert.ok(left.x+left.width<=right.x,'Grade is on the right at '+width);
        assert.equal(await count.evaluate(el=>getComputedStyle(el).color),'rgb(104, 104, 104)');
        assert.equal(await grade.locator('strong').evaluate(el=>getComputedStyle(el).color),'rgb(17, 100, 63)');
        assert.ok(await grade.locator('strong').evaluate(el=>Number(getComputedStyle(el).fontWeight)>=700));
      }
      if (process.env.BB_ARCHIVE_OUTPUT) {
        const path=resolve(process.env.BB_ARCHIVE_OUTPUT,state+'-'+width+'.png');
        if(state==='active'||state==='review') await page.screenshot({path});
        else await page.locator('#archive').screenshot({path});
      }
    }
  }
  await layouts('archive');
  await page.locator('#archive-tab-2023').click();
  assert.equal(await page.evaluate(()=>BBSimulationStore.list().length),0);
  const row=page.locator('[data-simulation="2023-5-g"]');
  async function openPaper() {
    await row.locator('button').click();
    await page.waitForURL(/simulare\.html\?test=/);
    await page.waitForSelector('#intrebarea-1');
    return new URL(page.url()).searchParams.get('test');
  }
  async function finish() {
    await page.locator('#sim-submit').click();
    await page.locator('#sim-confirm-submit').click();
    await page.waitForSelector('#sim-result:not([hidden])');
  }
  const id=await openPaper();
  assert.equal(await page.locator('.sim-map a').count(),25);
  assert.equal(await page.locator('#sim-pagination a').count(),3);
  assert.equal(await page.locator('.sim-explanation').count(),0);
  await page.waitForFunction(()=>/^Timp /.test(document.querySelector('#sim-timer').textContent) && document.querySelector('#sim-timer').textContent!=='Timp 0:00');
  const start=await page.evaluate(()=>BBSimulationStore.list()[0].startedAt);
  await layouts('active');
  await page.locator('.sim-map a').last().click();
  await page.waitForSelector('#intrebarea-25');
  for(const letter of keys['2023-5-g'][24]) await page.locator('#intrebarea-25 input[value="'+letter+'"]').check();
  await page.waitForFunction(()=>BBSimulationStore.list()[0].answers[24].length===2);
  await page.reload();await page.waitForSelector('#intrebarea-25');
  assert.equal(await page.locator('#intrebarea-25 input:checked').count(),2);
  assert.equal(await page.evaluate(()=>BBSimulationStore.list()[0].startedAt),start);
  await finish();
  assert.match(await page.locator('.sim-grade').innerText(),/0,40/);
  assert.equal(await page.locator('.bb-answer-reference').count(),25);
  assert.match(await page.locator('.sim-source').last().getAttribute('href'),/generala-2023-5-.*\.pdf#page=\d/);
  await layouts('review');
  await page.locator('.sim-page-heading a').click();
  await row.locator('a').waitFor();
  assert.equal(await row.locator('a').textContent(),'Nota 0,40');
  assert.equal(await page.locator('.archive-grade:visible').count(),1);
  await layouts('graded');
  const repeat=await openPaper();
  assert.notEqual(repeat,id);
  await page.locator('.sim-page-heading a').click();
  await row.locator('a').waitFor();
  assert.match(await row.locator('button').getAttribute('aria-label'),/^Continuă/);
  assert.doesNotMatch(await row.innerText(),/Începe|Continuă|Refă/);
  await row.locator('a').click();
  await page.locator('#sim-repeat').click();
  await page.waitForURL(url=>url.searchParams.get('test')===repeat);
  await page.waitForSelector('#intrebarea-1');
  await finish();
  await page.locator('.sim-page-heading a').click();
  await row.locator('a').waitFor();
  assert.equal(await row.locator('a').textContent(),'Nota 0,00');
  assert.equal(await page.locator('.sim-history-row').count(),2);
  assert.equal(await page.evaluate(id=>BBSimulationStore.get(id).result.grade,id),0.4);
  // Two identical 2023 admission papers and the simulation must retain independent attempts.
  const admission=page.locator('[data-simulation="2023-7-d"]');
  // Emulate an older saved edition. Refresh only matching explanations in the review.
  const admissionPath='**/assets/data/umf/2023-7-g.json';
  await page.route(admissionPath,async route=>{
    const response=await route.fetch(), bank=await response.json();
    bank.questions[20].options[0].why='Explicație veche.';
    bank.questions[21].prompt+=' (alt enunț)';
    bank.questions[21].options[0].why='Explicație din altă ediție.';
    await route.fulfill({response,json:bank});
  },{times:1});
  await admission.locator('button').click();
  await page.waitForSelector('#intrebarea-1');
  assert.equal(await page.locator('.sim-page-heading h1').textContent(),'Admitere · Biologie');
  assert.equal(await page.locator('#sim-map a').count(),25);
  assert.equal(await page.evaluate(()=>BBSimulationStore.list()[0].deadline),null);
  for (const l of keys['2023-7-g'][0]) await page.locator('#intrebarea-1 input[value="'+l+'"]').check();
  await finish();
  assert.match(await page.locator('.sim-source').first().getAttribute('href'),/admitere-cluj-napoca-medicina-dentara-2023-7-.*pdf#page=2/);
  await page.locator('#sim-map a').nth(20).click();
  await page.locator('#intrebarea-21 .sim-explanation p').first().filter({hasText:'oase wormiene'}).waitFor();
  assert.equal(await page.locator('#intrebarea-22 .sim-explanation p').first().textContent(),'Explicație din altă ediție.');
  assert.equal(await page.evaluate(()=>BBSimulationStore.list()[0].questions[20].options[0].why),'Explicație veche.');
  await page.locator('.sim-page-heading a').click();
  await admission.locator('a').waitFor();
  assert.equal(await admission.locator('a').textContent(),'Nota 0,40');
  assert.equal(await row.locator('a').textContent(),'Nota 0,00');
  assert.equal(await page.locator('[data-simulation="2023-7-g"] .archive-grade').isVisible(),false);
  assert.match(await page.locator('.sim-history-row').first().textContent(),/Admitere · Iulie 2023 · Medicină dentară/);
  // The study sheet is read-only. Its practice test has an independent history.
  const recap=page.locator('#recapitulare');
  const bank=JSON.parse(await readFile(resolve(root,'assets/data/umf/recap-simulari.json'),'utf8'));
  assert.equal(bank.questions.length,34);
  assert.equal(new Set(bank.questions.map(q=>q.id)).size,34);
  async function checkRecapLayout(name) {
    for (const width of [1440,930,768,390,320]) {
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+' overflow '+width);
      if (process.env.BB_ARCHIVE_OUTPUT) await recap.screenshot({path:resolve(process.env.BB_ARCHIVE_OUTPUT,name+'-'+width+'.png')});
    }
  }
  await checkRecapLayout('recap');
  await recap.locator('#recap-toggle').click();
  await recap.locator('#recap-question li').first().waitFor();
  await checkRecapLayout('recap-reader');
  for (const [i,q] of bank.questions.entries()) {
    const paper=papers.find(p=>p.id===q.sourceKey);
    assert.ok(['Simulare','Presimulare'].includes(paper.kind));
    const original=JSON.parse(await readFile(resolve(root,paper.bankUrl),'utf8')).questions[q.sourceNumber-1];
    assert.deepEqual(q,{...original,number:i+1,sourceKey:paper.id,sourceNumber:original.number});
    assert.equal(q.correct.join(''),keys[paper.storageKey][q.sourceNumber-1]);
    await recap.locator('#recap-picker').selectOption(String(i));
    assert.equal(await recap.locator('#recap-question h3').textContent(),original.prompt);
    assert.deepEqual(await recap.locator('#recap-question li p').allTextContents(),original.options.map(o=>o.why));
    assert.equal(await recap.locator('#recap-question .bb-answer-reference').count(),5);
    assert.equal(await recap.locator('#recap-question .recap-links a').first().getAttribute('href'),paper.pdf+'#page='+q.pdfPage);
  }
  assert.equal(await page.evaluate(()=>BBSimulationStore.list().length),3);
  assert.equal(await recap.locator('#recap-next').isDisabled(),true);
  await recap.locator('#recap-prev').click();
  assert.equal(await recap.locator('#recap-picker').inputValue(),'32');
  await recap.locator('#recap-toggle').click();
  await recap.locator('#recap-start').click();
  await page.waitForSelector('#intrebarea-1');
  const recapId=new URL(page.url()).searchParams.get('test');
  assert.equal(await page.locator('#sim-map a').count(),34);
  assert.equal(await page.evaluate(id=>BBSimulationStore.get(id).deadline,recapId),null);
  for(const l of bank.questions[0].correct)await page.locator('#intrebarea-1 input[value="'+l+'"]').check();
  await page.waitForFunction(([id,n])=>BBSimulationStore.get(id).answers[0].length===n,[recapId,bank.questions[0].correct.length]);
  await page.reload();await page.waitForSelector('#intrebarea-1');
  assert.equal(await page.locator('#intrebarea-1 input:checked').count(),bank.questions[0].correct.length);
  await finish();
  assert.match(await page.locator('.sim-source').first().getAttribute('href'),/simulare-.*2023-5-.*pdf#page=4/);
  await page.locator('.sim-page-heading a').click();
  await recap.locator('.archive-grade').waitFor();
  assert.equal(new URL(page.url()).hash,'#recapitulare');
  assert.equal(await recap.locator('.archive-grade').textContent(),'Nota 0,29');
  assert.match(await page.locator('.sim-history-row').first().innerText(),/Recapitulare · Simulări/);
  assert.equal(await row.locator('a').textContent(),'Nota 0,00');
  await checkRecapLayout('recap-grade');
  await page.evaluate(()=>{BBUserStorage.activate('alice');BBUserStorage.activate('bob');});
  assert.equal(await page.locator('.archive-grade:visible').count(),0);
  // The old grade and a second tab must not produce an extra draft.
  await page.goto(base+'nou/testare.html#an-2026');
  await page.evaluate(()=>BBAuth.ready);
  const fromNested=await page.evaluate(async()=>{
    const start=()=>BBSimulationUI.startArchive('2026-3-g',BBUserStorage.owner());
    const [a,b]=await Promise.all([start(),start()]);
    return [a.id,b.id,a.questions.length];
  });
  assert.equal(fromNested[0],fromNested[1]);
  assert.equal(fromNested[2],35);
  await page.locator('[data-simulation="2026-3-g"] button').click();
  await page.waitForURL(/nou\/simulare\.html\?test=/);
  await page.waitForSelector('#intrebarea-1');
  assert.equal(new URL(page.url()).searchParams.get('test'),fromNested[0]);
  await ctx.close();
  const offline=await browser.newContext(), p=await offline.newPage();
  await p.goto(base+'testare.html#archive');
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await offline.setOffline(true);
  await p.locator('[data-simulation="2026-5-d"] button').click();
  await p.waitForSelector('#intrebarea-1');
  assert.equal(await p.locator('.sim-map a').count(),35);
  await p.reload();await p.waitForSelector('#intrebarea-1');
  await p.locator('.sim-page-heading a').click();
  await p.locator('[data-simulation="2026-7-g"] button').click();
  await p.waitForSelector('#intrebarea-1');
  assert.equal(await p.locator('.sim-page-heading h1').textContent(),'Admitere · Biologie');
  assert.equal(await p.locator('.sim-map a').count(),35);
  await p.locator('.sim-page-heading a').click();
  await p.locator('#recap-toggle').click();
  await p.locator('#recap-question .bb-answer-reference').first().waitFor();
  await p.locator('#recap-start').click();
  await p.waitForSelector('#intrebarea-1');
  assert.equal(await p.locator('#sim-map a').count(),34);
  await offline.close();
  assert.deepEqual(errors,[]);
  console.log('PASS 22 papers, 34-question review and timed practice, source and key integrity, elapsed time, last question, resume, retake, grade, history, account isolation and offline access.');
} finally {await browser.close();await new Promise(done=>server.close(done));}
