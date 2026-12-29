// Initial slots live inside the regions their owners replace. No loading mask,
// extra request, timer or dependency on the order of deferred scripts.
export function renderLoadingSlots(html, file) {
  function replaceSlot(pattern, markup) {
    if (!pattern.test(html)) throw new Error('Missing loading region in ' + file);
    html = html.replace(pattern, markup);
  }
  if (!['testare.html', 'statistici.html', 'simulare.html', 'notite.html', 'cont.html'].includes(file)) return html;
  replaceSlot(/<header class="lab-topbar"(?: data-loading-header)?>/, '<header class="lab-topbar" data-loading-header>');
  if (file === 'testare.html') {
    // All registry rows, including newly published sets, use the same live
    // data-progress state. Leave actual totals, links and buttons available.
    replaceSlot(/<div id="testing-preview-summary"[^>]*>/,
      '<div id="testing-preview-summary" aria-live="polite" data-loading-slot="summary">');
  } else if (file === 'statistici.html') {
    // A previous report is hidden only when the owner changes or on first load.
    // Keep the new status outside that hidden container.
    replaceSlot(/(?:<p data-loading-slot="report"[^>]*>[^<]*<\/p>\s*)?<div id="analytics-report-content"(?: hidden)?>/,
      '<p data-loading-slot="report" role="status">Se încarcă statisticile…</p>\n  <div id="analytics-report-content" hidden>');
    html = html.replace('<p class="analytics-loading">Se încarcă statisticile…</p>', '');
  } else if (file === 'simulare.html') {
    replaceSlot(/<p id="sim-subtitle"[^>]*>.*?<\/p>/,
      '<p id="sim-subtitle" role="status"><span data-loading-slot="run">Se încarcă testul…</span></p>');
  } else if (file === 'notite.html') {
    replaceSlot(/(<div id="notebooks"><h1>.*?<\/h1>)<p[^>]*>.*?<\/p>/,
      '$1<p data-loading-slot="notes" role="status">Se deschid caietele…</p>');
  } else if (file === 'cont.html') {
    // account-ui removes the initial panel when it mounts the account form.
    replaceSlot(/(<div class="bb-account-shell" id="bb-account-mount">)(?:<p id="pilot-account-panel"[^>]*>[^<]*<\/p>)?<\/div>/,
      '$1<p id="pilot-account-panel" data-loading-slot="account" role="status">Se deschide contul…</p></div>');
  }
  return html;
}
