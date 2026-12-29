import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const attributes = tag => Object.fromEntries(
  [...tag.matchAll(/\b([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value])
);

const respiratoryAlt = 'Figura 17.1. Organele și structurile sistemului respirator uman';
const testPlate = new URL('assets/images/chapters/respiratory-system/atlas/test-17-1.png', root);
const png = await readFile(testPlate);
assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', 'The test plate is a local PNG');
assert.equal(png.toString('ascii', 12, 16), 'IHDR');
const dimensions = [png.readUInt32BE(16), png.readUInt32BE(20)];
assert.deepEqual(dimensions, [1934, 1333], 'Figure 17.1 test plate dimensions');

for (const catalog of ['index.html', 'nou/lectii.html']) {
  const catalogUrl = new URL(catalog, root);
  const lessonUrl = new URL('sistemul_respirator.html', catalogUrl);
  const [catalogHtml, lessonHtml] = await Promise.all([
    readFile(catalogUrl, 'utf8'), readFile(lessonUrl, 'utf8')
  ]);
  const figures = [...lessonHtml.matchAll(/(<figure\b[^>]*>)([\s\S]*?)<\/figure>/g)]
    .filter(([, tag]) => attributes(tag)['data-source-figure'] === '17.1');
  assert.equal(figures.length, 1, `${catalog}: unique respiratory lesson figure 17.1`);
  const [, figure, content] = figures[0];
  const source = attributes(figure)['data-test-src'];
  assert.ok(source, `${catalog}: figure 17.1 has a test plate`);
  assert.equal(new URL(source, lessonUrl).href, testPlate.href);
  assert.ok(content.includes('<figcaption>' + respiratoryAlt), `${catalog}: alt text follows the lesson caption`);
  const links = [...catalogHtml.matchAll(/(<a\b[^>]*>)([\s\S]*?)<\/a>/g)]
    .filter(([, tag]) => attributes(tag).id === 'plate');
  assert.equal(links.length, 1, `${catalog}: unique plate link`);
  assert.equal(attributes(links[0][1]).href, 'sistemul_respirator.html#anatomie', `${catalog}: direct anatomy link`);
  const previews = [...links[0][2].matchAll(/<img\b[^>]*>/g)]
    .map(([tag]) => attributes(tag)).filter(image => image.alt === respiratoryAlt);
  assert.equal(previews.length, 1, `${catalog}: unique respiratory preview`);
  const [demo] = previews;
  assert.equal(new URL(demo.src, catalogUrl).href, testPlate.href, `${catalog}: reuse the test plate from the lesson`);
  assert.deepEqual([demo.width, demo.height], dimensions.map(String), `${catalog}: preserve the plate's intrinsic dimensions`);
}

// The standalone Softly landing page still demonstrates the nervous system.
{
  const catalog = 'nou/index.html', lesson = 'nou/sistemul_nervos.html';
  const description = 'Componentele trunchiului cerebral și ale diencefalului';
  const catalogUrl = new URL(catalog, root);
  const lessonUrl = new URL(lesson, root);
  const [catalogHtml, lessonHtml] = await Promise.all([
    readFile(catalogUrl, 'utf8'), readFile(lessonUrl, 'utf8')
  ]);
  const demoFigures = [...catalogHtml.matchAll(/<img\b[^>]*>/g)]
    .map(([tag]) => attributes(tag))
    .filter(image => image.alt === description);
  assert.equal(demoFigures.length, 1, `${catalog}: lesson preview image must exist and be unambiguous`);
  const currentFigures = [...lessonHtml.matchAll(/<img\b[^>]*>/g)]
    .map(([tag]) => attributes(tag))
    .filter(image => image.alt === description);
  assert.equal(currentFigures.length, 1, `${lesson}: matching current lesson figure must be unambiguous`);
  const current = currentFigures[0];
  const demo = demoFigures[0];
  assert.ok(current.src && demo.src, `${catalog}: both images must have a source`);
  const currentAsset = new URL(current.src, lessonUrl);
  assert.ok(currentAsset.href.startsWith(root.href), `${lesson}: figure must use a local asset`);
  assert.equal(new URL(demo.src, catalogUrl).href, currentAsset.href,
    `${catalog}: preview must reuse the current lesson figure`);
  assert.ok((await stat(currentAsset)).isFile(), `${catalog}: preview asset must exist`);
  for (const name of ['alt', 'width', 'height']) {
    assert.ok(current[name], `${lesson}: figure must declare ${name}`);
    assert.equal(demo[name], current[name], `${catalog}: preview ${name} must match its lesson figure`);
  }
}

console.log('PASS: lesson catalogs use the respiratory test plate and /nou retains its nervous-system illustration.');
