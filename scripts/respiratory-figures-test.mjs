// Run with node scripts/respiratory-figures-test.mjs against the static Pages tree.
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const root = resolve(import.meta.dirname, '..');
const prefix = '/bio-barrons-umf/';
const mime = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.json': 'application/json', '.woff2': 'font/woff2'
};
const server = http.createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, path.slice(prefix.length));
    if (!path.startsWith(prefix) || !file.startsWith(root + sep)) throw Error();
    res.setHeader('Content-Type', mime[extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});

const counts = [20,18,21,12,20,12,6,9,10];
const shots = process.env.FIGURE_PREVIEWS;
const chapter = 'sistemul_respirator.html';
const original = JSON.parse(await readFile(resolve(root, 'tests/educational-content.json')))[chapter];
// SHA-256 of the approved 17.1–17.9 PNGs. The review directory is not needed in CI.
const hashes = [
  "c3c492e331eb175104c559a546ede7d253e1ce5976cbfd456795aa357d4978ec",
  "ca4c5296dd765070f1b5dca846a9143080831cf3b685ab42c45d7b064c9bfd9f",
  "42d240a42a75081f7bb269bcb3c3aca5e4d19a3796c6733d61079f2ac05d653f",
  "7f48fc1fb2006f39514c19eb7a009af06cc4e3238d15c80ab322b11043223d4b",
  "f5483654f9b1e73cec112dafb9f09da7e470515ed18fd026782cc5b468fc5cda",
  "9ef19bc17f235091cd88f221639f1a0b3b64b3be899d8367526e20e57ca9d647",
  "bca35824153cea550adb848aa9f1db7aa1acf22a71084e99618acf4e5d8a8954",
  "3be8b02b03d6bf6c50a25a39f4a66dcaa51d9806d90f040df81520cbbab8001e",
  "f76fd81c32ce8cc8391b456d414bff4e38b27cf823a67eef682f757ffaacb82a"
];
for (const [i, expected] of hashes.entries()) {
  const file = 'assets/images/chapters/respiratory-system/atlas/figura-17-' + (i+1) + '.png';
  assert.equal(createHash('sha256').update(await readFile(resolve(root,file))).digest('hex'),expected,file);
}

async function verifyGallery(page, edition) {
  const sections = await page.locator('.page-section').evaluateAll(nodes => nodes.map(n => ({
    text: n.textContent.replace(/\s+/g,' ').trim(),
    images: [...n.querySelectorAll('img')].map(img => img.getAttribute('src').replace(/^\.\.\//,''))
  })));
  assert.equal(sections.length,original.length);
  for (const [i, section] of sections.entries()) {
    assert.equal(createHash('sha256').update(section.text).digest('hex'),original[i].text);
    assert.deepEqual(section.images,original[i].images);
  }
  assert.equal(await page.locator('figure[data-atlas="8"] a[href$="figura-17-8-barrons.webp"]').count(),1);
  const routes = await page.evaluate(async () => {
    const figures = [...document.querySelectorAll('figure[data-atlas]')];
    const entries = [];
    for (const [index, f] of figures.entries()) {
      const n = index + 1;
      const frame = BBRespiratoryFigures[n];
      const fail = msg => {throw Error('17.' + n + ' ' + msg)};
      if (f.dataset.sourceFigure !== '17.'+n || f.querySelector('.fs-prefix')?.textContent !== 'Figura 17.'+n+'.') fail('title');
      const {width:w, height:h, labels} = frame;
      const pixels = async (url, name) => {
        if (!url.endsWith('/atlas/'+name+'-17-'+n+'.png')) fail(url);
        const image = new Image();
        image.src = url;
        await image.decode();
        if (image.naturalWidth!==w || image.naturalHeight!==h) fail('size');
        const canvas = document.createElement('canvas');
        canvas.width=w; canvas.height=h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image,0,0);
        return new Uint32Array(ctx.getImageData(0,0,w,h).data.buffer);
      };
      const a = await pixels(f.dataset.src,'figura');
      const b = await pixels(f.dataset.testSrc,'test');
      const allowed = new Uint8Array(w*h);
      labels.forEach(([text,x,y,dx,dy,tx,ty,boxes,more=[]], i) => {
        if (!text || x<0 || y<0 || x+dx>w || y+dy>h || !boxes.length) fail(text);
        const tips = [[tx,ty],...more];
        if (tips.some(([u,v]) => u<0 || u>=w || v<0 || v>=h)) fail('target '+text);
        if (frame.routes?.[i]) {
          const ends = frame.routes[i].map(path => path.at(-1));
          if (JSON.stringify(ends)!==JSON.stringify(tips)) fail('branches '+text);
        }
        for (const [u,v,r,s] of boxes) {
          let erased=0;
          for(let row=v;row<v+s;row++) for(let col=u;col<u+r;col++) {
            const k=row*w+col;
            allowed[k]=1;
            if (a[k]!==b[k]) erased++;
          }
          if (erased<30) fail('missing mask '+text);
        }
      });
      if (a.some((pixel,k)=>pixel!==b[k] && !allowed[k])) fail('change outside text');
      entries.push([f.closest('.page-section').id.slice(5),labels.length]);
    }
    return entries;
  });
  assert.deepEqual(routes.map(r=>r[1]),counts);
  console.log('PASS',edition,'offline image decoding, masks, routes, text and JPG fallbacks');
  return routes;
}

async function geometry(app, n) {
  const errors = await app.evaluate((el,n) => {
    const board=el.querySelector('.fs-board').getBoundingClientRect();
    const frame=BBRespiratoryFigures[n], errors=[];
    const slots=[...el.querySelectorAll('.fs-slot')].map(node=>node.getBoundingClientRect());
    const centers=slots.map(r=>[r.x+r.width/2,r.y+r.height/2]);
    for (const [i,[x,y]] of centers.entries()) {
      const [u,v]=frame.centers[i];
      if (Math.hypot(x-board.left-u*board.width/360,y-board.top-v*frame.width*board.height/(360*frame.height))>1) errors.push(['position',i]);
      for(let j=0;j<i;j++) if(Math.hypot(x-centers[j][0],y-centers[j][1])<slots[i].width-1) errors.push(['overlap',i,j]);
    }
    const groups=el.querySelectorAll('.fs-guides g');
    if(groups.length!==slots.length) errors.push(['guides']);
    groups.forEach((g,i)=>{
      const [, , , , ,tx,ty,,more=[]]=frame.labels[i];
      const tips=[[tx,ty],...more];
      const traces=g.querySelectorAll('.fs-trace');
      if(traces.length!==tips.length) errors.push(['branches',i]);
      traces.forEach((path,j)=>{
        const m=path.getScreenCTM();
        const point=path.points ? [...path.points].at(-1) : new DOMPoint(path.cx.baseVal.value,path.cy.baseVal.value);
        const {x,y}=point.matrixTransform(m);
        const [u,v]=tips[j];
        if(Math.hypot(x-board.left-u*board.width/frame.width,y-board.top-v*board.height/frame.height)>1) errors.push(['tip',i,j]);
      });
      for(const path of g.querySelectorAll('polyline')) {
        const points=[...path.points].map(p=>p.matrixTransform(path.getScreenCTM()));
        for(let k=1;k<points.length;k++) {
          const {x,y}=points[k-1], dx=points[k].x-x,dy=points[k].y-y;
          centers.forEach(([cx,cy],j)=>{
            if(i===j)return;
            const t=Math.max(0,Math.min(1,((cx-x)*dx+(cy-y)*dy)/(dx*dx+dy*dy||1)));
            if(Math.hypot(cx-x-t*dx,cy-y-t*dy)<slots[j].width/2)errors.push(['cross',i,j]);
          });
        }
      }
    });
    return errors;
  },n);
  assert.deepEqual(errors,[],'17.'+n+' marker geometry '+JSON.stringify(errors));
}

async function exercise(browser, url, edition, mobile) {
  const viewport=mobile?{width:390,height:844}:{width:1440,height:900};
  const ctx=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'});
  const page=await ctx.newPage();
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(30000);
  try {
    await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(url).origin?r.continue():r.abort());
    await page.goto(url);
    await page.evaluate(async()=>{
      await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
    });
    await page.waitForFunction(()=>navigator.serviceWorker.controller);
    await ctx.setOffline(true);
    await page.reload();
    await page.waitForSelector('.fs-app');
    const routes=await verifyGallery(page,edition);
    const figures=page.locator('figure[data-atlas]');
    for(const [index,[route,count]] of routes.entries()) {
      const n=index+1;
      await page.goto(url+'#'+route);
      const app=figures.nth(index).locator('.fs-app');
      const img=app.locator('img');
      const click=async node=>mobile?node.tap():node.click();
      const action=id=>click(app.locator('.fs-'+id));
      const capture=async (type,node=app)=>{
        if(shots)await node.screenshot({path:shots+'/'+edition+'-'+viewport.width+'-17.'+n+'-'+type+'.png'});
      };
      await img.scrollIntoViewIfNeeded();
      // The lesson retains native lazy loading. Wait for the selected source
      // after moving to a section that was previously hidden.
      await page.waitForFunction(n=>{
        const node=document.querySelector('figure[data-atlas="'+n+'"] .fs-board img');
        return node?.complete && node.naturalWidth && node.currentSrc.endsWith('/figura-17-'+n+'.png');
      },n);
      assert(await img.evaluate(async node=>{await node.decode();return node.currentSrc===new URL(node.closest('figure').dataset.src,location.href).href}));
      await capture('imagine');
      await action('learn');
      await click(app.locator('.fs-label').first());
      await app.locator('.fs-ring').first().waitFor();
      if(mobile) {
        await action('forward');
        assert.equal(await app.locator('.fs-note .fs-term').innerText(),await app.locator('.fs-label').nth(1).getAttribute('title'));
        await action('back');
      }
      await capture('invata');
      await app.evaluate((el,n)=>{
        const frame=BBRespiratoryFigures[n];
        const labels=[...el.querySelectorAll('.fs-label')];
        labels.forEach((b,i)=>{
          if(b.getAttribute('aria-pressed')!=='true')b.click();
          const [text,,,,,tx,ty,,more=[]]=frame.labels[i];
          if(b.title!==text)throw Error('Wrong label: '+text);
          const rings=[...el.querySelectorAll('.fs-ring')];
          const board=el.querySelector('.fs-board').getBoundingClientRect();
          if(rings.length!==1+more.length)throw Error('Wrong tip count: '+text);
          [[tx,ty],...more].forEach(([x,y],j)=>{
            const r=rings[j].getBoundingClientRect();
            if(Math.hypot(r.x+r.width/2-board.x-x*board.width/frame.width,r.y+r.height/2-board.y-y*board.height/frame.height)>1.5)throw Error('Misaligned: '+text);
          });
        });
      },n);
      await action('test');
      assert.equal(await app.locator('.fs-slot').count(),count);
      assert.equal(await img.isVisible(),false);
      assert(await app.locator('.fs-art').evaluate((node,n)=>node.style.backgroundImage.includes('/test-17-'+n+'.png'),n));
      await capture('test');
      await geometry(app,n);
      await action('full');
      const full=page.locator('dialog[open] .fs-app');
      await full.waitFor();
      assert.equal(await full.locator('..').getAttribute('aria-label'),'Figura 17.'+n+'.');
      await click(full.locator('.fs-plus'));
      assert.equal(await full.locator('.fs-fit').innerText(),'150%');
      await geometry(full,n);
      await page.setViewportSize({...viewport,width:viewport.width-30});
      await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      await geometry(full,n);
      await page.setViewportSize(viewport);
      await click(full.locator('.fs-fit'));
      await capture('complet',page);
      await click(full.locator('.fs-full'));
      await app.waitFor();
      if(mobile) {
        await click(app.locator('.fs-chip[data-i="1"]'));
        assert.equal(await app.locator('.fs-slot[data-i="1"]').getAttribute('aria-pressed'),'true');
        await action('undo');
      }
      const fill=wrong=>app.evaluate((el,wrong)=>{
        const slots=[...el.querySelectorAll('.fs-slot')];
        const chips=[...el.querySelectorAll('.fs-chip')].sort((a,b)=>a.dataset.i-b.dataset.i);
        // Use equivalent answers in reverse order when a name occurs in several panels.
        const available=chips.filter(b=>!b.hidden).reverse();
        for(const [i,s] of slots.entries()){
          if(s.disabled)continue;
          if(!el.classList.contains('fs-sequential'))s.click();
          const text=chips[wrong && i<2 ? 1-i : i].textContent;
          const at=available.findIndex(b=>b.textContent===text);
          if(at<0) throw Error('Missing answer: '+text);
          available.splice(at,1)[0].click();
        }
      },wrong);
      await fill(true);
      assert.equal(await app.locator('[data-state=wrong]').count(),2);
      assert.equal(await app.locator('.fs-note .fs-term').innerText(),await page.evaluate(n=>BBRespiratoryFigures[n].labels[0][0],n));
      await capture('evaluare');
      await action('forward');
      await action('solve');
      assert(await img.isVisible());
      assert.equal(await app.locator('.fs-overlay').isVisible(),false);
      await action('retry');
      assert.equal(await app.locator('.fs-slot:enabled').count(),2);
      await fill(false);
      assert.equal(await app.locator('[data-state=right]').count(),count);
      await action('image');
      assert(await img.isVisible());
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      console.log('PASS',edition,viewport.width,'17.'+n,count);
    }
    assert.deepEqual(errors,[]);
  } finally {await ctx.close()}
}

const browser=await chromium.launch();
try {
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  for (const variant of ['', 'nou/']) {
    const url='http://127.0.0.1:'+server.address().port+prefix+variant+chapter;
    for(const mobile of [true,false])await exercise(browser,url,variant?'nou':'principal',mobile);
  }
} finally {
  await browser.close();
  await new Promise(done=>server.close(done));
}
