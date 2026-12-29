import {publishedResources} from './site-registry.mjs';
const escape = value => String(value).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

// Locate explicit, balanced elements in the authored catalog without serializing
// the rest of the document (in particular the protected lesson prose).
function elements(source, className) {
  const result=[];
  const pattern=/<([a-z][\w-]*)\b[^>]*\bclass="([^"]*)"[^>]*>/gi;
  for (const opening of source.matchAll(pattern)) {
    if(!opening[2].split(/\s+/).includes(className)) continue;
    const tags=new RegExp(`<\\/?${opening[1]}\\b[^>]*>`,'gi');
    tags.lastIndex=opening.index+opening[0].length;
    let depth=1, close;
    while(depth && (close=tags.exec(source))) depth+=close[0].startsWith('</')?-1:1;
    if(depth) throw new Error(`Unclosed ${className}`);
    result.push({start:opening.index,end:tags.lastIndex,open:opening[0],body:source.slice(opening.index+opening[0].length,close.index),tag:opening[1]});
  }
  return result;
}
function replaceElements(source,className,render) {
  for(const node of elements(source,className).reverse()) source=source.slice(0,node.start)+render(node)+source.slice(node.end);
  return source;
}
function metadata(source,kind,name,value) {
 const tag=`<meta ${kind}="${name}" content="${escape(value)}">`;
 const pattern=new RegExp(`<meta\\s+${kind}="${name}"[^>]*>`,'i');
 return pattern.test(source)?source.replace(pattern,()=>tag):source.replace('</head>',tag+'\n</head>');
}
// The first paint uses the same catalog structure as analytics hydration. Build
// every row from canonical metadata so drafts and newly published sets never
// depend on JavaScript replacing stale links in the delivered document.
function testingCatalog(source,registry,quizzes) {
 const groups=new Map();
 for(const chapter of registry.CHAPTERS.concat((registry.BIO_SITE.quizCollections || []).filter(item=>item.done))) {
  if(!groups.has(chapter.cat)) groups.set(chapter.cat,[]);
  groups.get(chapter.cat).push(chapter);
 }
 let groupNumber=0;
 const html=[...groups].map(([category,chapters])=>{
  groupNumber++;
  const rows=chapters.map(chapter=>{
   const quiz=quizzes.find(item=>item.chapterNum===chapter.num);
   const content=`<span class="lab-item-num">${escape(chapter.shortLabel || String(chapter.num).padStart(2,'0'))}</span><span class="testing-chapter-name"><span class="lab-item-title">${escape(chapter.name)}</span><span class="lab-item-tags">${quiz ? quiz.questions.length + ' de grile' : 'Test în pregătire'}</span></span>`;
   if(!quiz) return `<div class="testing-chapter-row is-unavailable"><button type="button" class="lab-item lab-item-soon" data-chapter="${chapter.num}" disabled>${content}<span class="testing-start">În curând</span></button></div>`;
   return `<div class="testing-chapter-row is-unstarted"><a class="lab-item lab-item-done" id="testing-quiz-${chapter.num}" data-chapter="${chapter.num}" href="${escape(quiz.url)}">${content}<span class="testing-start">Rezolvă <span aria-hidden="true">↗</span></span></a><div class="testing-row-progress"><span class="testing-unstarted">Se încarcă progresul…</span></div><a class="testing-stats-link" id="testing-stats-${chapter.num}" href="statistici.html?capitol=${chapter.num}" aria-label="Statistici: ${escape(chapter.name)}">Statistici <span aria-hidden="true">→</span></a></div>`;
  }).join('');
  return `<section class="testing-category" aria-labelledby="testing-category-${groupNumber}"><div class="testing-category-head"><span>${String(groupNumber).padStart(2,'0')}</span><h2 id="testing-category-${groupNumber}">${escape(category)}</h2></div>${rows}</section>`;
 }).join('');
 return replaceElements(source,'lab-bento-grid',node=>node.open+'\n'+html+'\n    </'+node.tag+'>');
}

function lessonCatalog(source, registry) {
 const groups = new Map();
 for (const chapter of registry.CHAPTERS) {
   if (!groups.has(chapter.cat)) groups.set(chapter.cat, []);
   groups.get(chapter.cat).push(chapter);
 }
 const html = [...groups].map(([category, chapters], index) => {
   const rows = chapters.map(({num, name, done, url}) => {
     const label = `<span class="lab-item-num">${String(num).padStart(2,'0')}</span><span class="lab-item-title">${escape(name)}</span>`;
     if (!done || !url) return `<button class="lab-item lab-item-soon" type="button" disabled>${label}<span class="sr-only">În pregătire</span></button>`;
     return `<a class="lab-item lab-item-done" id="lectia-${num}" data-lesson="${num}" href="${escape(url)}">${label}<span class="lab-item-progress sr-only"></span><svg class="lesson-check" viewBox="0 0 20 20" aria-hidden="true" width="18" height="18"><circle cx="10" cy="10" r="9"/><path pathLength="1" d="m5.9 10.1 2.8 2.8 5.6-6"/></svg></a>`;
   }).join('\n          ');
   return `<section class="lesson-group" aria-labelledby="group-${index}">
        <h3 id="group-${index}">${escape(category)}</h3>
        <div class="lab-bento-items">
          ${rows}
        </div>
      </section>`;
 }).join('\n      ');
 return replaceElements(source,'lesson-groups',node=>node.open+'\n      '+html+'\n    </'+node.tag+'>');
}

function catalog(source,registry,quizzes,testing) {
 if(!testing) return lessonCatalog(source,registry);
 source=testingCatalog(source,registry,quizzes);
 source=source.replace(/(<span\b[^>]*id="lab-testing-count"[^>]*>)[\s\S]*?(<\/span>)/,`$1${quizzes.length} seturi disponibile · ${quizzes.reduce((n,q)=>n+q.questions.length,0)} de grile$2`);
 return source;
}

export function renderPublicMetadata(source,file,registry,quizIndex) {
 const {chapters,resources}=publishedResources(registry);
 const urls=new Set(resources.filter(r=>r.kind==='quiz').map(r=>r.url));
 const quizzes=quizIndex.filter(q=>urls.has(q.url));
 const year=registry.BIO_SITE.admissionYear;
 if(!Number.isInteger(year)) throw new Error('BIO_SITE.admissionYear must identify the intended admission year');
 const chapter=chapters.find(c=>c.url===file),quiz=quizzes.find(q=>q.url===file);
 let description;
 if(file==='index.html') description=`Biologie pentru admiterea la UMF Cluj ${year}: ${chapters.length} lecții publicate, ${quizzes.length} seturi și ${quizzes.reduce((n,q)=>n+q.questions.length,0)} de grile. Acces gratuit.`;
 else if(file==='testare.html') description=`${quizzes.length} seturi cu ${quizzes.reduce((n,q)=>n+q.questions.length,0)} de grile de biologie pentru UMF Cluj ${year}, cu verificare și explicații. Acces gratuit.`;
 else if(file==='simulare.html') description=`Antrenament de biologie cu 25 sau 35 de întrebări și notă orientativă. Formula detaliată de admitere pentru ${year} nu este confirmată.`;
 else if(chapter) description=`${chapter.name}: lecție de biologie pentru pregătirea admiterii la UMF Cluj ${year}, după manualul Barron’s. Acces gratuit.`;
 else if(quiz) description=`${quiz.questions.length} de grile pentru ${quiz.name}, cu baremul cărții și explicații pentru fiecare variantă. Pregătire UMF Cluj ${year}.`;
 if(description) {
   source=metadata(source,'name','description',description);
   source=metadata(source,'property','og:description',description);
 }
 if(file==='index.html'||file==='testare.html') source=catalog(source,registry,quizzes,file==='testare.html');
 return source;
}
