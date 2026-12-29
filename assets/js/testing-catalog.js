(() => {
  'use strict';
  const { $, $$, asset, groups, byId, chapter, section, icon, mount, esc, on, state, motion, cleanup }=BBTesting;
  mount(groups.map(g=>section(g,chapter)).join(''),chapter);

  const root=$('#lab-testing-catalog'), print=$('#print'), layers=$('#layers'), sheet=$('#sheet');
  const rows=new Map($$('[data-row]').map(row=>[+row.dataset.row,row]));
  const wide=matchMedia('(min-width:1000px)');
  const images=new Map();
  let selected=[], current=null, desired=null, sequence=null, flip=null, ticket=0, frame=0;
  let pointer=null, modality='keyboard', focusedShare=null;
  const tokens=$('#tokens');
  tokens.replaceChildren(...Array.from({length:BBSimulationCore.COUNT},()=>document.createElement('i')));
  const spots=[...tokens.children];

  function picture(id){
    if(images.has(id))return images.get(id);
    const plate=BIO_PLATES[id], node=new Image();
    node.src=asset(plate.file);
    node.alt=plate.caption;
    const pending=node.decode().then(()=>node).catch(()=>{images.delete(id);return null;});
    images.set(id,pending);
    return pending;
  }
  // A cached figure must never retain the opacity or transform of a cancelled tween.
  function settle(){
    if(!sequence)return;
    sequence.progress(1).kill();sequence=null;
  }
  function stopTokens(){
    if(!flip)return;
    flip.progress(1).kill();flip=null;
  }
  function clearPlate(){
    ticket++;desired=null;settle();
    rows.get(current)?.classList.remove('traced');
    current=null;layers.replaceChildren();print.hidden=true;delete print.dataset.chapter;
  }
  async function display(id){
    if(!wide.matches||!BIO_PLATES[id])return;
    if(id===desired)return;
    desired=id;
    const stamp=++ticket;
    if(current===id&&!print.hidden)return;
    const next=await picture(id);
    if(stamp!==ticket||!wide.matches)return;
    settle();
    const previous=$('img',layers);
    rows.get(current)?.classList.remove('traced');
    current=id;print.hidden=false;
    const row=rows.get(id), plate=BIO_PLATES[id], c=byId.get(id);
    row.classList.add('traced');
    print.dataset.chapter=String(id);
    $('figcaption',print).innerHTML=`<a href="${c.lesson+plate.route}" title="${esc(plate.caption)}">Fig. ${plate.figure} · ${esc(c.name)} ${icon('out')}</a>`;
    if(!next){
      layers.textContent='Planșă indisponibilă';desired=null;current=null;
      row.classList.remove('traced');return;
    }
    const marker=$('.num',row);
    if(!previous||!state.motion||previous===next){layers.replaceChildren(next);return;}
    layers.replaceChildren(previous,next);
    sequence=gsap.timeline({defaults:{duration:.17,ease:'power2.out'},onComplete:()=>{
      previous.remove();previous.removeAttribute('style');next.removeAttribute('style');marker.removeAttribute('style');
    }});
    sequence.to(previous,{opacity:0,y:-4},0)
      .fromTo(next,{opacity:0,y:4},{opacity:1,y:0,duration:.19},0)
      .fromTo(marker,{scale:.94},{scale:1},0);
  }
  function highlight(id){
    if(!selected.length)return;
    const part=selected.find(p=>p.chapterNum===id);
    const key=part?.chapterNum??0;
    if(focusedShare===key)return;
    focusedShare=key;
    for(const s of spots)s.classList.toggle('dim',!!part&&+s.dataset.chapter!==id);
    const label=part?esc(byId.get(id).name)+' · '+part.count+' din '+BBSimulationCore.COUNT:
      selected.length+(selected.length===1?' set':' seturi')+' · '+BBSimulationCore.COUNT+' de grile';
    $('#portion').innerHTML=`<span>${label}</span>`;
  }
  function track(target){
    const row=target?.closest('[data-row]');
    const id=row&&!row.hidden?+row.dataset.row:0;
    if(id&&BIO_PLATES[id])display(id);
    highlight(id);
  }
  function sample(){
    frame=0;
    if(!pointer||modality!=='pointer'||!wide.matches)return;
    track(document.elementFromPoint(pointer.x,pointer.y));
  }
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(sample);};
  on(document,'pointermove',e=>{
    if(e.pointerType==='touch'||!wide.matches)return;
    if(pointer?.x===e.clientX&&pointer?.y===e.clientY)return;
    pointer={x:e.clientX,y:e.clientY};modality='pointer';schedule();
  },{passive:true});
  on(window,'scroll',schedule,{passive:true});
  on(document.documentElement,'pointerleave',()=>{pointer=null;if(modality==='pointer')highlight(null);});
  on(document,'keydown',()=>{modality='keyboard';});
  on(document,'focusin',e=>{
    // A programmatic or keyboard focus change can scroll the page under a still pointer.
    // Only keep pointer tracking if the control itself was under the pointer.
    if(!pointer || e.target.matches(':focus-visible') ||
      !e.target.contains(document.elementFromPoint(pointer.x,pointer.y)))modality='keyboard';
    track(e.target);
  });
  on(document,'pointerdown',e=>{if(e.pointerType==='touch')pointer=null;else {pointer={x:e.clientX,y:e.clientY};modality='pointer';track(e.target);}},{passive:true});
  on(root,'click',e=>{
    const button=e.target.closest('[data-add]');
    if(button)state.toggle(+button.dataset.add);
  });

  motion(()=>()=>{settle();stopTokens();});
  function choosePlate(){
    if(!wide.matches){clearPlate();return;}
    const focus=document.activeElement?.closest('[data-row]');
    const initial=focus&&BIO_PLATES[focus.dataset.row]?+focus.dataset.row:3;
    display(initial);
  }
  choosePlate();
  on(window,'pageshow',choosePlate);
  on(wide,'change',choosePlate);
  on(window,'pagehide',()=>{ticket++;desired=null;settle();stopTokens();});
  cleanup.push(()=>{clearPlate();stopTokens();cancelAnimationFrame(frame);images.clear();});

  const palette=['#295343','#ad6352','#726194','#456982','#8a642c','#547967'];
  state.selection=plan=>{
    stopTokens();
    selected=plan;focusedShare=null;
    const n=plan.length, counts=new Map(plan.map(it=>[it.chapterNum,it.count]));
    sheet.hidden=!n;
    const link=$('#quick-test');
    link.setAttribute('aria-label',n?'Test din capitole, '+n+' seturi selectate':'Test din capitole');
    link.classList.toggle('has-selection',n>0);
    for(const [id,row] of rows){
      const button=$('[data-add]',row), amount=counts.get(id);
      button.setAttribute('aria-pressed',String(!!amount));
      button.title=amount?'Elimină din test':'Adaugă la test';
      button.setAttribute('aria-label',button.title+' · '+byId.get(id).name+(amount?', '+amount+' întrebări':''));
      row.classList.toggle('chosen',!!amount);
    }
    if(!n){for(const s of spots)delete s.dataset.chapter;return;}
    const changed=[];
    let i=0;
    for(const part of plan){
      const id=part.chapterNum, color=palette[plan.indexOf(part)%palette.length];
      for(let j=0;j<part.count;j++){
        const s=spots[i++];
        if(+s.dataset.chapter!==id){changed.push(s);s.dataset.chapter=id;}
        s.style.backgroundColor=color;
      }
    }
    highlight(+(document.activeElement?.closest('[data-row]')||$('.row:hover'))?.dataset.row);
    if(changed.length&&state.motion&&wide.matches)flip=gsap.fromTo(changed,{y:3,scaleY:.4},{y:0,scaleY:1,duration:.15,stagger:{amount:.07},clearProps:'transform'});
  };
})();
