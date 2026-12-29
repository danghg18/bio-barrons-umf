import assert from 'node:assert/strict';
import {mkdtemp, rm, appendFile, readFile, readdir, rename, copyFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {inspectRelease,packagePages} from './package-pages.mjs';

const tmp = await mkdtemp(join(tmpdir(),'biomed-package-'));
const target = join(tmp,'candidate');
try {
  await packagePages(target);
  const original = await inspectRelease(target);
  const paths = await readdir(target,{recursive:true});
  for (const file of ['index.html','nou/lectii.html','nou/index.html','assets/data/catalog-search.json','nou/auth-redirect.js','nou/sw.js','sw.js']) {
    assert.ok(paths.includes(file),file);
  }
  assert.ok(!paths.some(file=>/^(?:docs|scripts|tests|tmp|data|supabase|output|\.github|\.git|node_modules)\b|\.md$|\.example\.js$/.test(file)));
  await assert.rejects(packagePages(target),/already exists/);
  const lesson = join(target,'sistemul_renal_complet.html');
  await rename(lesson,lesson+'.backup');
  await assert.rejects(inspectRelease(target),{code:'ENOENT'});
  await copyFile(lesson+'.backup',lesson);
  await appendFile(lesson,'<!-- unwanted change -->');
  await assert.rejects(inspectRelease(target),/Integrity mismatch/);
  await rename(lesson+'.backup',lesson);
  const worker = join(target,'nou/sw.js');
  const before = await readFile(worker);
  await appendFile(worker,'\n// different worker');
  await assert.rejects(inspectRelease(target),/Version mismatch/);
  assert.ok(before.length > 0 && original.versions.length === 2);
  console.log('Pages package rejects missing or mismatched files and never overwrites an existing release');
} finally { await rm(tmp,{recursive:true,force:true}); }
