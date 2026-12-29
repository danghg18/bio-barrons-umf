import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';

const root=resolve(import.meta.dirname,'..'), prefix='/bio-barrons-umf/';
const server=http.createServer(async(req,res)=>{
  try {
    const path=new URL(req.url,'http://localhost').pathname, file=resolve(root,path.slice(prefix.length));
    if(!path.startsWith(prefix)||!file.startsWith(root+'/'))throw Error('not found');
    res.setHeader('Content-Type',({'.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml'})[extname(file)]||'application/octet-stream');
    res.end(await readFile(file));
  }catch{res.writeHead(404);res.end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const browser=await chromium.launch();
try {
  for(const edition of ['', 'nou/']) {
    const context=await browser.newContext({serviceWorkers:'block'}), errors=[];
    await context.addInitScript({path:resolve(root,'tests/supabase-mock.js')});
    await context.route('https://*.supabase.co/**',route=>route.abort());
    const base=`http://127.0.0.1:${server.address().port}${prefix}${edition}`;
    async function open(file) {
      const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
      await page.goto(base+file);await page.evaluate(()=>BBAuth.ready);
      await page.evaluate(()=>{
        const rows=[],user_id=__mock.users.a.id, quiz=BB_QUIZ_INDEX[0], question=quiz.questions[0];
        for(let i=0;i<600;i++) rows.push({user_id,record_key:'bb.highlight.v1:stress-'+i,revision:1,
          payload:{version:1,id:'stress-'+i,chapterNum:1,sectionId:'page-intro',color:'yellow',clearIds:[],anchor:{quote:'Synthetic historical highlight '+i}}});
        for(let i=0;i<400;i++) rows.push({user_id,record_key:'bb.analytics.v1:attempt:stress-'+i,revision:1,
          payload:{version:1,id:'stress-'+i,storageKey:quiz.storageKey,questionId:question.id,selected:['A'],correct:false,at:'2026-10-23T10:00:00Z',clearIds:[]}});
        __mock.seed('personal_records',rows);
      });
      assert.equal((await page.evaluate(()=>BBAuth.perform('login','ana@example.test','Test-password-123!'))).ok,true);
      await page.waitForFunction(()=>BBCloudSync.getState().status==='synced',{},{timeout:30000});
      return page;
    }
    const lesson=await open('sistemul_nervos.html');
    const quiz=await open('grile_sangele.html');
    await quiz.evaluate(async()=>{await BBQuizAnalytics.ready;await BBQuizAnalytics.getReport({days:'all'});});
    // The tabs share local storage but each mock has its own cloud in
    // sessionStorage. Finish the initial metadata uploads in both before
    // counting changes. retry() may only enqueue a read if a sync is running.
    async function refresh(page) {
      await page.evaluate(()=>{
        window.__refreshed=false;
        document.addEventListener('bb:cloud-hydrated',()=>{window.__refreshed=true;},{once:true});
        return BBCloudSync.retry();
      });
      await page.waitForFunction(()=>window.__refreshed && BBCloudSync.isHydrated() &&
        BBCloudSync.getState().status==='synced' && !Object.keys(BBUserStorage.snapshot().pending).length,
        null,{timeout:30000});
    }
    await refresh(lesson);
    await refresh(quiz);
    await lesson.evaluate(()=>{
      window.__recordEvents=0;
      window.__recordKeys={};
      window.addEventListener('storage',event=>{if(event.key?.startsWith('bb.user-record.v1:')){window.__recordEvents++;window.__recordKeys[event.key]=(window.__recordKeys[event.key]||0)+1;}});
    });
    await refresh(quiz);
    await refresh(quiz);
    // A cross-page message runs after the storage tasks queued by those retries.
    const events=await lesson.evaluate(()=>({count:window.__recordEvents,keys:window.__recordKeys}));
    assert.ok(events.count<10,'Unchanged refreshes must not flood the lesson with 1,000 storage events: '+JSON.stringify(events));
    const card=quiz.locator('#grila-1');
    await card.locator('input[value="A"]').check();await card.locator('.quiz-check').click();
    await quiz.waitForSelector('#grila-1.is-verified',{timeout:10000});
    await quiz.waitForFunction(()=>BBCloudSync.getState().status==='synced');
    const report=await quiz.evaluate(()=>BBQuizAnalytics.getReport({days:'all'}));
    assert.equal(report.history.length,401,'The new verification retains all 400 existing dated attempts');
    assert.equal(report.history.filter(attempt=>attempt.storageKey==='bb.quiz.sange.v1').length,1);
    assert.equal(await lesson.evaluate(()=>BBLessonNavigation.navigate('sistem-nervos-periferic',{focus:false})!==false),true);
    assert.equal(await lesson.locator('#page-sistem-nervos-periferic').evaluate(node=>node.classList.contains('active')),true);
    assert.deepEqual(errors,[]);await context.close();
    console.log(`PASS ${edition||'root/'} 1,000-record account, two tabs, quiet refresh, lesson navigation and saved verification`);
  }
}finally{await browser.close();await new Promise(done=>server.close(done));}
