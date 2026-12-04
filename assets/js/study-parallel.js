(function () {
  'use strict';

  const legacySize = 'bb.reading.size.v1';
  const sizes = new Map([['small', 'A−'], ['normal', 'A'], ['large', 'A+']]);
  const sizeLabels = {small: 'mic', normal: 'normal', large: 'mare'};
  const preferenceKey = kind => 'bb.reading.' + kind + '.size.v1';
  const wide = matchMedia('(min-width: 960px) and (orientation: landscape)');
  const hostFrame = window.frameElement;
  const embedded = hostFrame?.hasAttribute('data-bb-study-frame');

  function readSize(kind) {
    try {
      const size = localStorage.getItem(preferenceKey(kind)) ?? localStorage.getItem(legacySize);
      if (sizes.has(size)) return size;
    } catch { /* The preference still works for the open page. */ }
    return 'normal';
  }

  function sizeControl(kind, label, apply, accessibleLabel = label) {
    const root = document.createElement('div');
    root.className = 'pilot-reading-control';
    const heading = document.createElement('span');
    heading.textContent = label;
    heading.id = 'bb-reading-size-' + kind;
    const group = document.createElement('div');
    group.className = 'pilot-size-options';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-labelledby', heading.id);
    root.append(heading, group);
    const buttons = [];

    function update(size) {
      buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.readingSize === size)));
      apply(size);
    }

    for (const [size, text] of sizes) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.readingSize = size;
      button.textContent = text;
      button.setAttribute('aria-label', accessibleLabel + ' ' + sizeLabels[size]);
      button.addEventListener('click', () => {
        try { localStorage.setItem(preferenceKey(kind), size); } catch { /* Keep the change in this tab. */ }
        update(size);
      });
      buttons.push(button);
      group.append(button);
    }
    window.addEventListener('storage', event => {
      if (event.key === preferenceKey(kind) || event.key === legacySize || event.key === null) update(readSize(kind));
    });
    update(readSize(kind));
    return root;
  }

  function setupEmbeddedLesson() {
    document.body.classList.add('bb-study-embedded');
    const label = document.createElement('span');
    label.className = 'bb-study-embedded-label';
    label.textContent = 'Lecție';
    document.querySelector('.lab-topbar-inner')?.prepend(label);

    document.addEventListener('click', event => {
      const link = event.target.closest('a[href]');
      if (!link || link.hasAttribute('download')) return;
      const url = new URL(link.href, location.href);
      if (!['http:', 'https:'].includes(url.protocol)) return;
      if (url.origin !== location.origin || url.pathname !== location.pathname) {
        link.target = '_blank';
        link.relList.add('noopener');
        return;
      }

      const router = window.BBLessonNavigation;
      if (!router || !url.hash || url.search !== location.search || event.defaultPrevented ||
          event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || link.target) return;
      let route;
      try { route = decodeURIComponent(url.hash.slice(1)); } catch { return; }
      if (!router.hasRoute(route)) return;
      event.preventDefault();
      // The lesson has its own section state while Back still belongs to the outer quiz.
      router.navigate(route, {source: 'link'});
    }, true);
  }

  function quizScrollAnchor(quiz) {
    if (!window.scrollY) return null;
    const readingStart = document.querySelector('.lab-topbar').getBoundingClientRect().bottom + 32;
    for (const item of quiz.querySelectorAll('.page-section.active .quiz-question')) {
      const bounds = item.getBoundingClientRect();
      if (bounds.bottom > readingStart && bounds.top < window.innerHeight) return {item, offset: bounds.top};
    }
    return null;
  }

  function setupParallel(quiz, chapter, panel, toggle, quizSize) {
    const lessonUrl = new URL(chapter.url, location.href);
    const title = 'Lecție: ' + chapter.name;
    const pane = document.createElement('aside');
    pane.id = 'bb-study-lesson-pane';
    pane.className = 'bb-study-lesson-pane';
    pane.setAttribute('aria-label', title);
    pane.hidden = true;
    quiz.before(pane);

    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'nav-settings-btn bb-study-toggle';
    action.setAttribute('aria-controls', pane.id);
    action.innerHTML = '<svg class="bb-settings-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.5" y="4.5" width="8.5" height="15" rx="1.5"/><rect x="14" y="4.5" width="8.5" height="15" rx="1.5"/><path d="M4.2 9.5h3.1m-3.1 4h3.1m8.8-1.4 1.55 1.55 2.75-3.15"/></svg><span></span>';
    const actionLabel = action.querySelector('span');
    const link = document.createElement('a');
    link.className = 'bb-study-action';
    link.href = lessonUrl.href;
    link.target = '_blank';
    link.rel = 'noopener';
    link.textContent = 'Deschide lecția într-o filă nouă';

    let active = false;
    let requested = false;
    let frame;
    let readingPosition = 0;
    let lessonSize;
    const lessonControl = sizeControl('lesson', 'Text lecție', size => {
      lessonSize = size;
      if (frame) {
        frame.dataset.readingSize = size;
        const embeddedBody = frame.contentDocument?.body;
        if (embeddedBody?.classList.contains('bb-study-embedded')) embeddedBody.dataset.readingSize = size;
      }
    });
    quizSize.after(lessonControl, action, link);

    const loadState = document.createElement('div');
    loadState.className = 'bb-study-lesson-status';
    const message = document.createElement('p');
    message.setAttribute('role', 'status');
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'bb-study-action';
    retry.textContent = 'Reîncearcă';
    const openFull = link.cloneNode(true);
    loadState.append(message, retry, openFull);
    pane.append(loadState);

    function loadLesson() {
      frame?.remove();
      const next = document.createElement('iframe');
      next.title = title;
      next.hidden = true;
      next.dataset.bbStudyFrame = '';
      next.dataset.readingSize = lessonSize;
      frame = next;
      loadState.hidden = false;
      message.textContent = 'Se încarcă lecția…';
      retry.hidden = true;
      frame.addEventListener('load', () => {
        if (frame !== next) return;
        const loaded = frame.contentDocument?.body?.classList.contains('bb-study-embedded');
        frame.hidden = !loaded;
        loadState.hidden = !!loaded;
        if (!loaded) {
          message.textContent = 'Lecția nu a putut fi deschisă în acest panou.';
          retry.hidden = false;
        }
      });
      frame.src = lessonUrl.href;
      pane.append(frame);
    }

    function focusSettings() {
      const trigger = toggle.getClientRects().length ? toggle : document.getElementById('menu-toggle');
      trigger?.focus({preventScroll: true});
    }

    function render(anchor = quizScrollAnchor(quiz)) {
      const show = requested && wide.matches;
      if (show !== active) {
        const focusedInFrame = frame && document.activeElement === frame;
        if (!show && frame?.contentDocument) readingPosition = frame.contentWindow.scrollY;
        active = show;
        document.body.classList.toggle('bb-study-parallel', active);
        pane.hidden = !active;
        if (active) {
          if (!frame) loadLesson();
          else if (frame.contentDocument) frame.contentWindow.scrollTo(0, readingPosition);
        }
        if (anchor) window.scrollBy({top: anchor.item.getBoundingClientRect().top - anchor.offset, behavior: 'instant'});
        window.closeNav?.();
        if (focusedInFrame) focusSettings();
      }
      action.hidden = !wide.matches;
      actionLabel.textContent = active ? 'Închide modul în paralel' : 'Studiu în paralel';
      action.setAttribute('aria-expanded', String(active));
      link.hidden = wide.matches;
      lessonControl.hidden = !active;
    }

    retry.addEventListener('click', loadLesson);
    action.addEventListener('click', () => {
      const anchor = quizScrollAnchor(quiz);
      requested = !requested;
      if (!panel.hidden) toggle.click();
      render(anchor);
      focusSettings();
    });
    wide.addEventListener('change', () => render());
    render();
  }

  if (embedded) setupEmbeddedLesson();

  document.addEventListener('bb:reader-settings-ready', ({detail: {panel, toggle}}) => {
    const quiz = document.getElementById('quiz-content');
    const kind = quiz ? 'quiz' : 'lesson';
    const size = sizeControl(kind, quiz ? 'Text grile' : 'Mărimea textului', value => {
      document.body.dataset.readingSize = embedded ? hostFrame.dataset.readingSize || value : value;
    }, quiz ? 'Text grile' : 'Text');
    panel.prepend(size);
    if (!quiz || embedded || typeof CHAPTERS === 'undefined') return;
    const file = location.pathname.split('/').pop();
    const chapter = CHAPTERS.find(item => item.done && item.resources?.some(resource =>
      resource.kind === 'quiz' && resource.done !== false && resource.url === file));
    if (chapter) setupParallel(quiz, chapter, panel, toggle, size);
  });
})();
