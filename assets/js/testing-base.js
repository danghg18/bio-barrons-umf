/* Classic scripts share the registry without copying it to window or changing its URLs. */
window.BBTesting?.destroy();
window.BBTesting = (() => {
  'use strict';
  const $ = (s, root=document) => root.querySelector(s);
  const $$ = (s,root=document) => [...root.querySelectorAll(s)];
  const controller = new AbortController();
  const on = (el,type,fn,opts={}) => el.addEventListener(type,fn,{...opts,signal:controller.signal});
  const cleanup = [];
  const site = path => (document.body.dataset.previewRoot || '') + path;
  const asset = path => (document.body.dataset.assetBase || '') + path;
  const stats = (id,tab) => site('statistici.html'+(id?'?capitol='+id:'')+(tab?'&fila='+tab:''));
  const esc = BBSimulationUI.html;
  const fmt = n => Number(n).toLocaleString('ro-RO');
  const pad = n => String(n).padStart(2,'0');
  const date = (key,long=false) => new Date(key+'T12:00:00').toLocaleDateString('ro-RO',{day:'numeric',month:long?'long':'short'});
  const symbol = {
    out:'M6 18 18 6M6 6h12v12',
    chart:'M4 20v-6m6 6V5m6 15V9m5 11V3', more:'M5 11a1 1 0 1 1 0 2 1 1 0 1 1 0-2m7 0a1 1 0 1 1 0 2 1 1 0 1 1 0-2m7 0a1 1 0 1 1 0 2 1 1 0 1 1 0-2',
    book:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
    check:'M4 12l5 5L20 6', plus:'M4 12h16M12 4v16', history:'M3 4v6h6M3 10a9 9 0 1 1 1 7m8-10v5l4 2',
    retry:'M3 5v6h6M3 11a9 9 0 1 1 2 7',
    swap:'M3 8h18l-5-5m5 13H3l5 5'
  };
  const icon = name => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${symbol[name]}"/></svg>`;
  const bank = new Map(BB_QUIZ_INDEX.map(e=>[e.chapterNum,e]));
  function join(items,collection=false) {
    return items.filter(c=>c.done&&bank.has(c.num)).map(c=>{
      const q=bank.get(c.num);
      return {id:c.num,name:c.name,group:c.cat,collection,total:q.questions.length,lesson:collection?null:site(c.url),quiz:site(q.url)};
    });
  }
  const chapters=join(CHAPTERS), extra=join(BIO_SITE.quizCollections,true), all=chapters.concat(extra);
  const byId=new Map(all.map(c=>[c.id,c]));
  const groups=[...new Set(chapters.map(c=>c.group))].map(name=>({name,items:chapters.filter(c=>c.group===name)}));
  const sum=items=>items.reduce((n,c)=>n+c.total,0);
  const total=sum(all);
  const num = c => c.collection?icon('swap'):pad(c.id);
  const state={progress:new Map(),daily:[],status:'loading',motion:false};
  function motion(start) {
    if(!window.gsap)return;
    const media=gsap.matchMedia();
    media.add({wide:'(min-width: 1000px)',compact:'(max-width: 999px)',reduce:'(prefers-reduced-motion: reduce)'},ctx=>{
      if(ctx.conditions.reduce)return;
      state.motion=true;
      const dispose=start?.(ctx.conditions.wide);
      return ()=>{state.motion=false;dispose?.();};
    },document.body);
    cleanup.push(()=>media.revert());
  }
  function chapter(c){
    const id=c.id, name=esc(c.name);
    return `<article class="row testing-chapter-row" data-row="${id}">
      <button class="more" title="Lecție, greșeli și istoric" aria-expanded="false" aria-controls="actions-${id}" aria-label="Opțiuni pentru ${name}">
        <span class="num">${num(c)}${icon('more')}</span>
        <svg class="ring" viewBox="0 0 42 42" aria-hidden="true"><circle cx="21" cy="21" r="19.5" pathLength="100"/></svg>
      </button>
      <div class="actions" id="actions-${id}" hidden>
        ${c.lesson?`<a id="lesson-${id}" href="${c.lesson}">${icon('book')}Deschide lecția</a>`:''}
        <a id="errors-${id}" href="${stats(id,'greseli')}">${icon('check')}Greșeli</a>
        <a id="history-${id}" href="${stats(id,'istoric')}">${icon('history')}Istoric</a>
        <div class="accuracy"></div>
      </div>
      <a class="start lab-item lab-item-done" data-chapter="${id}" id="testing-quiz-${id}" href="${c.quiz}"><span class="name lab-item-title">${name}</span><span class="lab-item-tags sr">${c.total} de grile</span></a>
      <a class="stat testing-row-progress testing-stats-link" id="testing-stats-${id}" href="${stats(id)}" aria-label="Statistici pentru ${name}">
        ${icon('chart')}<span class="fraction">${c.total} grile</span>
      </a>
      <a class="fix" id="testing-practice-${id}" href="${c.quiz}?mod=greseli" hidden>
        <span>${icon('retry')}<b></b></span>
      </a>
      <button class="add" title="Adaugă la test" data-add="${id}" aria-pressed="false" aria-label="Adaugă la test · ${name}">${icon('plus')}${icon('check')}</button>
    </article>`;
  }
  function section(g,row){
    return `<section class="group testing-category"><h2>${esc(g.name)}</h2><div class="items">${g.items.map(c=>row(c)).join('')}</div></section>`;
  }
  let opened;
  function closeMore(focus=false){
    if(!opened)return;
    const btn=opened;opened=null;
    btn.setAttribute('aria-expanded','false');
    $('#'+btn.getAttribute('aria-controls')).hidden=true;
    if(focus)btn.focus({preventScroll:true});
  }
  function toggleMore(btn){
    const wasOpen=btn===opened;closeMore();
    if(wasOpen)return;
    opened=btn;btn.setAttribute('aria-expanded','true');
    const box=$('#'+btn.getAttribute('aria-controls'));
    box.hidden=false;
    box.classList.toggle('above',btn.getBoundingClientRect().bottom+box.offsetHeight>innerHeight);
  }
  on(document,'click',e=>{
    const btn=e.target.closest('.more');
    if(btn)toggleMore(btn);
    else if(!e.target.closest('.actions'))closeMore();
  });
  on(document,'focusin',e=>{if(opened&&e.target!==opened&&!e.target.closest('.actions'))closeMore();});
  on(document,'keydown',e=>{if(e.key==='Escape')closeMore(true);});
  function mount(grouped,row){
    $('#lab-testing-count').textContent=all.length+' seturi disponibile · '+total+' de grile';
    $('#catalog').innerHTML=grouped;
    $('#collections').innerHTML=extra.map(row).join('');
  }
  return { $, $$, on, esc, site, asset, stats, fmt, icon, pad, date, num, chapters, groups, all, extra, byId, total, state, motion, cleanup, mount, chapter, section, toggleMore, destroy(){controller.abort();cleanup.forEach(fn=>fn());} };
})();
