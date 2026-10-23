# Sincronizare și blocarea filelor — 23 octombrie 2026

Raport: salvarea pare blocată, „Verifică” uneori nu răspunde până la o reîncărcare forțată. Chrome a afișat un avertisment de consum excesiv pentru lecția „Sistemul nervos”.

Verificarea live a găsit proiectul Supabase activ, tabelele cu RLS și ambele RPC-uri prezente. Cererile Data API din fereastra de loguri verificată au răspuns cu HTTP 200; timpii serverului erau sub o secundă. Logurile interne PostgREST conțineau mesaje de timeout, fără o asociere demonstrată cu aceste cereri. Nu s-a modificat schema sau conținutul conturilor.

## Cauza reprodusă local

`user-storage.js` schimba `writer` la fiecare hidratare, inclusiv pentru înregistrări identice primite din cloud. Două file ale aceluiași cont rescriau reciproc date neschimbate. Cu 1.000 de înregistrări simulate, două reîmprospătări produceau 2.000 de rescrieri și notificări de storage. Consumatorii reciteau datele la fiecare notificare: evidențierile deserializau și întregul istoric, iar analytics punea câte o tranzacție în coadă pentru fiecare invalidare, înaintea verificărilor cerute de student. Verificarea periodică a întregului cloud amplifica problema.

Acesta este un mecanism confirmat în teste care explică supraîncărcarea filei; nu s-a capturat un profil de performanță al blocajului original din producție.

## Remediere

- Păstrează `writer` și octeții înregistrării când valoarea, revizia pending și baza de merge sunt identice. Scrierile eșuate, păstrate doar în memorie, rămân eligibile pentru persistare.
- Confirmă reviziile uploadate fără invalidarea consumatorilor când payload-ul nu s-a schimbat. Schimbările reale și tombstones notifică în continuare.
- Citește numai payload-urile prefixului cerut prin `entries()`. Evidențierile nu mai clonează datele grilelor sau simulărilor.
- Include cheia în notificările dintre file și ignoră cheile irelevante în highlights/analytics.
- Grupează invalidările analytics, păstrând cel mult o recitire în așteptare. O modificare sosită în timpul unei tranzacții poate programa următoarea recitire.
- Citește direct revizia pending a înregistrării în bucla de upload, fără clonarea repetată a întregului cont.
- Păstrează optimizarea locală existentă care limitează recitirile automate/focus la cinci minute. Uploadurile, reconectarea și retry explicit rămân imediate.

Datele, UUID-urile încercărilor, proprietarii, barierele de ștergere și regulile CAS sunt păstrate.

## Regresii

- `scripts/sync-performance-test.mjs`: eșua înainte cu 2.000 de rescrieri; după remediere produce zero. Verifică citirile pe prefix, confirmarea reviziilor și notificarea ștergerilor reale.
- `scripts/quiz-sync-verification-test.mjs`: 100 de invalidări nu mai pun sute de tranzacții în fața verificării; păstrează și testele pentru reset real și salvarea istoricului.
- `scripts/sync-large-account-browser-test.mjs`: 1.000 de înregistrări simulate, două file autentificate, lecția „Sistemul nervos” și grilele „Sângele”; reîmprospătări fără avalanșă de evenimente, navigare și verificare salvată cu tot istoricul păstrat, în ediția clasică și `nou/`.

Testele folosesc exclusiv mock-uri și baze locale. Rezultatele locale nu confirmă publicarea sau repararea unei file deja deschise pe site.

## Verificare executată

Au trecut `npm run test:accounts` (38 scenarii în browser, toate cele 18 colecții, regresiile de sincronizare și attempt ID), `npm run test:personal`, `npm run test:highlights`, ambele regresii noi, `npm run generate:check` și `git diff --check`. Verificarea cu două file și 1.000 de înregistrări a trecut separat pentru clasic și `nou/`.

`npm test` nu este verde: validarea se oprește la duplicatele locale neversionate `assets/js/chapters-data 2.js` și `assets/js/chapters-data 3.js`, prezente înaintea intervenției. Într-o copie temporară a fișierelor versionate și a noilor regresii, validarea a trecut pentru 42 de pagini. Testul smoke a trecut intrările directe în lecții, apoi s-a oprit la o navigare Endocrin → Metabolism: enumeră și ruta veche `grile-61-64`, care redirecționează intenționat, în timp ce testul încearcă deja următoarea rută. HTML-ul, datele cu redirecționarea și testul smoke nu au fost modificate în această intervenție. Nu se revendică trecerea întregii suite smoke sau a segmentului offline care urmează acelei verificări.

La diagnostic, codul public de storage de pe Vercel corespundea versiunii de dinaintea remedierii. Pachetul de publicare este izolat de modificările locale de aspect și de duplicate; manifestele sunt regenerate din acea copie curată. Publicarea și paritatea fișierelor servite se verifică separat după push.
