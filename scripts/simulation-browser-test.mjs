import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
const root=resolve(import.meta.dirname,'..'),prefix='/bio-barrons-umf/';
const server=http.createServer(async(req,res)=>{try{const pathname=new URL(req.url,'http://local').pathname;if(!pathname.startsWith(prefix))throw Error();const file=resolve(root,pathname.slice(prefix.length)||'index.html');if(!file.startsWith(root+'/'))throw Error();res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml'})[extname(file)]||'application/octet-stream');res.end(await readFile(file));}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}${prefix}`;
const browser=await chromium.launch();
const disableIndexedDB=()=>Object.defineProperty(window,'indexedDB',{value:undefined});
async function fillLocalStorage(){
 await BBAuth.ready;
 let block='x'.repeat(1024*1024);
 for(let i=0;block.length>1;){
   try{localStorage.setItem('test.quota.'+i++,block);}
   catch(error){if(error.name!=='QuotaExceededError')throw error;block=block.slice(block.length/2);}
 }
}
try{
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const captures=process.env.BB_SIM_OUTPUT;if(captures)await mkdir(captures,{recursive:true});
 async function layouts(label){for(const width of [1440,768,390,320]){await page.setViewportSize({width,height:900});await page.evaluate(()=>scrollTo(0,0));assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' overflow '+width);if(captures)await page.screenshot({path:resolve(captures,label+'-'+width+'.png')});}}
 await page.goto(base+'testare.html');
 assert.equal(await page.locator('#simulation-builder').count(),1,'Testare exposes simulation configuration');
 assert.equal(await page.locator('#sim-start').isDisabled(),true);
 await layouts('builder');
 const chapterChoice=page.getByLabel('Introducere în anatomie și fiziologie', {exact:true});
 await chapterChoice.focus();await page.keyboard.press('Space');assert.equal(await chapterChoice.isChecked(),true);
 assert.equal(await chapterChoice.evaluate(node=>getComputedStyle(node).outlineStyle),'solid','Keyboard focus remains visible');
 await page.emulateMedia({reducedMotion:'reduce'});
 assert.equal(await page.locator('#sim-start').evaluate(node=>getComputedStyle(node).transitionDuration),'0s','Reduced motion removes control transitions');
 assert.equal(await page.locator('[data-allocation="1"]').textContent(),'35 întrebări');
 await page.route('**/assets/data/simulation/*.json',route=>route.fulfill({status:503,body:'Unavailable'}));
 await page.getByRole('button',{name:'Începe testul',exact:true}).click();
 await page.waitForSelector('#sim-builder-error:not([hidden])');assert.equal(await page.evaluate(()=>BBSimulationStore.list().length),0);
 await page.unroute('**/assets/data/simulation/*.json');
 const banks=[];page.on('request',req=>{if(req.url().includes('/assets/data/simulation/'))banks.push(req.url());});
 await page.getByRole('button',{name:'Începe testul',exact:true}).click();
 await page.waitForURL(/simulare.html\?test=/);await page.waitForSelector('.sim-question');
 assert.equal(new Set(banks).size,1,'Only the selected bank is loaded');
 const originalUrl=page.url(), originalId=new URL(originalUrl).searchParams.get('test');
 await page.locator('#search-btn').focus();
 await page.keyboard.press('Enter');
 await page.waitForSelector('#palette-input:focus');
 assert.equal(await page.locator('.lab').evaluate(n=>n.inert),true);
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('.lab').evaluate(n=>n.inert),false);
 assert.equal(await page.locator('#search-btn').evaluate(n=>n===document.activeElement),true);
 await layouts('active');
 assert.equal(await page.locator('.sim-map a').count(),35);
 assert.equal(await page.locator('.sim-question').count(),10);
 assert.equal(await page.locator('.sim-explanation').count(),0);
 await page.locator('.sim-map a').nth(34).click();await page.waitForSelector('#intrebarea-35');assert.equal(await page.locator('.sim-question').count(),5);
 await page.goBack();await page.waitForSelector('#intrebarea-1');
 await page.locator('.sim-question input').first().focus();await page.keyboard.press('Space');
 await page.waitForFunction(()=>BBSimulationStore.list()[0].answers[0].length===1);
 await page.reload();await page.waitForSelector('.sim-question');assert.equal(await page.locator('.sim-question input').first().isChecked(),true);
 await page.getByRole('button',{name:'Predă testul',exact:true}).click();
 assert.match(await page.locator('#sim-confirm-copy').innerText(),/34/);
 assert.equal(await page.locator('#sim-cancel').evaluate(node=>node===document.activeElement),true,'Confirmation initially focuses the non-destructive action');
 await page.keyboard.press('Escape');assert.equal(await page.locator('#sim-confirm').isVisible(),false);
 await page.locator('#sim-submit').focus();await page.keyboard.press('Enter');
 await page.keyboard.press('Tab');assert.equal(await page.locator('#sim-confirm-submit').evaluate(node=>node===document.activeElement),true);
 // A background refresh can arrive after this tab wrote the submission but
 // before the editor released its lock. It must not impersonate a second tab.
 await page.evaluate(()=>{
   document.addEventListener('bb:simulation-change',()=>{
     document.dispatchEvent(new CustomEvent('bb:cache-change',{detail:{reason:'cloud'}}));
   },{once:true});
 });
 await page.keyboard.press('Enter');await page.waitForSelector('#sim-result:not([hidden])');
 assert.equal(await page.locator('#sim-error').isVisible(),false,'Submitting locally during sync produces no external-change alert');
 assert.equal(await page.locator('#sim-result').evaluate(node=>node===document.activeElement),true,'Submission moves focus to the result');
 await page.evaluate(async id=>{
   const run=BBSimulationStore.get(id),key='bb.simulation.v1:'+id;
   const reordered=Object.fromEntries(Object.entries(run).reverse());
   BBUserStorage.set(key,{...reordered,syncConflicts:[]});
   document.dispatchEvent(new CustomEvent('bb:cache-change',{detail:{reason:'personal-cloud',key}}));
   await new Promise(resolve=>requestAnimationFrame(resolve));
 },originalId);
 assert.equal(await page.locator('#sim-error').isVisible(),false,'Metadata and property order are not answer changes');
 assert.equal(await page.locator('#sim-result').evaluate(node=>node===document.activeElement),true);
 assert.equal(await page.locator('.sim-question input:enabled').count(),0);
 assert.ok(await page.locator('.sim-explanation').count()>0);
 await layouts('result');
 const frozen=await page.evaluate(()=>JSON.stringify(BBSimulationStore.list()[0]));
 await page.reload();await page.waitForSelector('#sim-result:not([hidden])');assert.equal(await page.evaluate(()=>JSON.stringify(BBSimulationStore.list()[0])),frozen);
 // A fresh test retains the chapter choices but never reuses the old run.
 await page.getByRole('button',{name:'Test nou cu aceleași capitole'}).click();await page.waitForURL(url=>url.searchParams.get('test')!==originalId);
 await page.waitForSelector('.sim-question');const activeUrl=page.url();
 const twin=await context.newPage();await twin.goto(activeUrl);await twin.waitForSelector('.sim-question');
 const race=await page.evaluate(()=>{const r=BBSimulationStore.list()[0];return {id:r.id,revision:r.revision};});
 const mutation=async p=>p.evaluate(async ({id,revision})=>{try{await BBSimulationStore.update(id,revision,BBUserStorage.owner(),{type:'answer',index:0,selected:['A']});return 'ok';}catch(e){return e.message;}},race);
 const outcomes=await Promise.all([mutation(page),mutation(twin)]);assert.equal(outcomes.filter(x=>x==='ok').length,1,'Only one tab commits the same revision');
 await twin.close();
 await page.addInitScript(disableIndexedDB);
 await page.reload();await page.waitForSelector('.sim-question');
 // Quota failure keeps the last draft exportable, instead of reading stale disk.
 await page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.includes('bb.simulation.v1'))throw new DOMException('Quota','QuotaExceededError');return original.call(this,k,v);};});
 await page.locator('.sim-question input').nth(1).check();await page.waitForSelector('#sim-storage-error:not([hidden])');
 assert.equal(await page.evaluate(id=>BBSimulationStore.locationOf(id),race.id),'memory');
 const downloadPromise=page.waitForEvent('download');await page.getByRole('button',{name:'Exportă testul',exact:true}).click();const download=await downloadPromise;
 const exported=JSON.parse(await readFile(await download.path(),'utf8'));assert.ok(exported.answers[0].includes('B'));
 await page.evaluate(()=>BBUserStorage.activate('alice'));await page.waitForSelector('.sim-question');
 assert.ok(await page.evaluate(()=>BBSimulationStore.list().length>0),'First account imports guest simulations');
 await page.evaluate(()=>BBUserStorage.activate('bob'));await page.waitForSelector('#sim-unavailable:not([hidden])');assert.equal(await page.locator('.sim-question').count(),0,'Account switch removes previous owner content immediately');
 assert.equal(await page.evaluate(()=>BBSimulationStore.list().length),0);
 assert.deepEqual(errors,[]);
 console.log('Simulation browser: configuration, generation, navigation, resume, submission and review passed.');
 await context.close();
 // A previous storage failure does not tell us whether this particular run was saved.
 const fresh=await browser.newContext({serviceWorkers:'block'}),builder=await fresh.newPage();
 await builder.goto(base+'testare.html');
 await builder.evaluate(async()=>{
   await BBAuth.ready;
   BBUserStorage.authStorage.setItem('test.oversized','x'.repeat(6*1024*1024));
 });
 assert.equal(await builder.evaluate(()=>BBUserStorage.canPersist()),false);
 await builder.locator('#sim-select-all').click();await builder.locator('#sim-start').click();
 await builder.waitForSelector('.sim-question');
 assert.equal(await builder.locator('#sim-storage-error').isVisible(),false);
 assert.equal(await builder.evaluate(()=>BBSimulationStore.locationOf(BBSimulationStore.list()[0].id)),'local');
 await fresh.close();

 // New tabs have no sessionStorage from the closed page. Both drafts and
 // submitted results must survive a full localStorage quota in IndexedDB.
 const durable=await browser.newContext({serviceWorkers:'block'}),start=await durable.newPage();
 await start.goto(base+'testare.html');await start.evaluate(fillLocalStorage);
 await start.locator('#sim-select-all').click();await start.locator('#sim-start').click();
 await start.waitForSelector('.sim-question');
 const draft=await start.evaluate(()=>BBSimulationStore.list()[0]);
 assert.equal(draft.questions.length,35);
 async function checkDurable(tab){
   assert.equal(await tab.evaluate(id=>BBSimulationStore.locationOf(id),draft.id),'indexeddb');
   assert.equal(await tab.locator('#sim-storage-error').isVisible(),false);
 }
 await checkDurable(start);
 await start.locator('.sim-question input').first().check();
 await start.waitForSelector('.sim-map a.is-answered');
 await checkDurable(start);await start.close();
 const resume=await durable.newPage();
 await resume.goto(base+'testare.html#simulation-history');
 await resume.locator('.sim-history-row').click();await resume.waitForSelector('.sim-question');
 await checkDurable(resume);
 assert.deepEqual(await resume.evaluate(id=>BBSimulationStore.get(id).questions,draft.id),draft.questions);
 assert.ok(await resume.locator('.sim-question input').first().isChecked());
 await resume.locator('#sim-submit').click();await resume.locator('#sim-confirm-submit').click();
 await resume.waitForSelector('#sim-result:not([hidden])');await checkDurable(resume);
 const submitted=await resume.evaluate(id=>BBSimulationStore.get(id),draft.id);
 assert.equal(submitted.status,'completed');await resume.close();
 const review=await durable.newPage();await review.goto(base+'simulare.html?test='+draft.id);
 await review.waitForSelector('#sim-result:not([hidden])');await checkDurable(review);
 assert.deepEqual(await review.evaluate(id=>BBSimulationStore.get(id),draft.id),submitted);
 // A full origin cannot remember which account claimed the guest's data.
 // Keep the result with the guest until an exclusive claim can be saved.
 for(const owner of ['first-owner','second-owner','guest']){
   const restored=await review.evaluate(async({owner,id})=>{
     BBUserStorage.activate(owner);await BBUserStorage.simulationsReady();
     return BBSimulationStore.get(id);
   },{owner,id:draft.id});
   assert.deepEqual(restored,owner==='guest'?submitted:null);
 }
 await durable.close();
 console.log('Simulation browser: IndexedDB preserved the draft and result across closed tabs with full localStorage.');

 // The first answer expands an existing localStorage snapshot. A second
 // editor must follow the move even without BroadcastChannel.
 const moving=await browser.newContext({serviceWorkers:'block'});
 await moving.addInitScript(()=>Object.defineProperty(window,'BroadcastChannel',{value:undefined}));
 const writer=await moving.newPage(),reader=await moving.newPage();
 await writer.goto(base+'testare.html');await writer.locator('#sim-select-all').click();await writer.locator('#sim-start').click();
 await writer.waitForSelector('.sim-question');
 await reader.goto(writer.url());await reader.waitForSelector('.sim-question');
 await writer.evaluate(fillLocalStorage);
 await writer.locator('.sim-question input').first().check();
 await writer.waitForSelector('.sim-map a.is-answered');
 await reader.waitForSelector('.sim-map a.is-answered',{timeout:5000});
 assert.equal(await reader.locator('#sim-error').isVisible(),true,'Genuine external edits still notify the reader');
 assert.equal(await reader.evaluate(()=>BBSimulationStore.locationOf(BBSimulationStore.list()[0].id)),'indexeddb');
 await reader.locator('#sim-submit').click();await reader.locator('#sim-confirm-submit').click();
 await reader.waitForSelector('#sim-result:not([hidden])');
 assert.equal(await reader.locator('#sim-error').isVisible(),false,'A previous draft notice is cleared on local submission');
 await reader.reload();await reader.waitForSelector('.sim-map a.is-answered');
 assert.equal(await reader.evaluate(()=>Object.keys(localStorage).some(key=>key.includes('bb.simulation.v1'))),false);
 await moving.close();

 // A cloud reply can arrive in a stale editor before the browser delivers
 // cross-tab notifications. It must not replace a later offline answer.
 const raceContext=await browser.newContext({serviceWorkers:'block'});
 await raceContext.addInitScript(()=>{
   Object.defineProperty(window,'BroadcastChannel',{value:undefined});
   Object.defineProperty(navigator,'onLine',{value:false});
   window.BBSupabaseFactory=()=>({auth:{
     onAuthStateChange(){},
     async getSession(){return {data:{session:{user:{id:'sample-owner',email:'sample@example.test'}}}};}
   }});
   const write=Storage.prototype.setItem;
   Storage.prototype.setItem=function(key,value){
     if(this===localStorage && key.includes('bb.simulation.v1'))throw new DOMException('Full','QuotaExceededError');
     return write.call(this,key,value);
   };
 });
 async function openEditor(){
   const editor=await raceContext.newPage();
   await editor.goto(base+'testare.html');
   await editor.evaluate(async()=>{await BBAuth.ready;await BBUserStorage.simulationsReady();});
   return editor;
 }
 const editing=await openEditor();
 const original=await editing.evaluate(()=>BBSimulationUI.start([3],60,null,BBUserStorage.owner()));
 const stale=await openEditor(),key='bb.simulation.v1:'+original.id;
 const pending=await stale.evaluate(key=>BBUserStorage.pending(key),key);
 assert.ok(pending);
 const latest=await editing.evaluate(async run=>{
   return BBSimulationStore.update(run.id,run.revision,run.owner,{type:'answer',index:0,selected:['D']});
 },original);
 await stale.evaluate(async({key,original,pending})=>{
   BBUserStorage.acceptPersonal(key,original,pending);await BBUserStorage.flushSimulation(key);
 },{key,original,pending});
 const recovered=await openEditor();
 const stored=await recovered.evaluate(key=>({run:BBUserStorage.get(key),pending:BBUserStorage.pending(key)}),key);
 assert.deepEqual(stored.run,latest);assert.ok(stored.pending);assert.notEqual(stored.pending,pending);
 await recovered.evaluate(id=>BBSimulationStore.remove(id,BBUserStorage.owner()),original.id);
 const afterDelete=await openEditor();
 assert.equal(await afterDelete.evaluate(key=>BBUserStorage.get(key)?.deleted,key),true);
 await raceContext.close();
 console.log('Simulation browser: late cloud acknowledgements, offline revisions and deleted IndexedDB runs passed.');

 // When IndexedDB is unavailable, session storage must bridge both pages
 // without changing the sampled questions or the clock.
 const full=await browser.newContext({serviceWorkers:'block',viewport:{width:390,height:844},hasTouch:true}),tab=await full.newPage();
 await full.addInitScript(disableIndexedDB);
 await tab.goto(base+'testare.html');await tab.evaluate(fillLocalStorage);
 await tab.locator('#sim-select-all').click();await tab.locator('#sim-duration').selectOption('60');await tab.locator('#sim-start').click();
 await tab.waitForSelector('.sim-question');
 assert.match(await tab.locator('#sim-storage-error').innerText(),/această filă/);
 const firstDraft=await tab.evaluate(()=>BBSimulationStore.list()[0]);
 assert.equal(await tab.evaluate(id=>BBSimulationStore.locationOf(id),firstDraft.id),'tab');
 assert.ok(firstDraft.deadline);
 await tab.locator('.sim-question input').first().check();
 await tab.waitForFunction(()=>BBSimulationStore.list()[0].answers[0].length===1);
 await tab.reload();await tab.waitForSelector('.sim-question');
 assert.ok(await tab.locator('.sim-question input').first().isChecked());
 const resumed=await tab.evaluate(()=>BBSimulationStore.list()[0]);
 assert.deepEqual(resumed.questions,firstDraft.questions);assert.equal(resumed.deadline,firstDraft.deadline);
 await tab.locator('#sim-submit').click();await tab.locator('#sim-confirm-submit').click();
 await tab.waitForSelector('#sim-result:not([hidden])');
 await tab.locator('#sim-repeat').click();await tab.waitForURL(url=>url.searchParams.get('test')!==firstDraft.id);
 await tab.waitForSelector('.sim-question');assert.ok(await tab.locator('#sim-storage-error').isVisible());
 await tab.evaluate(()=>localStorage.removeItem('test.quota.0'));
 await tab.reload();await tab.waitForSelector('.sim-question');
 assert.equal(await tab.locator('#sim-storage-error').isVisible(),false);
 assert.equal(await tab.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.includes('bb.simulation.')).length),0);
 const other=await full.newPage();await other.goto(base+'simulare.html?test='+firstDraft.id);
 await other.waitForSelector('#sim-result:not([hidden])');
 assert.deepEqual(await other.evaluate(id=>BBSimulationStore.get(id).answers,firstDraft.id),resumed.answers);
 await full.close();

 const denied=await browser.newContext({serviceWorkers:'block'}),blocked=await denied.newPage();
 await denied.addInitScript(disableIndexedDB);
 await blocked.goto(base+'testare.html');
 await blocked.evaluate(()=>{
   const original=Storage.prototype.setItem;
   Storage.prototype.setItem=function(k,v){
     if(k.includes('bb.simulation.v1'))throw new DOMException('Denied','SecurityError');
     return original.call(this,k,v);
   };
 });
 await blocked.locator('#sim-select-all').click();await blocked.locator('#sim-start').click();
 await blocked.waitForSelector('#sim-builder-error:not([hidden])');
 assert.match(await blocked.locator('#sim-builder-error').innerText(),/nici temporar/);
 assert.equal(await blocked.locator('.sim-history-row').count(),0);
 const saving=blocked.waitForEvent('download');await blocked.locator('#sim-builder-export').click();
 assert.equal(JSON.parse(await readFile(await (await saving).path(),'utf8')).questions.length,35);
 await denied.close();
 console.log('Simulation browser: independent writes, full local storage, tab recovery, retry and blocked storage export passed.');
 const offline=await browser.newContext(),p=await offline.newPage();
 await p.goto(base+'testare.html');await p.waitForFunction(()=>!!navigator.serviceWorker.controller);
 await p.getByRole('button',{name:'Selectează toate',exact:true}).click();
 const counts=await p.locator('[data-allocation]').allTextContents();assert.equal(counts.reduce((sum,s)=>sum+(parseInt(s)||0),0),35);
 assert.equal(await p.locator('#sim-duration').inputValue(),'0');await p.locator('#sim-duration').selectOption('90');
 await offline.setOffline(true);await p.getByRole('button',{name:'Începe testul',exact:true}).click();await p.waitForURL(/simulare.html/);await p.waitForSelector('.sim-question');
 const initial=await p.evaluate(()=>BBSimulationStore.list()[0]);assert.equal(initial.deadline-initial.startedAt,90*60000);
 await p.reload();await p.waitForSelector('.sim-question');assert.equal(await p.evaluate(()=>BBSimulationStore.list()[0].deadline),initial.deadline);
 // Use an already-expired saved deadline to exercise real automatic submission on reload.
 await p.evaluate(()=>{const run=BBSimulationStore.list()[0];run.startedAt=Date.now()-120000;run.deadline=Date.now()-1000;BBUserStorage.set('bb.simulation.v1:'+run.id,run);});
 await p.reload();await p.waitForSelector('#sim-result:not([hidden])');
 const ended=await p.evaluate(()=>BBSimulationStore.list()[0]);assert.equal(ended.completedAt,ended.deadline);assert.equal(ended.result.grade,0);
 const offlineReference=p.locator(".sim-explanation > p > .bb-answer-reference").first();
 assert.equal(await offlineReference.evaluate(node=>getComputedStyle(node).fontSize),"12px","Source style is available offline");
 await p.reload();await p.waitForSelector('#sim-result:not([hidden])');assert.equal(await p.evaluate(()=>BBSimulationStore.list()[0].revision),ended.revision);
 await p.goto(base+'testare.html#simulation-history');await p.waitForSelector('#simulation-history[open]');assert.equal(await p.locator('.sim-history-row').count(),1);
 assert.match(await p.locator('.sim-history-row').innerText(),/Nota 0,00/);
 await offline.close();console.log('Simulation browser: all chapters, offline creation/reload/history, optional clock, immutable automatic expiry passed.');
}finally{await browser.close();await new Promise(r=>server.close(r));}
