/* Browsing years does not start the clock. Each specialty has its own history. */
(() => {
  'use strict';
  const { $, $$, on, cleanup, site } = BBTesting;
  const root = $('#archive');
  const { archive, archiveEntry } = BBSimulationCore;
  const store = BBSimulationStore, ui = BBSimulationUI;
  const years = [...new Set(archive.map(entry => entry.year))];
  const fromHash = () => years.findIndex(year => location.hash === '#an-' + year);
  let current = Math.max(0, fromHash());

  function panel(year, i) {
    const papers = archive.filter(entry => entry.year === year);
    const sessions = [...new Map(papers.map(entry => [entry.monthName, entry])).values()];
    return `<div role="tabpanel" id="an-${year}" aria-labelledby="archive-tab-${year}"
        tabindex="0" ${i === current ? '' : 'hidden'}>
      ${sessions.map(({monthName:month, kind}) => `<div class="archive-month">
        <h3 id="archive-${year}-${month}">${kind}<span class="archive-date"> ${month}<span class="sr"> ${year}</span></span></h3>
        <ul aria-labelledby="archive-${year}-${month}">
          ${papers.filter(entry => entry.monthName === month).map(entry => `
            <li data-simulation="${entry.id}">
              <button type="button" class="archive-start">
                <span class="archive-name">${entry.specialty}</span>
                <span class="archive-count">${entry.count} de grile</span>
              </button>
              <a class="archive-grade" hidden></a>
            </li>`).join('')}
        </ul>
      </div>`).join('')}
    </div>`;
  }

  root.setAttribute('aria-labelledby', 'archive-title');
  root.innerHTML = `
    <div class="archive-heading">
      <h2 id="archive-title">Subiecte din <em>anii trecuți</em></h2>
      <p class="archive-status">Biologie · UMF Cluj</p>
    </div>
    <div class="archive-file">
      <div class="t-tabs" role="tablist" aria-label="Anul subiectelor">
        <span class="t-tabs-pill" aria-hidden="true">
          <svg viewBox="0 0 106 48" preserveAspectRatio="none"><path fill="currentColor" d="M0 48Q9 48 9 37V18Q9 0 27 0H79Q97 0 97 18V37Q97 48 106 48Z"/></svg>
        </span>
        ${years.map((year, i) => `<button type="button" class="t-tab" role="tab"
          id="archive-tab-${year}" aria-controls="an-${year}"
          aria-selected="${i === current}" tabindex="${i === current ? 0 : -1}">${year}</button>`).join('')}
      </div>
      <div class="archive-panels">${years.map(panel).join('')}</div>
    </div>
    <div class="archive-info">
      <p>Cronometrul pornește automat, fără limită de timp. <span id="archive-storage"></span></p>
      <p id="archive-error" role="alert" hidden></p>
    </div>`;

  const items = $$('[data-simulation]',root);
  const error = $('#archive-error',root);
  const runUrl = run => site('simulare.html?test=') + encodeURIComponent(run.id);
  let busy = false;
  function refresh() {
    const runs = store.list();
    for (const item of items) {
      const entry = archiveEntry(item.dataset.simulation);
      const attempts = runs.filter(run => run.archiveId === entry.id);
      const active = attempts.find(run => run.status === 'active');
      const last = attempts.filter(run => run.status === 'completed')
        .sort((a,b) => b.completedAt - a.completedAt)[0];
      const action = active ? 'Continuă' : last ? 'Refă' : 'Începe';
      const button = $('button',item);
      button.disabled = busy || window.BBAuth?.getState().initialized === false;
      button.setAttribute('aria-label',action + ' · ' + entry.title + ' · ' + entry.count + ' de grile');
      const grade = $('a',item);
      grade.hidden = !last;
      if (last) {
        grade.href = runUrl(last);
        const value = document.createElement('strong');
        value.textContent = ui.number(last.result.grade);
        grade.replaceChildren('Nota ',value);
        grade.setAttribute('aria-label',entry.title + ' · ' + grade.textContent + ' · Vezi ultima corectare');
      } else {
        grade.removeAttribute('href');
        grade.removeAttribute('aria-label');
        grade.textContent = '';
      }
    }
    const signedIn = BBUserStorage.owner() !== 'guest';
    $('#archive-storage',root).textContent = signedIn ?
      'Încercările se sincronizează cu contul tău.' : 'Autentifică-te pentru a păstra istoricul și pe alte dispozitive.';
  }

  on(root,'click',async event => {
    const button = event.target.closest('.archive-start');
    if (!button || busy) return;
    const id = button.closest('[data-simulation]').dataset.simulation;
    const owner = BBUserStorage.owner();
    error.hidden = true;
    busy = true;
    button.setAttribute('aria-busy','true');
    refresh();
    try {
      await window.BBAuth?.ready;
      if (owner !== BBUserStorage.owner()) return;
      const run = await ui.startArchive(id,owner);
      if (owner !== BBUserStorage.owner()) return;
      if (store.locationOf(run.id) === 'memory') {
        throw new Error('Testul nu a putut fi salvat. Verifică spațiul disponibil și permisiunile browserului.');
      }
      location.href = runUrl(run);
    } catch (reason) {
      if (owner === BBUserStorage.owner()) {
        error.textContent = reason.message;
        error.hidden = false;
      }
    } finally {
      busy = false;
      button.removeAttribute('aria-busy');
      refresh();
    }
  });
  on(document,'bb:cache-owner-change',()=>{error.hidden=true;refresh();});
  on(document,'bb:cache-change',refresh);
  on(document,'bb:simulation-change',refresh);
  on(window,'pageshow',refresh);
  window.BBAuth?.ready.then(refresh);
  refresh();

  const bar = $('.t-tabs', root);
  const pill = $('.t-tabs-pill', bar);
  const tabs = $$('.t-tab', bar);
  bar.style.setProperty('--year-count', tabs.length);
  const panels = $$('[role="tabpanel"]', root);
  const media = window.gsap?.matchMedia();
  const duration = parseFloat(getComputedStyle(root).getPropertyValue('--tabs-dur')) / 1000 || .25;
  let transition;
  function settle() {
    transition?.kill();
    transition = null;
    const style = panels[current].style;
    style.removeProperty('opacity');
    style.removeProperty('transform');
  }
  media?.add('(prefers-reduced-motion: no-preference)', () => {
    root.classList.add('archive-motion');
    return () => { root.classList.remove('archive-motion'); settle(); };
  }, root);

  // One grid track per year. Percent transforms stay aligned on resize.
  function moveTo(index, animate) {
    pill.style.transition = animate ? '' : 'none';
    pill.style.transform = `translateX(${index * 100}%)`;
  }
  moveTo(current, false);

  function show(next, animate) {
    if (next === current) return;
    const direction = Math.sign(next - current);
    settle();
    current = next;
    tabs.forEach((tab, i) => {
      tab.setAttribute('aria-selected', String(i === next));
      tab.tabIndex = i === next ? 0 : -1;
      panels[i].hidden = i !== next;
    });
    const animated = animate && root.classList.contains('archive-motion');
    moveTo(next, animated);
    if (animated) {
      transition = gsap.fromTo(panels[next], {x: 8 * direction, opacity: .4},
        {x: 0, opacity: 1, duration, ease: 'power3.out', clearProps: 'transform,opacity'});
    }
  }

  function choose(next, keyboard) {
    show(next, true);
    tabs[next].focus({preventScroll:true});
    const hash = '#' + panels[next].id;
    if (location.hash === hash) return;
    try {
      // A sequence of arrow presses should not add one history entry per key.
      const replace = keyboard && fromHash() !== -1;
      history[replace ? 'replaceState' : 'pushState'](history.state, '', hash);
    } catch { location.hash = hash; }
  }

  tabs.forEach((tab, i) => {
    on(tab, 'click', () => choose(i, false));
    on(tab, 'keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const n = tabs.length;
      const next = {ArrowLeft:(i+n-1)%n, ArrowRight:(i+1)%n, Home:0, End:n-1}[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      choose(next, true);
    });
  });
  on(window, 'hashchange', () => {
    const index = fromHash();
    if (index < 0 && location.hash && location.hash !== '#archive') return;
    const focusInside = root.contains(document.activeElement);
    const hiddenTarget = index >= 0 && panels[index].hidden;
    show(Math.max(index, 0), false);
    if (focusInside) tabs[current].focus({preventScroll:true});
    if (hiddenTarget) root.scrollIntoView({block:'start'});
  });
  on(window, 'pagehide', settle);
  cleanup.push(() => {
    media?.revert();
    settle();
    root.replaceChildren();
  });
})();
