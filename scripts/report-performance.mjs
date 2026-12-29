// Input files are local measurements. No telemetry or user data is sent anywhere.
import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const dir=resolve(process.argv[2]||'tmp/performance');
const read=async name=>JSON.parse(await readFile(resolve(dir,name+'.json'),'utf8'));
const stages=['00-referinta','01-cautare','02-lectii','03-schelet','04-offline','05-publicare'];
const names=['Reper','Catalog și căutare','Lecții, figuri și grile','Schelet și progres','Actualizări în fundal','Pachetul de publicare'];
const runs=await Promise.all(stages.map(read));
const [first,last,personalBefore,personalAfter]=await Promise.all(['comparatie-initial','comparatie-final','paired-baseline','paired-final'].map(read));
const metrics={lesson:'Textul lecției',figure:'Figura decodată',catalog:'Catalog',resume:'Continuă',search:'Primul rezultat',quiz:'Prima opțiune',test:'Link Testare',progress:'Progres Testare'};
const device={desktop:'Calculator',mobile:'Telefon'};
const labels={cont:'Cont',notite:'Notițe',statistici:'Statistici',testare:'Testare',simulare:'Simulare',glosar:'Glosar'};
const describe=p=>[device[p.device],p.delay?'60 ms în plus':'local',p.warm?'revenire':'prima vizită'].join(' · ');
const matches=(p,q)=>p.device===q.device && p.delay===q.delay && p.warm===q.warm;
const profile=(s,p)=>s.profiles.find(q=>matches(p,q));
const fmt=x=>x==null?'—':String(x).replace('.',',');
const signed=n=>(n>0?'+':'')+fmt(n);
const delta=(a,b)=>signed(b-a)+' ms ('+signed(Math.round((b-a)*1000/a)/10)+'%)';
const span=(s,p,k)=>{
  const sorted=s.measurements.filter(q=>matches(p,q)).map(q=>q[k]).sort((a,b)=>a-b);
  assert.equal(sorted.length,5);
  return sorted[3]-sorted[1];
};
const compare=(a,b,p,key)=>{
  const x=profile(a,p)[key], y=profile(b,p)[key];
  const noisy=Math.abs(x-y)<=Math.max(span(a,p,key),span(b,p,key));
  return delta(x,y)+(noisy?' †':'');
};
const out=[];
const put=(...lines)=>out.push(...lines);
const row=cols=>put('| '+cols.join(' | ')+' |');
const table=cols=>{row(cols);row(cols.map(()=> '---'));};
for(const run of [...runs,first,last]){
  assert.equal(run.profiles.length,8);
  assert.equal(run.measurements.length,40);
  assert.equal(run.repetitions,5);
}
put('# BioMed · Măsurători de încărcare','',
    'Reperul este versiunea bec1b60. Am testat local în Chromium '+last.browser+', pe calculator la 1440 × 900 și pe telefon simulat la 390 × 844 cu atingere. Ambele folosesc procesorul calculatorului. Cifrele sunt mediane din câte cinci rulări. Rezultatele pot diferi pe dispozitive fizice și pe GitHub Pages.','',
    '## Comparația alternată între reper și pachet','',
    'Am alternat ordinea celor două versiuni la fiecare repetare. Această comparație reduce efectul încărcării variabile a calculatorului. Seriile pe etape de mai jos sunt separate.','',
    'În tabele, valorile negative indică un timp mai scurt. Semnul † indică un rezultat neconcludent. Diferența medianelor este cel mult cât cea mai mare distanță dintre quartilele celor două serii. Celelalte valori sunt orientative. Cinci probe nu stabilesc semnificație statistică.','');
table(['Condiții','Căutare (ms)','Diferență','Text lecție (ms)','Diferență','Prima opțiune (ms)','Diferență']);
for(const p of last.profiles){
  const q=profile(first,p);
  row([describe(p),...['search','lesson','quiz'].flatMap(k=>[q[k]+' → '+p[k],compare(first,last,p,k)])]);
}
put('','Căutarea folosește termenul „rinichi”. La prima vizită, indexul comun înlocuiește descărcarea separată a lecțiilor. Volumul măsurat include corpurile răspunsurilor gzip, fără antetele HTTP.','');
table(['Condiții','Cereri inițiale → finale','Octeți inițiali → finali','Deplasare Testare inițială → finală']);
for(const p of last.profiles){
  const q=profile(first,p);
  row([describe(p),...[ 'searchRequests','searchBytes','cls' ].map(k=>fmt(q[k])+' → '+fmt(p[k]))]);
}
put('','### Toate acțiunile din comparația alternată','');
for(const p of last.profiles){
  put('#### '+describe(p),'');
  table(['Acțiune','Inițial (ms)','Final (ms)','Diferență']);
  for(const [k,label] of Object.entries(metrics))row([label,profile(first,p)[k],p[k],compare(first,last,p,k)]);
  put('');
}
put('## Încărcarea zonelor dinamice','',
    'Am alternat versiunile la fiecare repetare în contexte noi, cu un vizitator fictiv, fără acces la serverele de cont. La seria lentă am întârziat cu 400 ms scriptul paginii. Acest test ilustrează o perioadă de așteptare și nu măsoară latența Supabase. „—” indică o formă grafică neobservată, inclusiv când datele au apărut imediat. Glosarul folosește text de încărcare. La Testare, prima acțiune este accesul la primul set. La Simulare am reluat o sesiune locală cu cronometru și întrebări.','');
for(const d of Object.keys(device)){
  put('### '+device[d],'');
  table(['Pagină','Întârziere (ms)','Schelet final (ms)','Vizibil în probe','Link Testare (ms)','Date inițiale (ms)','Date finale (ms)','Diferență']);
  for(const p of personalAfter.profiles.filter(p=>p.device===d)){
    const q=personalBefore.profiles.find(q=>matches(p,q)&&p.page===q.page);
    const spread=data=>{
      const a=data.measurements.filter(x=>matches(x,p)&&x.page===p.page).map(x=>x.readyMs).sort((a,b)=>a-b);
      assert.equal(a.length,5); return a[3]-a[1];
    };
    const flag=Math.abs(q.readyMs-p.readyMs)<=Math.max(spread(personalAfter),spread(personalBefore))?' †':'';
    row([labels[p.page],p.delay,fmt(p.skeletonMs),p.skeletonFramesObserved+'/5',fmt(p.catalogMs),q.readyMs,p.readyMs,delta(q.readyMs,p.readyMs)+flag]);
  }
  put('');
}
put('## Măsurătorile pe etape','',
    'Seriile au rulat succesiv pe același calculator, în paralel cu unele teste de regresie. Sarcina variabilă poate afecta atât câștigurile, cât și încetinirile. Pentru verdictul final folosim și comparația alternată de mai sus.','');
for(let i=1;i<runs.length;i++){
  put('### '+i+'. '+names[i],'');
  for(const p of runs[i].profiles){
    put('#### '+describe(p),'');
    table(['Acțiune','Reper (ms)','Anterior (ms)','Acum (ms)','Față de anterior','Față de reper']);
    for(const [k,label] of Object.entries(metrics)){
      row([label,profile(runs[0],p)[k],profile(runs[i-1],p)[k],p[k],compare(runs[i-1],runs[i],p,k),compare(runs[0],runs[i],p,k)]);
    }
    put('','Căutare cu '+p.searchRequests+' cereri și '+p.searchBytes+' octeți transferați. Deplasare cumulată în Testare de '+fmt(p.cls)+'.','');
  }
}
put('## Metodă și limite','',
    '- Server static local sub /bio-barrons-umf/, fără cache HTTP. Prima vizită înseamnă resurse livrate prin rețea fără service worker. Starea de studiu se păstrează în cadrul scenariului. Revenirea folosește un worker instalat. Fiecare profil lent adaugă 60 ms pe cerere și păstrează lățimea de bandă locală.',
    '- Timpii pornesc la navigare, cu excepția căutării, care pornește la deschiderea paletei. Măsurăm primul titlu vizibil din Sistemul digestiv, apoi decodarea figurii finale după derulare. În catalog așteptăm linkul capitolului și separat linkul „Continuă”.',
    '- La Grile asociative verificăm că prima opțiune este activă și că se poate bifa și debifa. În Testare așteptăm linkul și apoi progresul. Deplasarea reprezintă suma evenimentelor layout-shift fără interacțiune până la două cadre după progres. Este o măsurare parțială, nu scorul CLS al întregii vizite.',
    '- În fișierele brute, setup indică instalarea observată o dată pe profil de dispozitiv. Înregistrarea automată poate începe înaintea cronometrării. Nu folosim această valoare pentru o promisiune privind descărcarea inițială.',
    '- Fișierele JSON alăturate conțin fiecare probă și medianele. Verificările pentru sincronizare și schimbarea contului folosesc date fictive, separat de cronometrarea încărcării paginilor.','');
await writeFile(resolve(dir,'MASURATORI.md'),out.join('\n'));
console.log('Saved performance report in',dir);
