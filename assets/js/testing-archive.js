/* The archive lists sessions only. Selecting a year never starts an attempt. */
(() => {
  'use strict';
  const { $, $$, on, cleanup } = BBTesting;
  const root = $('#archive');
  const sessions = [
    [2026, 'Mai'], [2026, 'Martie'],
    [2025, 'Mai'], [2025, 'Martie'],
    [2024, 'Mai'], [2024, 'Martie'],
    [2023, 'Mai']
  ];
  const specialties = ['Medicină generală', 'Medicină dentară'];
  const years = [...new Set(sessions.map(([year]) => year))];
  const fromHash = () => years.findIndex(year => location.hash === '#an-' + year);
  let current = Math.max(0, fromHash());

  function panel(year, i) {
    const months = sessions.filter(([y]) => y === year);
    return `<div role="tabpanel" id="an-${year}" aria-labelledby="archive-tab-${year}"
        tabindex="0" ${i === current ? '' : 'hidden'}>
      ${months.map(([,month]) => `<div class="archive-month">
        <h3 id="archive-${year}-${month}">${month}<span class="sr"> ${year}</span></h3>
        <ul aria-labelledby="archive-${year}-${month}">
          ${specialties.map(name => `<li data-simulation>${name}</li>`).join('')}
        </ul>
      </div>`).join('')}
    </div>`;
  }

  root.setAttribute('aria-labelledby', 'archive-title');
  root.innerHTML = `
    <div class="archive-heading">
      <h2 id="archive-title">Simulări din <em>anii trecuți</em></h2>
      <span class="archive-status">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/></svg>
        În pregătire
      </span>
    </div>
    <div class="archive-file">
      <div class="t-tabs" role="tablist" aria-label="Anul simulării">
        <span class="t-tabs-pill" aria-hidden="true">
          <svg viewBox="0 0 106 48" preserveAspectRatio="none"><path fill="currentColor" d="M0 48Q9 48 9 37V18Q9 0 27 0H79Q97 0 97 18V37Q97 48 106 48Z"/></svg>
        </span>
        ${years.map((year, i) => `<button type="button" class="t-tab" role="tab"
          id="archive-tab-${year}" aria-controls="an-${year}"
          aria-selected="${i === current}" tabindex="${i === current ? 0 : -1}">${year}</button>`).join('')}
      </div>
      <div class="archive-panels">${years.map(panel).join('')}</div>
    </div>`;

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
