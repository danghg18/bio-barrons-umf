import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
const root=resolve(import.meta.dirname,'..'),prefix='/bio-barrons-umf/';
const server=http.createServer(async(req,res)=>{
  try {
    const path=new URL(req.url,'http://localhost').pathname,file=resolve(root,path.slice(prefix.length));
    if(!path.startsWith(prefix)||!file.startsWith(root+'/'))throw Error('not found');
    res.setHeader('Content-Type',({'.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml'})[extname(file)]||'application/octet-stream');
    res.end(await readFile(file));
  }catch{res.writeHead(404);res.end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const base=process.env.BB_QUIZ_TEST_BASE_URL||`http://127.0.0.1:${server.address().port}${prefix}`;
const browser=await chromium.launch();
try {
  for(const edition of ['', 'nou/']) {
    const context=await browser.newContext({serviceWorkers:'block'});
    await context.addInitScript({path:resolve(root,'tests/supabase-mock.js')});
    await context.route('https://*.supabase.co/**',route=>route.abort());
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(base+edition+'grile_sangele.html');
    await page.evaluate(()=>BBAuth.ready);
    assert.equal((await page.evaluate(()=>BBAuth.perform('login','ana@example.test','Test-password-123!'))).ok,true);
    await page.waitForFunction(()=>BBCloudSync.getState().status==='synced');
    await page.evaluate(()=>BBQuizAnalytics.ready);
    const oldRun=await page.evaluate(async()=>{
      const quiz=BB_QUIZ,q=quiz.questions[9],run=await BBQuizAnalytics.ensureRun(quiz.storageKey);
      await BBQuizAnalytics.recordAttempt({storageKey:quiz.storageKey,questionId:q.id,selected:q.correct,correct:true,
        attemptId:'previous-device-local-attempt',runId:run.id,answerKey:q.correct,contentRevision:q.contentRevision||0});
      BBUserStorage.set(quiz.storageKey,{version:quiz.version,questions:{[q.id]:{selected:q.correct,verified:true,correct:true}}});
      // A restart performed on another device syncs history and answer state,
      // but this browser's auxiliary attempt-ID map remains device-local.
      BBUserStorage.set(quiz.storageKey+'.attempts.v1',{[q.id]:'previous-device-local-attempt'});
      const ticket=await BBQuizAnalytics.prepareRestart({storageKey:quiz.storageKey,runId:run.id,resetId:'other-device-reset'});
      BBUserStorage.set(quiz.storageKey,{version:quiz.version,questions:{}});
      await BBQuizAnalytics.finishRestart({storageKey:quiz.storageKey,resetId:ticket.id});
      document.dispatchEvent(new CustomEvent('bb:cache-change',{detail:{reason:'cloud'}}));
      return run.id;
    });
    const questions=await page.evaluate(()=>BB_QUIZ.questions.slice(0,12).map(q=>({id:q.id,number:q.number,correct:q.correct})));
    for(const q of questions) {
      await page.locator(`.quiz-question-map a[href="#grila-${q.number}"]`).click();
      const card=page.locator(`#grila-${q.number}`);
      for(const letter of q.correct)await card.locator(`input[value="${letter}"]`).check();
      await card.locator('.quiz-check').click();
      await page.waitForFunction(number=>!document.querySelector(`#grila-${number} .quiz-check`).disabled,q.number);
      assert.equal(await card.evaluate(node=>node.classList.contains('is-verified')),true,
        `Question ${q.number}: a prior traversal's attempt ID must not reject this traversal's answer`);
    }
    const report=await page.evaluate(()=>BBQuizAnalytics.getReport({days:'all'}));
    assert.equal(report.history.length,13,'Twelve fresh attempts plus the genuine old attempt are retained');
    assert.equal(report.runs.find(run=>run.id===oldRun).verified,1,'The old traversal is unchanged');
    assert.equal(report.runs.find(run=>run.isCurrent).verified,12);
    await page.reload();await page.waitForSelector('#grila-10.is-verified',{state:'attached'});
    assert.equal((await page.evaluate(()=>BBQuizAnalytics.getReport({days:'all'}))).history.length,13,'Reload creates no extra attempts');
    await page.evaluate(()=>{
      const original=BBQuizAnalytics.recordAttempt;
      let fail=true;
      BBQuizAnalytics.recordAttempt=async input=>{
        const recorded=await original(input);
        if(fail){fail=false;throw Error('Simulated interruption after commit');}
        return recorded;
      };
    });
    const next=await page.evaluate(()=>({number:BB_QUIZ.questions[12].number,id:BB_QUIZ.questions[12].id,correct:BB_QUIZ.questions[12].correct}));
    await page.locator(`.quiz-question-map a[href="#grila-${next.number}"]`).click();
    const card=page.locator(`#grila-${next.number}`);
    for(const letter of next.correct)await card.locator(`input[value="${letter}"]`).check();
    await card.locator('.quiz-check').click();
    await page.waitForFunction(number=>!document.querySelector(`#grila-${number} .quiz-check`).disabled,next.number);
    assert.equal(await card.evaluate(node=>node.classList.contains('is-verified')),false);
    const pendingId=await page.evaluate(id=>BBUserStorage.get(BB_QUIZ.storageKey+'.attempts.v1')[id],next.id);
    await card.locator('.quiz-check').click();
    await page.waitForFunction(number=>document.querySelector(`#grila-${number}`).classList.contains('is-verified'),next.number);
    assert.equal(await page.evaluate(id=>BBUserStorage.get(BB_QUIZ.storageKey+'.attempts.v1')[id],next.id),pendingId,'Retry retains the same attempt ID within this traversal');
    assert.equal((await page.evaluate(()=>BBQuizAnalytics.getReport({days:'all'}))).history.length,14,'Retry recovers the committed answer without duplicate history or reload');
    assert.deepEqual(errors,[]);await context.close();
    console.log(`PASS ${edition||'root/'} consecutive answers, remote restart, retained IDs, reload and retry without duplicate history`);
  }
}finally{await browser.close();await new Promise(done=>server.close(done));}
