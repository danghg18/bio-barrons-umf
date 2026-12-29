// Local Chromium lab. Usage: node scripts/measure-personal.mjs <site-root> <report.json> [runs=5] [comparison-root comparison.json]
// Navigation starts at t=0. One rAF probe samples visible regions, never page load as a proxy for usability.
import {chromium} from 'playwright';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname, resolve, sep} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';

const variants=[{root:resolve(process.argv[2] || '.'),output:resolve(process.argv[3] || 'tmp/personal.json')}];
if(process.argv[5]){
  assert.ok(process.argv[6],'Comparison requires a second output path');
  variants.push({root:resolve(process.argv[5]),output:resolve(process.argv[6])});
  assert.notEqual(variants[0].output,variants[1].output);
}
const repetitions=Number(process.argv[4] || 5);
assert.ok(Number.isInteger(repetitions) && repetitions > 0);
const base='https://biomed.test/bio-barrons-umf/';
const delays=[0,400]; // Delay ONLY each page's designated script in the second profile.
const cases={
  cont:{script:'account-ui',pending:'[data-loading-slot="account"], #bb-account-content[aria-busy="true"]', ready:'#bb-account-mount #bb-auth-email:enabled'},
  notite:{script:'notes',pending:'#notebooks > p',ready:'#notebooks .nb-guest button:enabled'},
  statistici:{script:'analytics-ui',pending:'[data-loading-slot="report"], #analytics-metrics .analytics-loading',ready:'body[data-analytics-ready="true"] #analytics-onboarding a[href]'},
  glosar:{script:'glossary-data',pending:'#glossary-count',ready:'#glossary-results .glossary-entry h2 a[href]'},
  testare:{script:'testing-base',pending:'#pending',ready:'body[data-progress="ready"] #lifetime'},
  simulare:{script:'simulation-player',pending:'[data-loading-slot="run"], #sim-subtitle:not(:has([data-loading-slot]))',ready:'#sim-workspace .sim-option:has(input:enabled)'}
};
// Capture the authored loading slots before the owning scripts replace them.
for(const variant of variants){
  const {root}=variant;
  const withSlot=variant.withSlot=new Set();
  for(const name of Object.keys(cases)){
    if((await readFile(resolve(root,name+'.html'),'utf8')).includes('data-loading-slot='))withSlot.add(name);
  }
  variant.result={
    repetitions, delays, cases, interleaved:variants.length===2, profiles:[], measurements:[],
    setup:'Chromium guest. Fresh isolated context per run. Local files only, no service worker, no browser HTTP cache. Mock SDK. Timed simulation restored from guest storage.',
    units:'Milliseconds since navigation at first animation frame with rendered content. Not a network or server benchmark.',
    fields:{
      headingMs:'Main title rendered', pendingMs:'Local loading state, including text-only messages',
      skeletonMs:'Loading state with a visible CSS shape', readyMs:'Usable page-specific content (Testare: progress summary)',
      catalogMs:'First Testare chapter link available independently of progress',
      null:'Not observed on any sampled frame. Fast transitions can skip a loading frame.'
    }
  };
}
function instrument(cases){
  const key=location.pathname.split('/').pop().replace(/\.html$/,'');
  const spec=cases[key];
  if(!spec)return;
  const reading=window.__personalLab={headingMs:null,pendingMs:null,skeletonMs:null,readyMs:null,catalogMs:null};
  const visible=el=>el && el.getClientRects().length && el.checkVisibility({opacityProperty:true,visibilityProperty:true});
  const shown=selector=>visible(document.querySelector(selector));
  function sample(){
    const now=Math.round(performance.now());
    if(shown('main h1'))reading.headingMs??=now;
    const slot=document.querySelector(spec.pending);
    if(visible(slot) && (slot.matches('[aria-busy="true"]') || /Se (încarcă|deschid)/i.test(slot.textContent))){
      reading.pendingMs??=now;
      const shape=getComputedStyle(slot,'::after');
      if(!['none','normal'].includes(shape.content) && shape.display!=='none' && parseFloat(shape.height)>0)reading.skeletonMs??=now;
    }
    if(key==='testare' && shown('#testing-quiz-1[href]'))reading.catalogMs??=now;
    if(shown(spec.ready) && (key!=='simulare'||document.querySelector('#sim-timer')?.textContent.startsWith('Rămas ')) &&
      (key!=='glosar'||shown('#glossary-query:enabled')) && (key!=='testare'||reading.catalogMs!==null)){
      reading.readyMs=now;
    }else requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
}
function median(values){
  const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);
  if(!sorted.length)return null;
  return (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
}
async function createRun(){
  if(window.BBUserStorage.owner()!=='guest')throw Error('Requires guest storage');
  const bank=await window.BBSimulationUI.loadBank(window.BB_QUIZ_INDEX.find(row=>row.chapterNum===3));
  const run=window.BBSimulationCore.create([bank],[{chapterNum:3,count:35}],60,Date.now(),crypto.randomUUID(),()=>0.5);
  await window.BBSimulationStore.create(run,'guest');
  return run.id;
}
const browser=await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking']});
async function sampleRun({root,withSlot,samples},device,width,height,delay,run){
  const context=await browser.newContext({viewport:{width,height},isMobile:device==='mobile',hasTouch:device==='mobile',
    serviceWorkers:'block',reducedMotion:'reduce',locale:'ro-RO'});
  try {
    await context.addInitScript({path:resolve(import.meta.dirname,'../tests/supabase-mock.js')});
    await context.addInitScript(instrument,cases);
    let target, gated;
    await context.route('**/*',async route=>{
      const url=route.request().url();
      if(!url.startsWith(base) || route.request().method()!=='GET')return route.abort();
      const file=resolve(root,decodeURIComponent(url.slice(base.length).split(/[?#]/)[0]));
      if(!file.startsWith(root+sep))return route.abort();
      if(file===target){
        gated++;
        if(delay)await wait(delay);
      }
      return route.fulfill({path:file,headers:{'Cache-Control':'no-store'}});
    });
    const page=await context.newPage();
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    let simulation;
    for(const [name,spec] of Object.entries(cases)){
      target=resolve(root,'assets/js/'+spec.script+'.js');gated=0;
      const url=base+name+'.html'+(name==='simulare'?'?test='+encodeURIComponent(simulation):'');
      await page.goto(url,{waitUntil:'load'});
      await page.waitForFunction(()=>Number.isFinite(window.__personalLab?.readyMs));
      const row=await page.evaluate(()=>{
        if(window.BBUserStorage && BBUserStorage.owner()!=='guest')throw Error('Unexpected non-guest');
        return window.__personalLab;
      });
      assert.equal(gated,1,name+' must request its designated script exactly once');
      assert.deepEqual(errors,[],name+' page errors');
      assert.ok(Number.isFinite(row.headingMs),name+' missing heading');
      if(delay && withSlot.has(name)){
        assert.ok(Number.isFinite(row.skeletonMs) && row.skeletonMs<row.readyMs,name+' missing loading shape before the content');
      }
      samples.push({device,delay,run,page:name,...row});
      if(name==='testare')simulation=await page.evaluate(createRun);
    }
  }finally{await context.close();}
}
function summarize({samples,result},device,delay){
  result.measurements.push(...samples);
  for(const page of Object.keys(cases)){
    const rows=samples.filter(row=>row.page===page);
    const metrics=Object.fromEntries(Object.keys(rows[0]).filter(k=>k.endsWith('Ms')).map(k=>[k,median(rows.map(row=>row[k]))]));
    const profile={device,delay,page,...metrics,pendingFramesObserved:rows.filter(r=>r.pendingMs!==null).length,
      skeletonFramesObserved:rows.filter(r=>r.skeletonMs!==null).length};
    result.profiles.push(profile);
    console.log(JSON.stringify(profile));
  }
}
try {
  for(const {output,result} of variants){
    result.browser=browser.version();
    await mkdir(dirname(output),{recursive:true});
  }
  for(const [device,width,height] of [['desktop',1440,900],['mobile',390,844]]){
    for(const delay of delays){
      for(const variant of variants)variant.samples=[];
      for(let run=1;run<=repetitions;run++){
        // Alternate which release goes first to reduce bias from host load.
        for(const variant of (run%2 ? variants : [...variants].reverse())){
          await sampleRun(variant,device,width,height,delay,run);
        }
      }
      for(const variant of variants){
        console.log(variant.output);
        summarize(variant,device,delay);
        await writeFile(variant.output,JSON.stringify(variant.result,null,2)+'\n');
      }
    }
  }
}finally{await browser.close();}
