/* global BBDigestiveFigures */
(() => {
  'use strict';
  const touchLayout = matchMedia('(pointer: coarse), (any-pointer: coarse) and (max-width: 1024px)');
  const paths = {
    undo: 'M9 5l-6 6 6 6M4 11h10q7 0 7 7v1',
    list: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
    learn: 'M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m8 0h3a2 2 0 0 0 2-2v-3M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    test: 'M4 20l4.5-1 12-12a2.1 2.1 0 0 0 0-3l-.5-.5a2.1 2.1 0 0 0-3 0l-12 12L4 20Zm10.7-14.2 3.5 3.5M13 20h8',
    full: 'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5',
    close: 'M5 5l14 14M5 19L19 5',
    reset: 'M4 10a8 8 0 1 1 1 7M4 4v6h6'
  };
  function el(tag, cls, text = '') {
    const node = document.createElement(tag);
    node.className = 'fs-' + cls;
    node.textContent = text;
    return node;
  }
  function button(action, name, icon, onlyIcon = false) {
    const b = el('button', action, onlyIcon ? '' : name);
    b.type = 'button';
    b.dataset.action = action;
    if (onlyIcon) {
      b.setAttribute('aria-label', name);
      b.title = name;
    }
    if (icon) b.insertAdjacentHTML('afterbegin', '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + paths[icon] + '"/></svg>');
    return b;
  }

  function setup(fig, {width, height, labels}) {
    const id = Number(fig.dataset.atlas);
    const img = fig.querySelector('img');
    const original = img.cloneNode();
    const app = el('div', 'app');
    const bar = el('div', 'bar');
    const viewport = el('div', 'viewport');
    const board = el('div', 'board');
    const overlay = el('div', 'overlay');
    const panel = el('div', 'panel');
    const dialog = el('dialog', 'dialog');
    const title = 'Figura 18.' + id + '.';
    const caption = fig.querySelector('figcaption');
    if (caption.firstChild.textContent.startsWith(title)) {
      caption.firstChild.splitText(title.length);
      caption.replaceChild(el('strong', 'prefix', title), caption.firstChild);
    }
    const art = el('div', 'art');
    const columns = Boolean(fig.dataset.studySrc);
    const testSrc = fig.dataset.testSrc;
    const keys = el('div', 'keys');
    const links = [];
    let compact, markers, pins, active = null;
    dialog.setAttribute('aria-label', title);
    const count = labels.length;
    const indices = labels.map((_, i) => i);
    const number = i => String(i + 1);
    const name = i => labels[i][0];
    const px = x => 100 * x / width + '%';
    const py = y => 100 * y / height + '%';
    let previous, mode, zoom, picked, target, order, answers, locked, graded, solved;
    let slots, chips, score, reading, bank, progress, prompt, undo, review;
    let sequential = false;
    const history = [];

    function position(node, x, y, w, h) {
      node.style.left = px(x);
      node.style.top = py(y);
      if (w) {
        node.style.width = px(w);
        node.style.height = py(h);
      }
    }
    function toolbar() {
      const plain = mode === 'image';
      bar.replaceChildren(plain ? el('strong', 'title') : button('image', 'Imagine'));
      if (plain) bar.firstChild.dataset.caption = title;
      for (const [action, text] of [['learn', 'Învață'], ['test', 'Testează-te']]) {
        const b = button(action, text, plain && action, plain);
        if (plain) b.dataset.caption = text;
        b.setAttribute('aria-pressed', mode === action);
        bar.append(b);
      }
      const tools = el('div', 'tools');
      if (!plain || dialog.open) {
        const minus = button('minus', '−');
        const plus = button('plus', '+');
        minus.setAttribute('aria-label', 'Micșorează');
        plus.setAttribute('aria-label', 'Mărește');
        tools.append(minus, button('fit', zoom + '%'), plus);
      }
      tools.append(dialog.open ? button('full', 'Închide', 'close', true) : button('full', 'Ecran complet', 'full', true));
      if (!plain || dialog.open) bar.append(tools);
    }
    function magnify(value) {
      zoom = Math.max(100, Math.min(400, value));
      const x = (viewport.scrollLeft + viewport.clientWidth / 2) / viewport.scrollWidth;
      const y = (viewport.scrollTop + viewport.clientHeight / 2) / viewport.scrollHeight;
      viewport.classList.toggle('fs-zoomed', zoom > 100);
      board.style.width = zoom + '%';
      board.style.height = zoom + '%';
      layout();
      viewport.scrollLeft = zoom === 100 ? 0 : x * viewport.scrollWidth - viewport.clientWidth / 2;
      viewport.scrollTop = zoom === 100 ? 0 : y * viewport.scrollHeight - viewport.clientHeight / 2;
      const fit = bar.querySelector('.fs-fit');
      if (fit) {
        fit.textContent = zoom + '%';
        bar.querySelector('.fs-minus').disabled = zoom === 100;
        bar.querySelector('.fs-plus').disabled = zoom === 400;
      }
    }
    function highlight(i) {
      overlay.querySelectorAll('.fs-ring').forEach(n => n.remove());
      markers.forEach((b, j) => {
        b.setAttribute('aria-pressed', i === j);
        keys.children[j].setAttribute('aria-pressed', i === j);
        if (links[j]) links[j].dataset.lit = i == null ? '' : i === j ? 'yes' : 'no';
      });
      if (id === 10) {
        const part = i == null ? '' : '#part' + i;
        art.style.backgroundImage = 'url("' + fig.dataset.studySrc + part + '")';
      } else {
        art.classList.toggle('fs-dim', i != null);
      }
      reading.textContent = i == null ? '' : number(i) + ' · ' + name(i);
      if (i == null) return;
      for (const [x, y] of pins[i]) {
        const ring = el('span', 'ring');
        ring.style.left = x + 'px';
        ring.style.top = y + 'px';
        overlay.append(ring);
        art.style.setProperty('--pin-x', x + 'px');
        art.style.setProperty('--pin-y', y + 'px');
      }
    }
    function learn() {
      markers = labels.map(([text], i) => {
        const b = button('label', text, null, true);
        b.dataset.i = i;
        b.title = text;
        const key = button('key', number(i) + ' · ' + text);
        key.dataset.i = i;
        keys.append(key);
        for (const node of [key, b]) {
          node.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') highlight(i); });
          node.addEventListener('pointerleave', () => highlight(active));
        }
        return b;
      });
      overlay.append(...markers);
      panel.append(reading, keys);
    }

    // Single drawings use the two margins of the demo. Multi-panel figures retain their printed leaders.
    function layout() {
      if (mode === 'image' || !viewport.clientWidth) return;
      if (mode === 'test' && solved) {
        refresh();
        return;
      }
      compact = sequential || app.clientWidth < 700;
      app.classList.toggle('fs-compact', compact);
      // Raster labels must be absent before scaling, including at fractional zoom.
      if (testSrc) {
        const blank = mode === 'test' || compact;
        img.hidden = blank;
        art.hidden = !blank;
        if (blank) {
          art.style.backgroundImage = 'url("' + testSrc + '")';
          art.style.backgroundSize = '100% 100%';
        }
      }
      const W = board.clientWidth, H = board.clientHeight;
      if (dialog.open && !sequential) {
        const reserved = bar.offsetHeight + (mode === 'test' ? 56 : 0) + (compact ? 36 : 0);
        app.style.setProperty('--list-height', Math.max(112, dialog.clientHeight - viewport.offsetHeight - reserved) + 'px');
      }
      const frame = BBDigestiveFigures[id];
      const drawing = BBDigestiveFigures[id].bounds;
      const left = indices.filter(i => frame.labels[i][1] < frame.width / 2);
      const right = indices.filter(i => !left.includes(i));
      const rows = Math.max(left.length, right.length);
      const col = compact ? Math.min(42, viewport.clientHeight / rows - (sequential ? 5 : 3)) : Math.min(300, .232 * viewport.clientWidth);
      let dx = 0, dy = 0, scale = W / width;
      if (columns) {
        const [x,y,w,h] = drawing;
        const side = (col + (compact ? 6 : 12)) * zoom / 100;
        scale = Math.min((W - side * (left.length ? 2 : 1)) / w, (H - 20) / h);
        dx = (W - (left.length ? 0 : side)) / 2 - (x + w / 2) * scale;
        dy = H / 2 - (y + h / 2) * scale;
        art.style.backgroundSize = frame.width * scale + 'px ' + frame.height * scale + 'px';
        art.style.backgroundPosition = dx + 'px ' + dy + 'px';
      }
      overlay.querySelectorAll('.fs-point,.fs-line').forEach(n => n.remove());
      links.length = 0;
      pins = markers.map((b, i) => {
        const [,x,y,w,h,tx,ty] = frame.labels[i];
        const pts = [[tx,ty], ...(frame.labels[i][8] || [])].map(([u,v]) => [dx + u * scale,dy + v * scale]);
        if (mode === 'learn') {
          b.textContent = compact ? number(i) : columns ? name(i) : '';
          for (const [u,v] of pts) {
            const point = el('span','point');
            point.dataset.action = 'label';
            point.dataset.i = i;
            point.style.left = u + 'px';
            point.style.top = v + 'px';
            point.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') highlight(i); });
            point.addEventListener('pointerleave', () => highlight(active));
            overlay.append(point);
          }
        }
        if (!columns) {
          if (!compact && mode === 'learn') position(b, x,y,w,h);
          else { b.style.width = ''; b.style.height = ''; }
          return pts;
        }
        const onLeft = left.includes(i);
        const group = onLeft ? left : right;
        const rank = group.indexOf(i);
        const originalY = frame.positions?.[i];
        const top = H * ((!compact || (sequential && viewport.clientHeight >= 565)) && originalY ? originalY : (rank + .5) / group.length);
        const pad = (compact ? 3 : 6) + (zoom / 100 - 1) * (col + 6);
        const start = onLeft ? pad + col + 3 : W - pad - col - 3;
        Object.assign(b.style, {left:(onLeft ? pad : W-pad-col)+'px',top:top+'px',width:col+'px',height:(compact ? col : Math.min(50,H/group.length-2))+'px'});
        b.classList.toggle('fs-left', onLeft);
        const groupNode = el('div', 'line');
        links.push(groupNode);
        for (const [u,v] of pts) {
          const leader = el('span', 'leader');
          Object.assign(leader.style,{left:start+'px',top:top+'px',width:Math.hypot(u-start,v-top)+'px',transform:'rotate('+Math.atan2(v-top,u-start)+'rad)'});
          groupNode.append(leader);
        }
        overlay.prepend(groupNode);
        return pts;
      });
      if (!columns && (compact || mode === 'test')) spaceSlots();
      if (mode === 'test') refresh();
      else {
        keys.hidden = !compact;
        highlight(active);
      }
    }

    const correct = i => answers[i] != null && name(i) === name(answers[i]);
    function nextEmpty(after) {
      for (let step = 1; step <= count; step++) {
        const i = (after + step) % count;
        if (answers[i] == null) return i;
      }
      return null;
    }
    function focusSlot(i) {
      target = i;
      if (zoom !== 100) magnify(100);
      refresh();
      bank.scrollTop = 0;
      if (answers[i] != null) {
        const selected = chips[answers[i]];
        bank.scrollTop = selected.offsetTop;
      }
    }
    function updatePrompt(filled, points) {
      const editing = target != null && answers[target] != null;
      review.hidden = undo.hidden = graded;
      undo.disabled = !history.length;
      progress.value = graded ? points : filled;
      prompt.hidden = graded;
      prompt.firstChild.textContent = target == null ? '' : number(target);
      prompt.lastChild.hidden = !editing;
      for (const [i, line] of links.entries()) {
        line.dataset.lit = graded ? '' : target === i ? 'yes' : 'no';
      }
    }
    function refresh() {
      const filled = answers.filter(v => v != null).length;
      const points = indices.filter(correct).length;
      for (const i of indices) {
        const j = answers[i];
        const assigned = j != null;
        const state = graded || locked.has(i) ? (correct(i) ? 'right' : 'wrong') : assigned ? 'filled' : '';
        const slot = slots[i];
        slot.dataset.state = state;
        slot.setAttribute('aria-pressed', target === i || (assigned && picked === j));
        slot.title = number(i) + (assigned ? ' · ' + name(j) : '');
        slot.setAttribute('aria-label', slot.title);
        slot.textContent = assigned && columns && !compact ? name(j) : number(i);
        slot.disabled = graded || locked.has(i);
        const selected = sequential && target != null && answers[target] === i;
        chips[i].hidden = answers.includes(i) && !selected;
        chips[i].setAttribute('aria-pressed', selected || picked === i);
        chips[i].draggable = !sequential;
        const key = keys.children[i];
        key.textContent = slot.title;
        key.dataset.state = state;
        key.hidden = !assigned;
        key.style.order = sequential && state === 'wrong' ? '-1' : '';
      }
      keys.hidden = solved || (columns && !compact) || (!graded && filled < count);
      reading.textContent = picked != null ? name(picked) : target != null ? number(target) + ' · …' : '';
      if (solved) score.textContent = 'Rezolvare';
      else if (!graded) score.textContent = filled + ' / ' + count;
      else if (sequential) score.textContent = points === count ? 'Toate corecte!' : points + ' din ' + count + ' corecte';
      else score.textContent = points + ' / ' + count + ' · ' + Math.round(100 * points / count) + '%';
      bank.hidden = graded;
      panel.querySelector('.fs-retry').hidden = !graded || (!solved && points === count);
      panel.querySelector('.fs-solve').hidden = !graded || solved || points === count;
      panel.querySelector('.fs-reset').hidden = !sequential && !filled;
      panel.querySelector('.fs-reset').disabled = !filled && !history.length;
      panel.querySelector('.fs-remove').hidden = picked == null || !answers.includes(picked);
      if (sequential) updatePrompt(filled, points);
    }
    function place(i, j) {
      if (graded || locked.has(i) || locked.has(answers.indexOf(j))) return;
      if (sequential) {
        if (j != null && answers[i] === j) return focusSlot(nextEmpty(i));
        if (j != null && answers.includes(j)) return;
        history.push({i, before: answers[i]});
        answers[i] = j;
        if (j == null) return focusSlot(i);
        const next = nextEmpty(i);
        if (next != null) return focusSlot(next);
      } else {
        const old = answers.indexOf(j);
        if (old >= 0) answers[old] = answers[i];
        answers[i] = old === i ? null : j;
      }
      target = picked = null;
      graded = !answers.includes(null);
      if (graded && zoom !== 100 && sequential) magnify(100);
      refresh();
      if (graded) {
        keys.scrollTop = 0;
        const bounds = score.getBoundingClientRect();
        if (bounds.top < 80 || bounds.bottom > innerHeight) score.scrollIntoView({block:'center'});
      }
    }
    // Keep numbers separated, preferring horizontal movement along the original label.
    function spaceSlots() {
      if (!board.clientWidth) return;
      const scale = board.clientWidth / width;
      const distance = markers[0].getBoundingClientRect().width + 1.5;
      const radius = distance / 2;
      const placed = [];
      const availableHeight = board.clientHeight;
      for (const i of indices) {
        const [, x, y, w, h] = labels[i];
        const anchor = BBDigestiveFigures[id].anchors?.[i];
        let cx = (x + w / 2) * scale;
        let cy = (y + h / 2) * scale;
        if (anchor) {
          const direction = Math.sign(anchor[0] - labels[i][5]);
          cx = anchor[0] * scale + direction * radius;
          cy = anchor[1] * scale;
        }
        // Keep the marker above the tissue contour even on narrow screens.
        const limit = BBDigestiveFigures[id].slotBottom?.[i];
        const bottom = limit ? limit * scale : availableHeight;
        let best = Infinity, location;
        for (let dy = -distance; dy <= distance + 1; dy++) {
          const top = Math.max(radius, Math.min(bottom - radius, cy + Math.round(dy)));
          const penalty = 5 * (top - cy) ** 2;
          if (penalty >= best) continue;
          const options = [Math.max(radius, Math.min(board.clientWidth - radius, cx))];
          for (const [a, b] of placed) {
            if (Math.abs(b - top) >= distance) continue;
            const offset = Math.sqrt(distance ** 2 - (top - b) ** 2);
            options.push(a - offset, a + offset);
          }
          for (const left of options) {
            if (left < radius || left > board.clientWidth - radius) continue;
            const cost = penalty + (left - cx) ** 2;
            if (cost >= best || placed.some(([a,b]) => Math.hypot(a-left,b-top) < distance - .01)) continue;
            location = [left, top];
            best = cost;
          }
        }
        placed.push(location || [cx, cy]);
      }
      placed.forEach(([x, y], i) => {
        position(markers[i], x / scale, y / scale);
        const anchor = BBDigestiveFigures[id].anchors?.[i];
        if (!anchor) return;
        const dx = anchor[0] * scale - x, dy = anchor[1] * scale - y;
        const line = el('span', 'line');
        Object.assign(line.style, {
          left:x+'px', top:(y-.5)+'px', width:(Math.hypot(dx,dy)+.5)+'px',
          height:'1px', background:'#182334', transformOrigin:'left center',
          transform:'rotate('+Math.atan2(dy,dx)+'rad)'
        });
        overlay.prepend(line);
      });
    }
    new ResizeObserver(layout).observe(viewport);

    function openSheet(reset) {
      const sheet = el('dialog', 'sheet');
      const heading = reset ? 'Reiei testul?' : 'Răspunsuri';
      sheet.setAttribute('aria-label', heading);
      const head = el('div', 'sheet-head');
      head.append(el('strong', 'sheet-title', heading), button('close', 'Închide', 'close', true));
      sheet.append(head);
      if (reset) {
        sheet.append(button('restart', 'Reia testul'), button('close', 'Anulează'));
      } else {
        indices.forEach(i => {
          const row = button('edit', answers[i] == null ? 'Alege denumirea' : name(answers[i]));
          row.prepend(el('span', 'num', number(i)));
          row.dataset.i = i;
          row.disabled = locked.has(i);
          sheet.append(row);
        });
      }
      sheet.addEventListener('close', () => sheet.remove(), {once:true});
      sheet.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b && e.target !== sheet) return;
        sheet.close();
        if (b?.dataset.action === 'edit') focusSlot(Number(b.dataset.i));
        if (b?.dataset.action === 'restart') show('test', true);
      });
      document.body.append(sheet);
      sheet.showModal();
    }

    function test(reset) {
      if (reset || !answers) {
        history.length = 0;
        order = [...indices];
        for (let i = count - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [order[i], order[j]] = [order[j], order[i]];
        }
        picked = target = null;
        graded = solved = false;
        locked = new Set();
        answers = Array(count).fill(null);
      }
      if (sequential && !graded && target == null) target = nextEmpty(-1);
      bank = el('div', 'bank');
      chips = [];
      for (const j of order) {
        const chip = button('chip', name(j));

        chip.dataset.i = j;
        chip.addEventListener('dragstart', e => {
          e.dataTransfer.setData('text/plain', name(j));
          picked = j;
          target = null;
          refresh();
        });
        chips[j] = chip;
        bank.append(chip);
      }
      slots = labels.map(([, x, y, w, h], i) => {
        keys.append(el('span', 'result'));
        const b = button('slot', number(i));
        b.dataset.number = number(i);
        b.dataset.i = i;
        position(b, x + w / 2, y + h / 2);
        b.addEventListener('dragover', e => { if (picked != null) e.preventDefault(); });
        b.addEventListener('drop', e => {
          e.preventDefault();
          if (picked != null) place(i, picked);
        });
        return b;
      });
      overlay.append(...slots);
      markers = slots;
      score = el('output', 'score');
      const actions = el('div', 'actions');
      actions.append(score, button('remove', 'Retrage'), button('solve', 'Rezolvare'), button('retry', 'Refă greșelile'), button('reset', 'Reia testul', 'reset', true));
      panel.append(reading, actions);
      if (sequential) {
        review = button('review', 'Răspunsuri', 'list', true);
        progress = el('progress', 'progress');
        progress.max = count;
        progress.setAttribute('aria-label', 'Progres');
        undo = button('undo', 'Anulează ultima alegere', 'undo', true);
        actions.prepend(review);
        score.after(progress, undo);
        prompt = el('div', 'prompt');
        prompt.setAttribute('aria-live', 'polite');
        prompt.append(el('span', 'num'), el('strong', 'question', id === 6 ? 'Alege denumirea' : 'Ce structură este?'), button('withdraw', 'Retrage'));
        panel.append(prompt);
      }
      panel.append(bank, keys);
      refresh();
    }
    function show(next, reset = false) {
      mode = next;
      sequential = mode === 'test' && touchLayout.matches;
      app.classList.toggle('fs-sequential', sequential);
      app.dataset.mode = mode;
      panel.replaceChildren();
      keys.replaceChildren();
      keys.hidden = false;
      links.length = 0;
      active = null;
      reading = el('output', 'reading');
      art.hidden = !columns || mode === 'image';
      img.hidden = !art.hidden;
      if (!art.hidden) art.style.backgroundImage = 'url("' + fig.dataset.studySrc + '")';
      app.classList.toggle('fs-columns', !art.hidden);
      art.classList.remove('fs-dim');
      overlay.replaceChildren();
      overlay.hidden = mode === 'test' && solved;
      if (overlay.hidden) {
        app.classList.remove('fs-columns');
        art.hidden = true;
        img.hidden = false;
      }
      zoom = 100;
      toolbar();
      if (mode === 'learn') learn();
      if (mode === 'test') test(reset);
      magnify(100);
    }
    touchLayout.addEventListener('change', () => {
      picked = target = null;
      history.length = 0;
      if (mode === 'test') show('test');
    });
    function restore() {
      fig.prepend(app);
      dialog.remove();
      toolbar();
      magnify(100);
      (bar.querySelector('.fs-full') || bar.querySelector('.fs-learn')).focus({preventScroll: true});
    }
    dialog.addEventListener('close', restore);
    let pan;
    viewport.addEventListener('pointerdown', e => {
      if (zoom === 100 || e.pointerType !== 'mouse' || e.button !== 0 || e.target.closest('[data-action]')) return;
      viewport.setPointerCapture(e.pointerId);
      pan = [viewport.scrollLeft + e.clientX, viewport.scrollTop + e.clientY];
    });
    viewport.addEventListener('pointermove', e => {
      if (pan) viewport.scrollTo(pan[0] - e.clientX, pan[1] - e.clientY);
    });
    viewport.addEventListener('lostpointercapture', () => { pan = null; });

    app.addEventListener('click', e => {
      const b = e.target.closest('[data-action]');
      if (!b || b.disabled) return;
      const i = Number(b.dataset.i);
      switch (b.dataset.action) {
        case 'full':
          if (dialog.open) return dialog.close();
          document.body.append(dialog);
          dialog.append(app);
          dialog.showModal();
          toolbar();
          magnify(100);
          bar.querySelector('.fs-full').focus();
          break;
        case 'image': case 'learn': case 'test':
          if (b.dataset.action === 'image' && dialog.open) dialog.close();
          if (mode !== b.dataset.action) {
            show(b.dataset.action);
            if (!dialog.open && (sequential || app.getBoundingClientRect().top < 80)) app.scrollIntoView({block: 'start'});
          }
          break;
        case 'plus': magnify(zoom + 50); break;
        case 'minus': magnify(zoom - 50); break;
        case 'fit': magnify(100); break;
        case 'label': case 'key':
          active = active === i ? null : i;
          if (b.dataset.action === 'key' && !dialog.open) app.scrollIntoView({block: 'start'});
          highlight(active);
          break;
        case 'slot':
          if (sequential) return focusSlot(i);
          if (picked != null && answers[i] === picked) { picked = null; refresh(); return; }
          if (picked != null) return place(i, picked);
          if (answers[i] != null) { picked = answers[i]; target = null; }
          else target = target === i ? null : i;
          refresh();
          break;
        case 'chip':
          if (target != null) return place(target, i);
          picked = picked === i ? null : i;
          refresh();
          break;
        case 'remove':
          answers[answers.indexOf(picked)] = null;
          picked = target = null;
          refresh();
          break;
        case 'review': openSheet(false); break;
        case 'withdraw': place(target, null); break;
        case 'undo': {
          const last = history.pop();
          answers[last.i] = last.before;
          focusSlot(last.i);
          break;
        }
        case 'retry':
          if (solved) answers = previous;
          indices.forEach(j => { if (correct(j)) locked.add(j); else answers[j] = null; });
          graded = solved = false;
          history.length = 0;
          show('test');
          break;
        case 'solve':
          picked = target = null;
          previous = answers;
          answers = [...indices];
          solved = graded = true;
          show('test');
          if (!dialog.open) app.scrollIntoView({block:'start'});
          break;
        case 'reset':
          if (sequential) openSheet(true);
          else show('test', true);
          break;
      }
    });
    fig.prepend(app);
    app.style.setProperty('--ratio', width / height);
    app.append(bar, viewport, panel);
    viewport.append(board);
    board.append(img, art, overlay);
    img.width = width;
    img.height = height;
    img.draggable = false;
    img.addEventListener('error', () => {
      if (dialog.open) {
        dialog.removeEventListener('close', restore);
        dialog.close();
        dialog.remove();
      }
      app.remove();
      fig.prepend(original);
    }, {once: true});
    img.srcset = fig.dataset.src;
    show('image');
  }
  document.querySelectorAll('figure[data-atlas]').forEach(fig => setup(fig, BBDigestiveFigures[fig.dataset.atlas]));
})();
