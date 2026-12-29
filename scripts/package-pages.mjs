// Package only the two public inventories and existing public static assets.
// No project docs, scripts, mocks, snapshots, database files or local output.
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {lstat, mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = resolve(import.meta.dirname, '..');
const prefix = 'https://biomed.invalid/bio-barrons-umf/';
const editions = [
  ['', 'sw.js', 'assets/js/precache-manifest.js', 'biologie-atlas-'],
  ['nou/', 'nou/sw.js', 'nou/precache-manifest.js', 'biomed-softly-']
];
const assets = /^(?:assets\/|nou\/assets\/)[\p{L}\d._ /()-]+\.(?:js|css|json|jpg|jpeg|png|svg|webp|ttf|woff2?|txt)$/iu;
const document = /^(?:nou\/)?(?:[\w-]+\.html|manifest\.json|[\w-]+\.(?:js|css))$/;
const icons = /^(?:apple-touch-icon|icon-\d+)\.png$/;

function localPath(reference, base) {
  const url = new URL(reference, prefix + base);
  if (!url.href.startsWith(prefix) || url.hash) throw Error('Outside deployment: ' + reference);
  const path = decodeURIComponent(url.pathname.slice(new URL(prefix).pathname.length));
  if (path.split('/').some(part => !part || part.startsWith('.')) || path.includes('\\') ||
      !(assets.test(path) || document.test(path) || icons.test(path))) throw Error('Unexpected public path: ' + path);
  return path;
}

async function bytes(directory, path) {
  const file = resolve(directory, path);
  if (!file.startsWith(directory + sep) || await realpath(file) !== file || !(await lstat(file)).isFile()) {
    throw Error('Invalid public file: ' + path);
  }
  return readFile(file);
}

export async function inspectRelease(directory) {
  directory = await realpath(directory);
  const files = new Set(['sitemap.xml','robots.txt']);
  const versions = [];
  for (const [base, worker, manifest, name] of editions) {
    const json = (await bytes(directory, manifest)).toString().split('self.BIO_PRECACHE = ')[1];
    const {cacheName, assets:urls, integrity} = JSON.parse(json.trim().replace(/;$/, ''));
    if (!urls.length || urls.length !== new Set(urls).size || urls.length !== integrity.length ||
        !urls.includes('index.html') || !urls.includes('manifest.json')) throw Error('Invalid inventory ' + manifest);
    const digest = createHash('sha256').update(await bytes(directory, worker));
    for (const [i,url] of urls.entries()) {
      const file = localPath(url,base);
      const content = await bytes(directory,file);
      const expected = 'sha256-' + createHash('sha256').update(content).digest('base64');
      if (integrity[i] !== expected) throw Error('Integrity mismatch: ' + file);
      digest.update(url).update(content);
      files.add(file);
    }
    if (cacheName !== name + digest.digest('hex').slice(0,12)) throw Error('Version mismatch: ' + worker);
    versions.push(cacheName);
    files.add(worker);
    files.add(manifest);
  }
  return {files,versions};
}

export async function packagePages(output) {
  const destination = resolve(output);
  if (await lstat(destination).catch(e=>{ if (e.code !== 'ENOENT') throw e; })) {
    throw Error('Output already exists: ' + destination);
  }
  const {files, versions} = await inspectRelease(root);
  // Retain original image URLs, font licenses and the nested redirect even
  // if no current lesson links to them. Never glob untracked local files.
  const tracked = execFileSync('git',['ls-files','-z','--','assets','nou'],{cwd:root,encoding:'utf8'}).split('\0');
  for (const path of tracked) {
    if (path === 'nou/auth-redirect.js' ||
       (assets.test(path) && /(?:\.(?:jpg|jpeg|png|svg|webp)(?:\.json)?|OFL\.txt)$/i.test(path))) {
      files.add(localPath(path,''));
    }
  }
  await mkdir(dirname(destination),{recursive:true});
  const staging = await mkdtemp(destination + '-building-');
  try {
    for (const file of files) {
      const target = resolve(staging,file);
      await mkdir(dirname(target),{recursive:true});
      await writeFile(target,await bytes(root,file),{flag:'wx'});
    }
    const check = await inspectRelease(staging);
    if (check.versions.join() !== versions.join()) throw Error('Files changed during packaging');
    await rename(staging,destination);
  } catch (error) {
    await rm(staging,{recursive:true,force:true});
    throw error;
  }
  console.log('Verified', files.size, 'public files in', destination, ...versions);
}

if (resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await packagePages(process.argv[2] || 'tmp/pages');
}
