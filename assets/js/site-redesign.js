(function () {
  'use strict';

  function setupQuestionDemo() {
    const form = document.getElementById('pilot-demo-question');
    if (!form) return;
    const question = window.BB_QUIZ?.questions.find(item => item.id === form.dataset.question);
    const prompt = form.querySelector('#prompt');
    const options = form.querySelector('.pilot-demo-options');
    const feedback = form.querySelector('#pilot-demo-feedback');
    const check = form.querySelector('#pilot-demo-check');
    const caption = check?.querySelector('span');
    if (!question || !prompt || !options || !feedback || !caption || options.childElementCount) return;

    // This example never creates an attempt or updates the student's progress.
    prompt.textContent = question.prompt;
    const boxes = question.options.map(({letter, text}) => {
      const label = document.createElement('label');
      label.className = 'pilot-demo-option';
      label.innerHTML = '<input type="checkbox" name="demo-answer">' +
        '<svg viewBox="0 0 18 18" aria-hidden="true">' +
        '<path class="check" pathLength="1" d="m4 9 3.2 3.3L14 5.8"/>' +
        '<path class="cross" d="m5.5 5.5 7 7m0-7-7 7"/>' +
        '<path class="plus" d="M5 9h8M9 5v8"/></svg><span></span>';
      const input = label.querySelector('input');
      input.value = letter;
      label.querySelector('span').textContent = letter + '. ' + text;
      options.append(label);
      return input;
    });
    const key = new Set(question.correct);
    const descriptions = {right:'corect', wrong:'greșit', missed:'răspuns corect omis'};
    let reviewed = false;
    let animation;
    const media = window.gsap?.matchMedia();
    media?.add('(prefers-reduced-motion: no-preference)', () => {
      animation = window.gsap.timeline({paused:true, defaults:{
        ease:'power3.out', clearProps:'transform,opacity', immediateRender:false
      }})
        .fromTo(caption, {y:3, opacity:.2}, {y:0, opacity:1, duration:.16}, 0)
        .fromTo(feedback, {y:4, opacity:0}, {y:0, opacity:1, duration:.21}, 0);
      return () => { animation = null; };
    });

    function sync() {
      check.disabled = !reviewed && !boxes.some(box => box.checked);
    }
    form.addEventListener('change', sync);
    window.addEventListener('pageshow', sync);
    sync();
    form.addEventListener('submit', event => {
      event.preventDefault();
      if (reviewed) {
        animation?.progress(1).pause();
        form.reset();
        for (const box of boxes) {
          box.disabled = false;
          box.removeAttribute('aria-label');
          delete box.parentElement.dataset.state;
        }
        reviewed = false;
        feedback.textContent = '';
        feedback.classList.remove('incorrect');
        caption.textContent = 'Verifică';
        sync();
        boxes[0].focus({preventScroll:true});
        return;
      }
      if (!boxes.some(box => box.checked)) return;
      const correct = boxes.every(box => box.checked === key.has(box.value));
      reviewed = true;
      for (const box of boxes) {
        const label = box.parentElement;
        const state = key.has(box.value) ? (box.checked ? 'right' : 'missed') : (box.checked ? 'wrong' : '');
        if (state) {
          label.dataset.state = state;
          box.setAttribute('aria-label', label.textContent + ', ' + descriptions[state]);
        }
        box.disabled = true;
      }
      feedback.textContent = correct ? 'Corect' : 'Incorect';
      feedback.classList.toggle('incorrect', !correct);
      caption.textContent = 'Reîncearcă';
      animation?.restart();
    });
  }

  function setupLesson() {
    const topbar = document.querySelector('.lab-topbar-inner');
    const actions = topbar?.querySelector('.lab-topbar-actions');
    const nav = document.getElementById('sidenav');
    const settings = document.getElementById('bb-sidebar-settings');
    const panel = document.getElementById('bb-sidebar-settings-panel');
    if (!nav || !settings || !panel || !actions) return;
    actions.append(settings);
    const toggle = settings.querySelector('.bb-settings-toggle');
    toggle.setAttribute('aria-label', 'Setări de lectură');
    toggle.setAttribute('title', 'Setări de lectură');
    toggle.addEventListener('click', () => {
      if (nav.classList.contains('open')) window.closeNav?.();
    }, true);
    document.dispatchEvent(new CustomEvent('bb:reader-settings-ready', {detail: {panel, toggle}}));
    document.addEventListener('click', event => {
      if (!panel.hidden && !settings.contains(event.target)) toggle.click();
    });
    const groups = [];
    // Legacy chapters own their anchor list. Reposition it rather than generating a second one.
    const legacyContents = nav.querySelector('#sub-nav');
    if (legacyContents) {
      legacyContents.classList.add('bm-legacy-subtopics');
      const label = nav.querySelector('#sub-nav-label');
      if (label) label.hidden = true;
      legacyContents.addEventListener('click', event => {
        const link = event.target.closest('a[href^="#"]');
        if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const target = document.getElementById(link.hash.slice(1));
        if (matchMedia('(max-width:1024px)').matches) window.closeNav?.();
        if (target) {
          target.tabIndex = -1;
          target.focus({preventScroll:true});
        }
      });
    }
    const routeLinks = Array.from(nav.querySelectorAll(':scope > a[href^="#"], :scope > .nav-group > a[href^="#"]'));
    routeLinks.filter(() => !legacyContents && !document.body.classList.contains('bm-quiz')).forEach(link => {
      const route = decodeURIComponent(link.hash.slice(1));
      const section = document.getElementById('page-' + route);
      if (!section) return;
      const list = document.createElement('div');
      list.className = 'pilot-subtopics';
      list.setAttribute('aria-label', 'Subiecte: ' + link.textContent.trim());
      const headings = Array.from(section.querySelectorAll('h2.section, .sec-head > h2'));
      if (!headings.length) return;
      headings.forEach(heading => {
        const button = document.createElement('button');
        button.type = 'button';
        // Read authored headings without adding or changing educational prose.
        const copy = heading.cloneNode(true);
        copy.querySelector('.sec-num')?.remove();
        button.textContent = copy.textContent.trim();
        heading.tabIndex = -1;
        button.addEventListener('click', () => {
          if (matchMedia('(max-width:1024px)').matches) window.closeNav?.();
          const top = scrollY + heading.getBoundingClientRect().top - 92;
          window.scrollTo({top, behavior:matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'});
          heading.focus({preventScroll:true});
        });
        list.append(button);
      });
      link.after(list);
      groups.push({section, list, headings});
    });
    function updateContents() {
      if (legacyContents) {
        const active = document.querySelector('.page-section.active');
        const link = routeLinks.find(item => item.hash.slice(1) === active?.id.replace(/^page-/, ''));
        if (link) link.after(legacyContents);
        legacyContents.hidden = !legacyContents.children.length;
        const links = Array.from(legacyContents.querySelectorAll('a[href^="#"]'));
        let current = 0;
        links.forEach((item,index) => {
          const target = document.getElementById(item.hash.slice(1));
          if (target && target.getBoundingClientRect().top <= 150) current = index;
        });
        links.forEach((item,index) => {
          if (index === current) item.setAttribute('aria-current', 'location');
          else item.removeAttribute('aria-current');
        });
      }
      groups.forEach(({section,list,headings}) => {
        const active = section.classList.contains('active');
        list.hidden = !active;
        if (!active) return;
        let current = 0;
        headings.forEach((heading,index) => {if(heading.getBoundingClientRect().top <= 150) current=index;});
        Array.from(list.children).forEach((button,index) => {
          if(index===current) button.setAttribute('aria-current','location');
          else button.removeAttribute('aria-current');
        });
      });
    }
    let frame;
    window.addEventListener('scroll', () => {
      if(frame) return;
      frame = requestAnimationFrame(() => {frame=0;updateContents();});
    }, {passive:true});
    document.addEventListener('bb:lesson-section-change', updateContents);
    updateContents();
  }

  function init() {
    if (document.body.classList.contains('bm-home')) {
      setupQuestionDemo();
    }
    if (document.body.classList.contains('bm-reader')) setupLesson();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, {once:true});
  else init();
})();
