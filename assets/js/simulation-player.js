(function () {
  'use strict';
  const core=window.BBSimulationCore, store=window.BBSimulationStore, ui=window.BBSimulationUI, storage=window.BBUserStorage;
  const $=id=>document.getElementById(id), id=new URLSearchParams(location.search).get('test');
  let run=null, owner=storage.owner(), epoch=0, nextRevision=0, queue=Promise.resolve(), finishing=false;
  let current=1, page=0;
  function message(text) {$('sim-error').textContent=text;$('sim-error').hidden=!text;}
  function persistence() {
    if(run && storage.flushSimulation('bb.simulation.v1:'+run.id))return;
    const where=run && store.locationOf(run.id);
    $('sim-storage-error').hidden=where!=='tab' && where!=='memory';
    if(!$('sim-storage-error').hidden)$('sim-storage-message').textContent=where==='tab'
      ? 'Testul este salvat doar în această filă. Înainte să o închizi, descarcă o copie.'
      : 'Ultimele modificări sunt doar în memorie. Descarcă o copie înainte să reîncarci sau să închizi pagina.';
  }
  function setPosition() {
    const match=location.hash.match(/^#intrebarea-(\d+)$/), value=Number(match?.[1]);
    current=Number.isInteger(value) && value>=1 && value<=run.questions.length?value:1;page=Math.floor((current-1)/10);
  }
  function controls() {
    if(!run)return;
    const done=run.status==='completed', answered=run.answers.filter(answer=>answer.length).length;
    $('sim-progress').textContent=answered+' / '+run.questions.length+' completate';
    $('sim-submit').hidden=done;$('sim-submit').disabled=finishing;
    $('sim-map').innerHTML=run.questions.map((question,index)=>{
      const value=index+1, filled=run.answers[index].length>0;
      return '<a href="#intrebarea-'+value+'" class="'+(filled?'is-answered ':'')+(value===current?'is-current':'')+'" '+(value===current?'aria-current="step" ':'')+'aria-label="Întrebarea '+value+(filled?', completată':', necompletată')+'">'+value+'</a>';
    }).join('');
    const end=done?run.completedAt:Date.now();
    $('sim-timer').textContent=!done && run.deadline!==null?'Rămas '+ui.duration(run.deadline-Date.now()):'Timp '+ui.duration(end-run.startedAt);
    $('sim-timer').classList.toggle('is-urgent',!done && run.deadline!==null && run.deadline-Date.now()<=300000);
  }
  function sourceLink(question) {
    const entry=core.archiveEntry(question.sourceKey) || core.archiveEntry(run.archiveId);
    if(entry?.pdf) {
      return '<a class="sim-source" target="_blank" rel="noopener noreferrer" href="'+entry.pdf+
        '#page='+Number(question.pdfPage)+'">Subiect și barem · GinaMed (PDF) ↗</a>';
    }
    return '<a class="sim-source" href="'+ui.html(question.sourceUrl)+'#grila-'+question.number+'">Grila '+(question.sourceNumber || question.number)+' din capitol</a>';
  }
  // Keep the submitted snapshot and scores intact. An old review can use a
  // newer explanation only for the exact same question, choices and key.
  let reviewBank;
  async function reviewExplanations(entry) {
    if (!entry || entry.retired) return;
    const saved=run;
    let bank;
    try {
      reviewBank ||= ui.loadBank(entry);
      bank=await reviewBank;
    } catch {
      reviewBank=null;
      return; // Offline without a bank: keep the explanations saved in the run.
    }
    if (run!==saved || bank?.storageKey!==entry.storageKey) return;
    for (const [index,q] of saved.questions.entries()) {
      const current=bank.questions?.[index];
      if (!current || current.id!==q.id || current.prompt!==q.prompt ||
          current.correct?.join('')!==q.correct.join('') ||
          current.options?.length!==q.options.length ||
          !q.options.every((o,i)=>o.letter===current.options[i]?.letter && o.text===current.options[i].text)) continue;
      for (const [i,option] of q.options.entries()) {
        const why=current.options[i].why;
        if (typeof why!=='string' || !why || why===option.why) continue;
        const paragraph=$('sim-option-'+index+'-'+option.letter)?.querySelector('p');
        if (paragraph) paragraph.innerHTML=window.BBRenderAnswerExplanation(why,ui.html);
      }
    }
  }
  function renderQuestions() {
    if(!run)return;
    const done=run.status==='completed';
    $('sim-instruction').textContent=done?'Revizuirea testului: verde = selectată corect, galben = răspuns corect omis, roșu = selectată în plus.':'Bifează variantele alese. Poți reveni la orice întrebare înainte de predare.';
    $('sim-questions').innerHTML=run.questions.slice(page*10,page*10+10).map((question,offset)=>{
      const index=page*10+offset, selected=run.answers[index];
      const options=question.options.map(option=>{
        const checked=selected.includes(option.letter), correct=question.correct.includes(option.letter);
        const state=done?(correct?(checked?'Selectată corect':'Răspuns corect omis'):(checked?'Selectată în plus':'Neselectată corect')):'';
        const className=done?(correct?(checked?'is-correct':'is-missed'):(checked?'is-extra':'')):'';
        const description='sim-option-'+index+'-'+option.letter;
        const explanation = done
          ? '<div class="sim-explanation" id="'+description+'"><strong>'+state+'</strong>' +
            (option.why ? '<p>'+window.BBRenderAnswerExplanation(option.why, ui.html)+'</p>' : '') +
            (option.added ? '<p>'+window.BBRenderAnswerExplanation(option.added, ui.html)+'</p>' : '') +
            '</div>'
          : '';
        return '<div class="sim-option-wrap '+className+'"><label class="sim-option"><input type="checkbox" data-index="'+index+'" value="'+option.letter+'" '+(checked?'checked ':'')+(done||finishing?'disabled ':'')+(done?'aria-describedby="'+description+'" ':'')+'><span class="sim-letter" aria-hidden="true">'+option.letter+'</span><span>'+ui.html(option.text)+'</span></label>'+explanation+'</div>';
      }).join('');
      return '<article class="sim-question" id="intrebarea-'+(index+1)+'" tabindex="-1"><div class="sim-question-head"><span>Întrebarea '+(index+1)+'</span><span>'+ui.html(question.chapterName)+'</span></div><fieldset><legend>'+ui.html(question.prompt)+'</legend><div class="sim-options">'+options+'</div></fieldset>'+(done?'<p class="sim-question-score">'+ui.number(run.result.scores[index],2)+' / 1 punct · Barem: '+ui.html(question.correct.join(', '))+' · Ai ales: '+ui.html(selected.join(', ')||'niciun răspuns')+'</p>'+sourceLink(question):'')+'</article>';
    }).join('');
    $('sim-pagination').innerHTML=Array.from({length:Math.ceil(run.questions.length/10)},(_,index)=>'<a class="sim-secondary" href="#intrebarea-'+(index*10+1)+'" '+(index===page?'aria-current="page"':'')+'>'+ (index*10+1)+'–'+Math.min(run.questions.length,index*10+10)+'</a>').join('');
    controls();
    if (done) reviewExplanations(core.archiveEntry(run.archiveId));
  }
  function renderResult() {
    const done=run?.status==='completed';$('sim-result').hidden=!done;
    if(!done){$('sim-result').replaceChildren();return;}
    const result=run.result;
    const archived=core.archiveEntry(run.archiveId);
    const ongoing=run.archiveId && store.list().some(item=>item.archiveId===run.archiveId && item.status==='active');
    $('sim-result').innerHTML='<div class="sim-grade-block"><div><p class="sim-kicker">Test predat</p><h2 id="sim-result-title">Nota de antrenament — Biologie</h2><p>Reguli din 2023 · Ponderi egale · Formula detaliată pentru 2026 neconfirmată</p></div><div class="sim-grade">'+ui.number(result.grade)+'<span>din 10</span></div></div><div class="sim-result-facts"><span><strong>'+ui.number(result.points)+'</strong> din '+run.questions.length+' de puncte</span><span><strong>'+ui.duration(run.completedAt-run.startedAt)+'</strong> timp de lucru</span><span><strong>'+result.full+'</strong> integral</span><span><strong>'+result.partial+'</strong> parțial</span><span><strong>'+result.zero+'</strong> cu zero</span></div><div class="sim-result-actions"><button id="sim-repeat" type="button" class="sim-primary">' + (ongoing?'Continuă testul':archived?'Refă subiectul':'Test nou cu aceleași capitole') + '</button><a href="testare.html#simulation-history" class="sim-secondary">Testele mele</a><button id="sim-result-export" type="button" class="sim-link-button">Exportă rezultatul</button></div>';
    $('sim-result-export').addEventListener('click',()=>ui.exportRun(run));
    if (archived?.retired) { $('sim-repeat').remove(); return; }
    $('sim-repeat').addEventListener('click',async()=>{
      const ticket=epoch, previous=run, button=$('sim-repeat');button.disabled=true;message('');
      try{
        const next=previous.archiveId ? await ui.startArchive(previous.archiveId,owner) : await ui.start(previous.allocation.map(item=>item.chapterNum),previous.minutes,null,owner);
        if(ticket!==epoch)return;
        if(store.locationOf(next.id)==='memory')throw new Error('Browserul nu poate păstra testul nou nici temporar. Verifică spațiul disponibil și permisiunile de stocare ale site-ului.');
        location.href='simulare.html?test='+encodeURIComponent(next.id);
      }catch(error){if(ticket===epoch){message(error.message);button.disabled=false;}}
    });
  }
  function refresh() {
    epoch++;owner=storage.owner();run=id?store.get(id):null;finishing=false;
    $('sim-confirm').close();message('');
    $('sim-workspace').hidden=!run;$('sim-unavailable').hidden=!!run;
    if(!run){$('sim-questions').replaceChildren();$('sim-map').replaceChildren();$('sim-subtitle').textContent='';renderResult();persistence();return;}
    nextRevision=run.revision;setPosition();
    const names=[...new Set(run.questions.map(question=>question.chapterName))];
    const entry=core.archiveEntry(run.archiveId);
    const subtitle=entry?.retired ? 'Simulări 2023–2026' : entry ? entry.monthName+' '+entry.year+' · '+entry.specialty : names.join(' · ');
    $('sim-subtitle').textContent=run.questions.length+' de întrebări · '+subtitle;
    const back=document.querySelector('.sim-page-heading a');
    if(entry && back) {
      back.href=entry.retired ? 'testare.html#simulation-history' : 'testare.html#an-'+entry.year;
      back.textContent=entry.retired ? '← Înapoi la testele mele' : '← Înapoi la subiecte';
      document.querySelector('.sim-page-heading h1').textContent=entry.kind+' · Biologie';
      document.title=entry.title+' · BioMed';
    }
    renderResult();renderQuestions();persistence();tick();
    if(run.syncConflicts?.length)message('Au existat modificări concurente pe două dispozitive. Sunt afișate răspunsurile sincronizate; variantele sunt păstrate în exportul testului. Poți verifica răspunsurile înainte de predare.');
  }
  function edit(operation) {
    if(!run || run.status==='completed')return;
    const ticket=epoch, expected=nextRevision++, expectedOwner=owner;
    queue=queue.then(async()=>{
      if(ticket!==epoch)return;
      try{
        const updated=await store.update(id,expected,expectedOwner,operation);
        if(ticket!==epoch)return;
        run=updated;
        if(!run.syncConflicts?.length)message('');
        if(run.status==='completed'){
          finishing=false;$('sim-confirm').close();renderResult();renderQuestions();$('sim-result').focus();
        } else controls();
        persistence();
      }catch(error){
        if(ticket!==epoch)return;
        refresh();message(error.message);
      }
    });
  }
  function finish() {
    if(!run || run.status!=='active' || finishing)return;
    finishing=true;$('sim-submit').disabled=true;$('sim-confirm-submit').disabled=true;
    $('sim-questions').querySelectorAll('input').forEach(input=>input.disabled=true);
    edit({type:'finish'});
  }
  function tick() {
    if(!run)return;
    const done=run.status==='completed', now=Date.now();
    $('sim-timer').textContent=!done && run.deadline!==null?'Rămas '+ui.duration(run.deadline-now):'Timp '+ui.duration((done?run.completedAt:now)-run.startedAt);
    $('sim-timer').classList.toggle('is-urgent',!done && run.deadline!==null && run.deadline-now<=300000);
    if(!done && run.deadline!==null && now>=run.deadline)finish();
  }
  $('sim-questions').addEventListener('change',event=>{
    const input=event.target.closest('input[data-index]');if(!input || finishing)return;
    const index=Number(input.dataset.index), selected=[...input.closest('fieldset').querySelectorAll('input:checked')].map(node=>node.value);
    edit({type:'answer',index,selected});
  });
  $('sim-submit').addEventListener('click',async()=>{
    await queue;if(!run || run.status==='completed' || finishing)return;
    const unanswered=run.answers.filter(answer=>!answer.length).length;
    $('sim-confirm-copy').textContent=unanswered?'Ai '+unanswered+' '+(unanswered===1?'întrebare fără răspuns. Aceasta primește':'întrebări fără răspuns. Acestea primesc')+' zero puncte.':'Ai răspuns la toate cele '+run.questions.length+' de întrebări.';
    $('sim-confirm-submit').disabled=false;$('sim-confirm').showModal();
  });
  $('sim-cancel').addEventListener('click',()=>$('sim-confirm').close());
  $('sim-confirm-submit').addEventListener('click',finish);
  $('sim-export').addEventListener('click',async()=>{
    const ticket=epoch;
    await queue;
    if(ticket===epoch)ui.exportRun(run);
  });
  window.addEventListener('hashchange',async()=>{
    await queue;if(!run)return;setPosition();renderQuestions();
    $('intrebarea-'+current)?.focus();
  });
  document.addEventListener('bb:cache-owner-change',refresh);
  document.addEventListener('bb:sync-change',persistence);
  document.addEventListener('bb:simulation-change',persistence);
  // The cache already contains our own edit while its Web Lock is still held.
  // Compare only after the editor has applied that revision to the page.
  function answerState(value) {
    return window.BBPersonalRecords.stable([
      value.status,value.answers,value.deadline,value.completedAt,value.submissionId,
      value.result,value.syncConflicts || []
    ]);
  }
  document.addEventListener('bb:cache-change',async event=>{
    if(storage.owner()!==owner){refresh();return;}
    if(event.detail?.key && event.detail.key!=='bb.simulation.v1:'+id)return;
    const ticket=epoch;
    await queue;
    if(ticket!==epoch || storage.owner()!==owner)return;
    const latest=id?store.get(id):null;
    if(!run || !latest){if(latest!==run)refresh();return;}
    persistence();
    if(answerState(latest)===answerState(run)){
      // Sync metadata and JSON property order can change without altering
      // answers. Keep focus, the confirmation dialog and queued edits intact.
      if(nextRevision===run.revision)nextRevision=latest.revision;
      run.revision=latest.revision;
      run.answerEdits=latest.answerEdits;
      run.syncConflicts=latest.syncConflicts;
      return;
    }
    refresh();
    if(run && !run.syncConflicts?.length)message(run.status==='completed'
      ? 'Testul a fost predat. Vezi rezultatul salvat.'
      : 'Răspunsurile salvate s-au schimbat. Verifică variantele afișate înainte de predare.');
  });
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')tick();});
  window.addEventListener('pageshow',()=>{if(run)refresh();});
  window.addEventListener('beforeunload',event=>{if(run && store.locationOf(run.id)==='memory'){event.preventDefault();event.returnValue='';}});
  if (store && core && ui) $('sim-workspace').dataset.playerMounted='true';
  setInterval(tick,1000);
  Promise.resolve(window.BBAuth?.ready).then(()=>storage.simulationsReady()).then(refresh);
}());
