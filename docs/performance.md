# Publicarea BioMed și măsurarea încărcării

## Ce face fiecare publicare

La fiecare push pe `main`, [fluxul Pages](../.github/workflows/pages.yml) pornește pe un calculator curat, instalează dependențele din fișierul de blocare și Chromium, apoi rulează `npm run generate`, `npm test` și `npm run package:pages`. Fluxul testează din nou actualizarea offline chiar pe fișierele pregătite pentru livrare. O cerere de integrare rulează verificările fără acces la publicare. Nu există un commit automat înapoi pe ramură.

Generarea păstrează paginile HTML, secțiunile, ancorele și datele educaționale. O lecție nouă își primește automat titlurile pentru „Continuă”, indexul de căutare și resursele offline dacă este înregistrată conform [instrucțiunilor pentru capitole](../README.md). În Testare, fiecare set publicat primește loc pentru progres. O pagină statică fără informații de așteptat se afișează direct. Pentru un tip nou de interfață asincronă, identifică zona pe care modulul o va înlocui în [generatorul de stări de încărcare](../scripts/loading-slots.mjs) și adaugă un caz în [testul corespunzător](../scripts/loading-slots-test.mjs).

Indexul de căutare se construiește local prin extragerea pasajelor cu același cod de căutare folosit în browser. La nevoie, catalogul poate folosi documentele HTML. La deschiderea grilelor, harta este indexată o dată și cardurile goale au direct starea inițială. Toate întrebările rămân accesibile pentru căutare, tipărire și linkuri directe. Sesiunea, notițele, marcajele, răspunsurile și sincronizarea rămân în modulele existente.

## Activarea o singură dată

1. Rulează verificările pe ramura cu aceste modificări, într-o copie curată. Confirmă că `npm run package:pages` a creat un director nou și că testul offline trece. Păstrează ultima versiune funcțională.
2. În [Settings → Pages](https://github.com/danghg18/bio-barrons-umf/settings/pages), alege **GitHub Actions** drept sursă, înainte de integrarea în `main`. Până la schimbarea sursei, publicarea directă din ramură se poate produce independent de teste. Evită două mecanisme de publicare.
3. Integrează modificările verificate în `main`. Dacă integrarea s-a făcut deja, pornește manual **BioMed Pages** pe `main` fără a completa câmpul de revenire. Verifică rezultatul în Actions și mediul `github-pages`. Fluxul cere drepturile de publicare doar în etapa finală, verifică sursa și ignoră un commit între timp depășit.
4. După publicare compară numele cache-urilor din `assets/js/precache-manifest.js` și `nou/precache-manifest.js` cu valorile raportate la împachetare. Pe un dispozitiv cu versiunea veche, lasă o simulare deschisă, așteaptă actualizarea și deschide altă pagină în fila lecției. Verifică și revenirea fără conexiune.

[Documentația GitHub despre publicarea prin fluxuri personalizate](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages) descrie configurarea sursei și permisiunile. Pachetul public include doar cele două ediții statice, resursele lor, imaginile publice originale, licențele, sitemap-ul și robots.txt. Fișierele locale, testele, documentele de lucru și configurațiile private rămân în afara pachetului.

## Actualizarea și revenirea

La prima vizită, pagina poate fi folosită din rețea înainte de finalizarea instalării. Workerul verifică toate resursele din inventarul ediției. Între versiuni reutilizează un răspuns dacă URL-ul exact și amprenta conținutului coincid. Descărcarea eșuată ori conținutul diferit resping instalarea. Pentru actualizare este nevoie temporar de spațiu local suplimentar.

Browserul verifică versiunea la înregistrare, la reconectare și periodic, la intervale de 15 minute cât pagina este vizibilă. Nu există reîncărcare forțată. O pagină deja deschisă rămâne pe resursele sale, inclusiv la schimbări de fragment. O navigare completă ori reîncărcarea după activare folosește noua versiune. Interogările de căutare și datele contului nu sunt salvate în inventarul public.

Un eșec de generare, testare sau împachetare oprește fluxul înainte de publicare. GitHub păstrează pachetul verificat timp de până la 30 de zile, în limita configurată pentru depozit. Pentru revenire, pornește manual **BioMed Pages** pe `main` și introdu în `restore_sha` identificatorul complet al unei versiuni verificate anterioare care conține acest flux. Fluxul acceptă doar un strămoș al versiunii curente, reconstruiește edițiile și le retestează. Nu rescrie istoricul Git. Corectează apoi cauza în `main` înainte de următorul push. Verifică din nou actualizarea într-un browser cu versiunea retrasă.

## Reproducerea locală

Rulează în rădăcina copiei de verificat. Alege un director de ieșire inexistent. Pe un calculator cu Chromium Playwright deja instalat poți omite reinstalarea browserului.

```sh
npm ci
npx playwright install chromium
npm run generate
npm test
npm run package:pages -- tmp/candidat
BB_PAGES_ROOT=tmp/candidat node scripts/offline-release-test.mjs
```

Pentru comparațiile de mai jos, `../baseline` este copia statică a reperului. Scripturile acceptă două directoare și alternează ordinea lor între repetări. Profilul telefonului simulează dimensiunea și atingerea. Nu reproduce viteza procesorului unui telefon fizic.

```sh
node scripts/measure-performance.mjs ../baseline tmp/performance/comparatie-initial.json 5 tmp/candidat tmp/performance/comparatie-final.json
node scripts/measure-personal.mjs ../baseline tmp/performance/paired-baseline.json 5 tmp/candidat tmp/performance/paired-final.json
```

Pentru a compara și etapele, rulează primul script separat pe fiecare copie cu cinci repetări, fără argumentele celei de-a doua versiuni. Salvează rezultatele în același director, cu numele `00-referinta.json`, `01-cautare.json`, `02-lectii.json`, `03-schelet.json`, `04-offline.json` și `05-publicare.json`. Comanda `node scripts/report-performance.mjs tmp/performance` creează raportul cu mediane și diferențe. Timpii de laborator se raportează separat de experiența reală a elevilor.
