// Lab measurements only. No live accounts, external fonts or external network requests.
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {dirname,extname,resolve,sep} from 'node:path';
import {gzipSync} from 'node:zlib';
import assert from 'node:assert/strict';
const root=resolve(process.argv[2]||'.');
const output=resolve(process.argv[3]||'tmp/performance.json');
const repetitions=Number(process.argv[4]||5);
const prefix='/bio-barrons-umf/';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.woff2':'font/woff2','.ttf':'font/ttf','.xml':'application/xml','.txt':'text/plain'};
const browser=await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking']});
let latency=0;
async function serve(root, output) {
  await mkdir(dirname(output),{recursive:true});
  const cache=new Map();
  const stats={bytes:0,requests:0};
  const server=createServer(async(req,res)=>{
    try{
      const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
      if(!path.startsWith(prefix))throw Error();
      const file=resolve(root,path.slice(prefix.length)||'index.html');
      if(!file.startsWith(root+sep)||!mime[extname(file)])throw Error();
      let data=cache.get(file);
      if(!data){
        const ext=extname(file);
        const gzip=/^\.(html|js|css|json|svg|xml)$/.test(ext);
        const body=await readFile(file);
        data={headers:{'Content-Type':mime[ext],'Cache-Control':'no-store',...(gzip?{'Content-Encoding':'gzip'}:{})},body:gzip?gzipSync(body,{level:4}):body};
        cache.set(file,data);
      }
      const send=()=>{stats.bytes+=data.body.length;stats.requests++;res.writeHead(200,data.headers);res.end(data.body)};
      if(latency)setTimeout(send,latency);else send();
    }catch{res.writeHead(404);res.end()}
  });
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
  const base='http://127.0.0.1:'+server.address().port+prefix;
  return {base,stats,server,output,result:{browser:browser.version(),repetitions,measurements:[],profiles:[],setup:{}}};
}
const median=a=>a.slice().sort((a,b)=>a-b)[Math.floor(a.length/2)];
async function scenario({page,variant:{base,stats}}){
  const values={};
  const go=async file=>{
    await page.goto('about:blank');
    const response=await page.goto(base+file,{waitUntil:'commit'});
    assert.equal(response.status(),200);
  };
  const time=async selector=>{
    const sample=await page.waitForFunction(selector=>{
      const el=document.querySelector(selector);
      return el&&el.getClientRects().length&&el.checkVisibility({opacityProperty:true,visibilityProperty:true})&&performance.now()
    },selector,{timeout:10000});
    return Math.round(await sample.jsonValue());
  };
  await go('sistemul_digestiv.html');
  values.lesson=await time('.page-section.active h1');
  await page.waitForFunction(()=>window.BBStudyState?.getState().lastVisited?.chapterNum===18);
  const img=page.locator('.page-section.active figure[data-atlas] img[srcset]').first();
  await img.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  values.figure=await img.evaluate(async el=>{await el.decode();return Math.round(performance.now())});
  await go('index.html');
  values.catalog=await time('#lectia-18');
  values.resume=await time('#lab-continue-link');
  await page.waitForLoadState('load');
  const startBytes=stats.bytes, startRequests=stats.requests;
  values.search=await page.evaluate(async()=>{
    const start=performance.now();
    document.getElementById('search-btn').click();
    const input=document.getElementById('palette-input');
    input.value='rinichi'; input.dispatchEvent(new Event('input',{bubbles:true}));
    while(!document.querySelector('#palette-list details[data-chapter]')){
      if(performance.now()-start>12000)throw Error('Missing search results');
      await new Promise(requestAnimationFrame);
    }
    return Math.round(performance.now()-start);
  });
  values.searchBytes=stats.bytes-startBytes;values.searchRequests=stats.requests-startRequests;
  await go('grile_asociative.html');
  values.quiz=await time('.page-section.active .quiz-option:has(input:enabled)');
  const answer=page.locator('.page-section.active .quiz-option input:enabled').first();
  await answer.evaluate(input=>{input.click();if(!input.checked)throw Error('Cannot select answer');input.click()});
  await go('testare.html');
  values.test=await time('#testing-quiz-1');
  values.progress=await time('body[data-progress=ready] #lifetime');
  values.cls=await page.evaluate(async()=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return Number(window.__labShift.toFixed(4));
  });
  return values;
}

const variants=[await serve(root,output)];
if(process.argv[5])variants.push(await serve(resolve(process.argv[5]),resolve(process.argv[6])));
try{
  for(const [device,width,height] of [['desktop',1440,900],['mobile',390,844]]){
    const options={viewport:{width,height},isMobile:device==='mobile',hasTouch:device==='mobile',reducedMotion:'reduce',locale:'ro-RO'};
    const contexts=[];
    for(const warm of [false,true])for(const variant of variants){
      const {stats,result,base}=variant;
      const context=await browser.newContext({...options,serviceWorkers:warm?'allow':'block'});
      await context.addInitScript(()=>{
        window.__labShift=0;
        new PerformanceObserver(list=>{for(const entry of list.getEntries())if(!entry.hadRecentInput)window.__labShift+=entry.value}).observe({type:'layout-shift',buffered:true});
      });
      const page=await context.newPage();
      page.setDefaultTimeout(12000);
      page.on('pageerror',err=>console.error('pageerror',err.message));
      if(warm){
        latency=0;await page.goto(base+'index.html');
        const before=stats.bytes,t=Date.now();
        await page.evaluate(()=>navigator.serviceWorker.register('./sw.js').then(()=>true));
        await page.waitForFunction(()=>!!navigator.serviceWorker.controller,undefined,{timeout:30000});
        result.setup[device]={installMs:Date.now()-t,approxBytes:stats.bytes-before};
      }
      contexts.push({context,page,warm,variant});
    }
    for(const delay of [0,60]){
      latency=delay;
      for(const warm of [false,true]){
        const profile={device,delay,warm};
        const group=contexts.filter(item=>item.warm===warm);
        for(const item of group)item.samples=[];
        for(let i=0;i<repetitions;i++){
          for(const item of (i%2?[...group].reverse():group)){
            const row=await scenario(item);
            item.samples.push(row);
            item.variant.result.measurements.push({...profile,run:i+1,...row});
          }
        }
        for(const {samples,variant:{result,output}} of group){
          const medians=Object.fromEntries(Object.keys(samples[0]).map(k=>[k,median(samples.map(row=>row[k]))]));
          result.profiles.push({...profile,...medians});
          console.log(output,device,delay,warm?'warm':'cold',JSON.stringify(medians));
          await writeFile(output,JSON.stringify(result,null,2)+'\n');
        }
      }
    }
    for(const {context} of contexts)await context.close();
  }
}finally{await browser.close();for(const {server} of variants)server.close()}
