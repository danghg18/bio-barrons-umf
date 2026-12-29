import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

// Use the same HTML parser and passage boundaries as the in-page search.
// Nothing from a lesson executes. No external resources are needed at build time.
export async function buildCatalogSearch(chapters, root) {
  const browser = await chromium.launch({headless:true});
  const records = [];
  try {
    const page = await browser.newPage({offline:true, serviceWorkers:'block'});
    await page.route('**/*', route => route.abort());
    await page.addScriptTag({content:await readFile(new URL('assets/js/search-text.js', root), 'utf8')});
    for (const chapter of chapters) {
      const html = await readFile(new URL(chapter.url, root), 'utf8');
      const sections = await page.evaluate(source => {
        const document = new DOMParser().parseFromString(source, 'text/html');
        const groups = new Map();
        for (const {section, sectionId, text} of window.BBSearchText.index(document)) {
          if (!groups.has(section)) {
            const heading = section.querySelector('h1,h2,h3');
            const title = heading?.textContent.replace(/\s+/g,' ').trim() || '';
            groups.set(section, {id:sectionId, title, passages:[]});
          }
          groups.get(section).passages.push(text);
        }
        return [...groups.values()];
      }, html);
      if (!sections.length || sections.some(s => !s.id)) throw new Error('Empty search source: ' + chapter.url);
      records.push({url:chapter.url, sections});
    }
  } finally {
    await browser.close();
  }
  const path = 'assets/data/catalog-search.json';
  const content = JSON.stringify({version:1, chapters:records}) + '\n';
  const version = createHash('sha256').update(content).digest('hex').slice(0, 12);
  return {path, content, url:path + '?v=' + version};
}

// Store the versioned URL on the consumer. It doesn't request the index
// until the palette opens. A nested edition resolves it against its asset base.
export function renderCatalogSearch(html, url) {
  if (!html.includes('src="assets/js/home.js')) return html;
  const home = /<script src="assets\/js\/home\.js[^"]*"(?: data-search-index="[^"]*")?>/;
  if (!home.test(html)) throw new Error('Missing catalog runtime');
  if (html.includes('id="lab-continue"') && !html.includes('src="assets/js/notebook-sections.js"')) {
    html = html.replace(home, '<script src="assets/js/notebook-sections.js"></script>\n$&');
  }
  return html
    .replace(/src="assets\/js\/search-text\.js[^"]*"/, 'src="assets/js/search-text.js?v=catalog1"')
    .replace(home, '<script src="assets/js/home.js?v=catalog1" data-search-index="' + url + '">');
}
