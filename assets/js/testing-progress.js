/* Quiz state and attempt history are owned by the shared BioMed runtime. */
(() => {
  'use strict';
  const { $, $$, on, fmt, date, byId, total, state, cleanup, toggleMore }=BBTesting;
  const owner=()=>BBUserStorage.owner();
  const form=$('#simulation-form');
  function rows(){
    for(const el of $$('[data-row]')){
      const id=+el.dataset.row, c=byId.get(id), q=state.progress.get(id), current=q?.current;
      const verified=current?.verified, count=current?.total??c.total;
      const done=current&&verified===count;
      const stat=$('.stat',el);
      el.dataset.stage=done?'done':!current?'unknown':verified?'active':'new';
      const progress=current?verified+' din '+count+' verificate în parcurgerea curentă':count+' de grile';
      stat.title='Statistici · '+c.name+' · '+progress;
      stat.setAttribute('aria-label',stat.title);
      $('.fraction',el).textContent=current&&(verified||q?.summary?.distinct)?fmt(verified)+' / '+fmt(count):fmt(count)+' de grile';
      $('.ring circle',el).style.strokeDasharray=(verified?100*verified/count:0)+' 100';
      const mistakes=q?.mistakeIds?.length;
      const fix=$('.fix',el);
      fix.hidden=!mistakes;
      if(mistakes){
        const label=mistakes+(mistakes===1?' greșeală':' greșeli');
        $('b',fix).textContent=label;
        fix.title='Corectează '+label+' · '+c.name;
        fix.setAttribute('aria-label',fix.title);
      }
      const accuracy=$('.accuracy',el);
      accuracy.textContent=state.results.get(id)||'';
      accuracy.hidden=!accuracy.textContent;
    }
  }
  function report(){
    const available=state.status==='ready';
    const msg=state.status==='error'?'Progres indisponibil':'Se încarcă progresul…';
    const checks=state.daily.reduce((sum,d)=>sum+d.attempts,0);
    $('#lifetime').hidden=!available;
    $('#pending').hidden=available&&!state.temporary;
    $('#pending').textContent=available?'Istoric temporar':msg;
    $('#testing-activity').hidden=!available||!checks;
    if(available){
      const distinct=state.distinct;
      $('[data-distinct]').textContent=fmt(distinct);
      $('#bank-size').textContent=fmt(total);
      const label=fmt(distinct)+' din '+fmt(total)+' de grile distincte parcurse';
      $('#overall').max=total;$('#overall').value=distinct;
      $('#lifetime').setAttribute('aria-label',label+'. Deschide statisticile');
      $('#lifetime').title='Fiecare grilă se numără o singură dată, inclusiv după resetarea setului.';
      const max=Math.max(1,...state.daily.map(d=>d.attempts));
      $('#activity').innerHTML=`<span class="days-label"><span>Ultimele 30 de zile</span><b>${fmt(checks)} ${checks===1?'verificare':'verificări'}</b></span>
        <span class="bars testing-activity-strip">${state.daily.map(d=>`<span class="testing-activity-day${d.attempts?' is-active':''}" title="${date(d.date,true)} · ${d.attempts} verificări"><i style="--level:${d.attempts/max}"></i></span>`).join('')}</span>`;
      $('#daily-table').innerHTML=state.daily.map(d=>`<tr><th scope="row">${date(d.date,true)}</th><td>${d.attempts}</td></tr>`).join('');
    }else{
      $('#daily-table').replaceChildren();
      $('[data-distinct]').textContent='';$('#overall').removeAttribute('value');
      $('#activity').replaceChildren();$('#lifetime').removeAttribute('aria-label');
    }
    $('#try-again').hidden=state.status!=='error';
  }
  function paint(status,lifetime,recent){
    state.status=status;
    state.progress=new Map((lifetime?.quizzes||[]).map(q=>[q.chapterNum,q]));
    state.results=new Map();
    for(const run of lifetime?.runs||[])if(run.initialComplete && run.isCurrent && run.correction){
      const adjusted=run.correct+run.correction.corrected;
      state.results.set(run.chapterNum,'Inițial '+run.correct+'/'+run.total+(run.correction.roundCount?' · După corectare '+adjusted+'/'+run.total:''));
    }
    state.distinct=lifetime?.summary.distinct;
    state.daily=recent?.daily||[];
    state.temporary=lifetime?.canPersist===false;
    rows();report();
    document.body.dataset.analyticsReady=String(status==='ready');
    document.body.dataset.progress=status;
  }
  const api=window.BBQuizAnalytics;
  let serial=0,activeOwner=owner(),timer;
  async function refresh(){
    clearTimeout(timer);
    const stamp=++serial,currentOwner=owner();
    if(activeOwner!==currentOwner){activeOwner=currentOwner;paint('loading');}
    let lifetime,recent;
    try{
      [lifetime,recent]=await Promise.all(['all',30].map(days=>api.getReport({chapterNum:null,days})));
      if(!Number.isFinite(lifetime.summary.distinct)||recent.daily.length!==30)throw Error();
    }catch{if(stamp===serial&&currentOwner===owner())paint('error');return;}
    if(stamp===serial&&currentOwner===owner())paint('ready',lifetime,recent);
  }
  paint('loading');
  if(api)cleanup.push(api.subscribe(()=>{clearTimeout(timer);timer=setTimeout(refresh,60);}));
  cleanup.push(()=>{clearTimeout(timer);serial++;});
  on(document,'bb:cache-owner-change',refresh);
  on(document,'visibilitychange',()=>{if(!document.hidden)refresh();});
  on($('#try-again'),'click',refresh);
  const previous=history.state?.bio;
  if(previous?.owner===owner()){
    state.select(previous.ids);
    form.elements.minutes.value=previous.minutes;
  }
  on(document,'click',e=>{
    const a=e.target.closest('a[href]');
    if(!a||e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||a.target==='_blank'||a.getAttribute('href').startsWith('#'))return;
    const position={id:a.id,href:a.href,top:scrollY,offset:a.getBoundingClientRect().top};
    history.replaceState({...history.state,bio:{...position,owner:owner(),ids:state.selected,minutes:form.elements.minutes.value}},'');
    history.scrollRestoration='manual';
  },{capture:true});
  on(window,'pageshow',async ()=>{
    const saved=history.state?.bio;
    const refreshed=refresh();
    if(!saved)return;
    history.replaceState({...history.state,bio:null},'');
    await Promise.race([Promise.all([document.fonts.ready,refreshed]),new Promise(resolve=>setTimeout(resolve,450))]);
    requestAnimationFrame(()=>{
      if(document.hidden||window.BBTesting.state!==state)return;
      const el=(saved.id&&document.getElementById(saved.id))||$$('a').find(a=>a.href===saved.href);
      const box=el?.closest('.actions');
      if(box?.hidden)toggleMore($('.more',box.parentElement));
      el?.focus({preventScroll:true});
      // A late correction link above the target may change the document height.
      const offset=el?.closest('[data-row]') && Number.isFinite(saved.offset);
      const top=offset?scrollY+el.getBoundingClientRect().top-saved.offset:saved.top;
      scrollTo({left:0,top,behavior:'instant'});
      history.scrollRestoration='auto';
    });
  });
  refresh();
})();
