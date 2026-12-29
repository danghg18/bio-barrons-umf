/* Pure sampling and training scores. The 2023 concordance table is retained.
 * Official 2026 guide/regulation checked 2026-09-30 do not specify the detailed
 * scoring table or grade conversion. This remains biology-only training; equal
 * question weights and normalization to 10 are BioMed choices. See docs/simulation-scoring-sources.md.
 * Keep SCORING unchanged: no formula change, no historical result migration. */
(function () {
  'use strict';
  const COUNT = 35;
  const SCORING = 'umf-cluj-2023-equal-weights-v1';
  const clone = value => JSON.parse(JSON.stringify(value));
  const normalize = values => [...new Set((Array.isArray(values) ? values : []).filter(x => /^[A-E]$/.test(x)))].sort();
  function scoreQuestion(correct, selected) {
    const key = normalize(correct), answer = normalize(selected);
    if (!answer.length) return 0;
    const matches = [...'ABCDE'].filter(letter => key.includes(letter) === answer.includes(letter)).length;
    if (matches === 5) return 1;
    if (key.length >= 2 && matches === 4) return .5;
    if (key.length >= 3 && matches === 3) return .25;
    return 0;
  }
  function shuffle(values, random = Math.random) {
    const result = values.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  function allocate(chapters, random = Math.random) {
    if (!chapters.length || chapters.reduce((sum, chapter) => sum + chapter.questions.length, 0) < COUNT) {
      throw new Error('Alege capitole care conțin împreună cel puțin 35 de întrebări.');
    }
    const allocation = chapters.map(chapter => ({chapterNum:chapter.chapterNum, count:0, capacity:chapter.questions.length}));
    let remaining = COUNT;
    while (remaining) {
      for (const item of shuffle(allocation.filter(item => item.count < item.capacity), random)) {
        if (!remaining) break;
        item.count++; remaining--;
      }
    }
    return allocation.map(({chapterNum, count}) => ({chapterNum, count}));
  }
  function create(banks, allocation, minutes, now, id, random = Math.random) {
    if (![0,60,90,120].includes(minutes)) throw new Error('Durata testului nu este validă.');
    const selected = [];
    for (const item of allocation) {
      const bank = banks.find(bank => bank.chapterNum === item.chapterNum);
      if (!bank || !Number.isInteger(item.count) || item.count < 0 || item.count > bank.questions.length) throw new Error('Capitolele s-au schimbat. Alege-le din nou.');
      shuffle(bank.questions, random).slice(0,item.count).forEach(question => selected.push({
        ...clone(question), chapterNum:bank.chapterNum, chapterName:bank.name || '', sourceKey:bank.storageKey || String(bank.chapterNum), sourceUrl:bank.url || '', sourceVersion:bank.version || 1
      }));
    }
    if (selected.length !== COUNT || new Set(selected.map(q => q.sourceKey + ':' + q.id)).size !== COUNT) throw new Error('Nu s-au putut genera 35 de întrebări distincte.');
    return {version:1, scoringVersion:SCORING, id, revision:0, status:'active', startedAt:now,
      deadline:minutes ? now + minutes * 60000 : null, minutes, allocation:clone(allocation),
      questions:shuffle(selected,random), answers:Array.from({length:COUNT},()=>[]), completedAt:null, result:null};
  }
  // Different specialties keep separate attempts even when the biology papers coincide.
  const sessions = {
    7: {kind:'Admitere', monthName:'Iulie', filePrefix:'admitere'},
    5: {kind:'Simulare', monthName:'Mai', filePrefix:'simulare'},
    3: {kind:'Presimulare', monthName:'Martie', filePrefix:'simulare'}
  };
  const archive = [
    [2026, 7], [2026, 5], [2026, 3],
    [2025, 7], [2025, 5], [2025, 3, true],
    [2024, 7], [2024, 5], [2024, 3, true],
    [2023, 7, true], [2023, 5, true]
  ].flatMap(([year, month, shared]) => ['g','d'].map(code => {
    const id = [year, month, code].join('-');
    const storageKey = shared ? year + '-' + month + '-g' : id;
    const specialty = code === 'g' ? 'Medicină generală' : 'Medicină dentară';
    const {kind, monthName, filePrefix} = sessions[month];
    const title = kind + ' · ' + monthName + ' ' + year + ' · ' + specialty;
    const slug = code === 'g' ? 'generala' : 'dentara';
    const pdf = 'https://platform.ginamed.ro/grile/subiecte-pdf/' + filePrefix + '-cluj-napoca-medicina-' +
      slug + '-' + year + '-' + month + '-biologie-barrons-GinaMed.pdf';
    return {id, year, kind, monthName, specialty, title, pdf, count:year === 2023 ? 25 : 35,
      storageKey, bankUrl:'assets/data/umf/' + storageKey + '.json'};
  }));
  // A practice selection, separate from the dated papers and their grades.
  const recap = {
    id:'recap-simulari', storageKey:'recap-simulari', kind:'Recapitulare',
    title:'Recapitulare · Simulări 2023–2026', count:34, bankUrl:'assets/data/umf/recap-simulari.json'
  };
  function archiveEntry(id) { return id === recap.id ? recap : archive.find(entry => entry.id === id); }
  function paperLabel(entry) {
    const shared = archive.some(p => p.id !== entry.id && p.storageKey === entry.storageKey);
    return entry.monthName + ' ' + entry.year + ' · ' + (shared ? 'Ambele specializări' : entry.specialty);
  }
  function createArchive(archiveId, bank, now, id) {
    const entry = archiveEntry(archiveId);
    if (!entry || bank.storageKey !== entry.storageKey || bank.version !== 1 ||
        !Array.isArray(bank.questions) || bank.questions.length !== entry.count ||
        !bank.questions.every((q,i) => q.number === i+1 && q.prompt && q.options?.length === 5 &&
          q.options.every((o,j) => o.letter === 'ABCDE'[j] && o.text && o.why) &&
          Array.isArray(q.correct) && /^[A-E]{1,4}$/.test(q.correct.join('')) &&
          normalize(q.correct).join('') === q.correct.join(''))) {
      throw new Error('Subiectul este incomplet. Reîncarcă pagina și încearcă din nou.');
    }
    const questions = clone(bank.questions).map(q => {
      const paper = entry === recap ? archiveEntry(q.sourceKey) : entry;
      if (!paper?.pdf) throw new Error('Lipsește sursa grilei. Reîncarcă pagina.');
      const chapterName = entry === recap ? paperLabel(paper) + ' · Grila ' + q.sourceNumber : entry.title;
      return {...q, chapterName, sourceKey:paper.id, sourceVersion:bank.version, sourceUrl:paper.pdf};
    });
    return {version:1, scoringVersion:SCORING, id, archiveId, revision:0, status:'active',
      startedAt:now, deadline:null, minutes:0, allocation:[], questions,
      answers:questions.map(()=>[]), completedAt:null, result:null};
  }
  function result(run) {
    const scores = run.questions.map((question,index) => scoreQuestion(question.correct,run.answers[index]));
    const points = scores.reduce((sum,score) => sum + score,0);
    return {scores,points,grade:10 * points / scores.length,full:scores.filter(x=>x===1).length,
      partial:scores.filter(x=>x>0 && x<1).length,zero:scores.filter(x=>x===0).length};
  }
  window.BBSimulationCore = {COUNT,SCORING,normalize,scoreQuestion,allocate,create,archive,recap,archiveEntry,paperLabel,createArchive,result};
}());
