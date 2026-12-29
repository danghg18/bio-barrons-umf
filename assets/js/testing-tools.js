/* The catalog and the running test share the study header and home.js search. */
(() => {
  const palette = document.createElement('div');
  palette.id = 'palette';
  palette.style.display = 'none';
  palette.innerHTML = `
    <div class="lab-palette-overlay">
      <div class="lab-palette" role="dialog" aria-modal="true" aria-labelledby="palette-title">
        <div class="lab-palette-input">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
          <input id="palette-input" aria-label="Caută în lecții" aria-controls="palette-list" placeholder="Caută capitol, termen, hormon…">
          <span id="palette-title" class="lab-palette-title" hidden>Căutare în lecții</span>
          <button class="lab-palette-close" type="button" aria-label="Închide căutarea">×</button>
        </div>
        <div class="lab-palette-list" id="palette-list" aria-live="polite"></div>
        <div class="lab-palette-foot">
          <span><kbd>↵</kbd> deschide</span>
          <span><kbd>esc</kbd> închide</span>
        </div>
      </div>
    </div>`;
  palette.addEventListener('click', event => {
    if (event.target.closest('.lab-palette-close') || event.target.matches('.lab-palette-overlay')) closePalette();
  });
  palette.querySelector('input').addEventListener('input', event => filterPalette(event.target.value));
  document.body.append(palette);
})();
