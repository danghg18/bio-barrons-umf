(function () {
  'use strict';
  const root = document.getElementById('simulation-builder'); if (!root) return;
  const core=window.BBSimulationCore, store=window.BBSimulationStore, ui=window.BBSimulationUI, storage=window.BBUserStorage;
  const $=id=>document.getElementById(id), entries=(window.BB_QUIZ_INDEX || []).filter(entry=>entry.bankUrl);
  let allocation=[], historyLimit=5, busy=false, failedRun=null;
  const { on, state, all, num, site }=BBTesting;
  const eligible=new Map(entries.map(q=>[q.chapterNum,q]));
  const inputsRoot=$('sim-chapter-list');
  inputsRoot.innerHTML=all.filter(c=>eligible.has(c.id)).map(c=>
    `<label class="choice${c.collection?' separate':''}">
      <input type="checkbox" name="simulation-chapter" value="${c.id}" aria-label="${ui.html(c.name)}" aria-describedby="share-${c.id}">
      <span class="choice-num" aria-hidden="true">${num(c)}</span><span>${ui.html(c.name)}</span>
      <b class="sim-allocation" id="share-${c.id}" data-allocation="${c.id}"></b>
    </label>`).join('');
  const inputs=[...inputsRoot.querySelectorAll('input')];
  inputsRoot.style.setProperty('--rows-per-column',Math.ceil(inputs.length/2));
  const chosen=()=>inputs.filter(i=>i.checked).map(i=>Number(i.value));
  function configure() {
    const ids=chosen(), chapters=entries.filter(entry=>ids.includes(entry.chapterNum));
    $('sim-selection-count').textContent=ids.length ? ids.length+' '+(ids.length===1?'set selectat':'seturi selectate') : '';
    $('sim-select-all').textContent=ids.length===inputs.length?'Deselectează toate':'Selectează toate';
    $('sim-builder-error').hidden=true;
    $('sim-allocation-summary').textContent=core.COUNT+' de grile';
    try {allocation=ids.length ? core.allocate(chapters) : [];}
    catch(error){allocation=[];$('sim-builder-error').hidden=false;$('sim-builder-error').textContent=error.message;}
    root.querySelectorAll('[data-allocation]').forEach(node=>{
      const count=allocation.find(item=>item.chapterNum===Number(node.dataset.allocation))?.count || 0;
      node.dataset.count=count;
      node.innerHTML=count ? count+'<span class="sr">'+(count===1?' întrebare':' întrebări')+'</span>' : '';
    });
    $('sim-start').disabled=busy || !allocation.length;
    state.selected=ids;
    state.selection(allocation);
  }
  state.select=ids=>{
    for(const input of inputs)input.checked=ids.includes(+input.value);
    configure();
  };
  state.toggle=id=>{
    if(busy)return;
    const input=inputs.find(item=>+item.value===id);
    if(input){input.checked=!input.checked;configure();}
  };
  function history() {
    const runs=store.list();
    $('simulation-history').hidden=!runs.length;
    $('sim-history-count').textContent=runs.length?'('+runs.length+')':'';
    $('sim-history-list').innerHTML=runs.slice(0,historyLimit).map(run=>{
      const names=core.archiveEntry(run.archiveId)?.title || [...new Set(run.questions.map(q=>q.chapterName))].join(', ');
      const expired=run.status==='active' && run.deadline!==null && Date.now()>=run.deadline;
      const state=run.status==='completed'?'Nota '+ui.number(run.result.grade):expired?'Timp expirat':'În desfășurare';
      const location=store.locationOf(run.id);
      if(location==='memory')return '<div class="sim-history-entry"><span>Test nesalvat · '+ui.html(names)+'</span><button type="button" class="sim-link-button" data-export-simulation="'+ui.html(run.id)+'">Exportă testul</button></div>';
      return '<div class="sim-history-entry"><a class="sim-history-row" href="'+site('simulare.html?test=')+encodeURIComponent(run.id)+'"><span><strong>'+new Date(run.startedAt).toLocaleString('ro-RO',{dateStyle:'medium',timeStyle:'short'})+'</strong><small>'+ui.html(names)+'</small></span><span>'+state+(location==='tab'?' · Temporar în această filă':'')+'<small>'+(run.status==='completed'||expired?'Vezi rezultatul':'Continuă testul')+' <span aria-hidden="true">↗</span></small></span></a><button type="button" class="sim-link-button" data-delete-simulation="'+ui.html(run.id)+'" aria-label="Șterge testul din '+ui.html(new Date(run.startedAt).toLocaleString('ro-RO'))+'">Șterge</button></div>';
    }).join('');
    $('sim-history-more').hidden=runs.length<=historyLimit;
  }
  on($('sim-history-list'),'click',async event=>{
    const download=event.target.closest('[data-export-simulation]');
    if(download)return ui.exportRun(store.get(download.dataset.exportSimulation));
    const button=event.target.closest('[data-delete-simulation]');
    if(!button)return;
    const owner=storage.owner();
    if(!window.confirm('Ștergi acest test și răspunsurile lui din cont și de pe dispozitivele sincronizate? Celelalte teste, grilele, statisticile și notițele rămân neschimbate.'))return;
    try {await store.remove(button.dataset.deleteSimulation,owner);history();}
    catch(error){$('sim-builder-error').hidden=false;$('sim-builder-error').textContent=error.message;}
  });
  on(inputsRoot,'change',configure);
  on($('sim-select-all'),'click',()=>{const all=chosen().length===entries.length;root.querySelectorAll('[name="simulation-chapter"]').forEach(input=>input.checked=!all);configure();});
  on($('sim-history-more'),'click',()=>{historyLimit+=5;history();});
  on($('simulation-form'),'submit',async event=>{
    event.preventDefault();if(busy || !allocation.length)return;
    if(!window.isSecureContext || !crypto.randomUUID || !navigator.locks?.request) {
      $('sim-builder-error').hidden=false;
      $('sim-builder-error').textContent='Deschide pagina prin HTTPS sau localhost pentru a salva testul.';
      return;
    }
    const controls=[...inputs,$('sim-select-all'),$('sim-duration'),...document.querySelectorAll('[data-add]')];
    controls.forEach(control=>control.disabled=true);
    busy=true;const owner=storage.owner(), ids=chosen(), selectedAllocation=allocation, minutes=Number($('sim-duration').value);
    $('sim-start').disabled=true;$('sim-start').setAttribute('aria-busy','true');$('sim-start').firstChild.textContent='Se pregătește testul… ';$('sim-builder-error').hidden=true;
    try {
      await window.BBAuth?.ready;
      if(owner!==storage.owner())return;
      const run=await ui.start(ids,minutes,selectedAllocation,owner);
      if(owner!==storage.owner())return;
      if(store.locationOf(run.id)==='memory'){
        failedRun=run;$('sim-builder-export').hidden=false;
        throw new Error('Browserul nu a putut păstra testul nici temporar. Exportă-l înainte să închizi pagina. Verifică spațiul disponibil și permisiunile de stocare ale site-ului.');
      }
      failedRun=null;$('sim-builder-export').hidden=true;
      location.href=site('simulare.html?test=')+encodeURIComponent(run.id);
    } catch(error) { if(owner===storage.owner()){$('sim-builder-error').textContent=error.message;$('sim-builder-error').hidden=false;} }
    finally {busy=false;controls.forEach(control=>control.disabled=false);$('sim-start').removeAttribute('aria-busy');$('sim-start').firstChild.textContent='Începe testul ';$('sim-start').disabled=!allocation.length;history();}
  });
  on($('sim-builder-export'),'click',()=>ui.exportRun(failedRun));
  on(document,'bb:cache-owner-change',()=>{state.select([]);$('sim-duration').value='0';failedRun=null;$('sim-builder-export').hidden=true;$('sim-builder-error').hidden=true;history();});
  on(document,'bb:cache-change',history);
  on(document,'bb:simulation-change',history);
  function openHistory() {if(location.hash==='#simulation-history')$('simulation-history').open=true;}
  on(window,'hashchange',openHistory);openHistory();
  on(window,'pageshow',history);
  configure();history();window.BBAuth?.ready.then(()=>storage.simulationsReady()).then(history);
}());
