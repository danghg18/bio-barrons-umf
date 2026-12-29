# Simulare de biologie

`testare.html#simulation-builder` configures 35-question practice exams from available quiz resources. The chapter order and availability come from the registry/index. `simulare.html?test=<id>#intrebarea-N` resumes an owner-scoped simulation, with ten questions per group. Existing chapter answers, traversals, statistics and mistake rounds are not modified.

## Previous UMF Cluj papers

In `testare.html#archive`, year tabs are for browsing. A specialty button loads an ordered biology paper and starts an elapsed timer with no deadline. The initial download is excluded. Reloading or continuing an active attempt keeps the original start time. Opening the grade goes to that submitted review. Retaking uses a new ID and the same paper. The badge shows the most recently **completed** surviving attempt for this owner and specialty, even when a new one is in progress. History includes both chapter tests and archive papers.

The 22 entries in `simulation-core.js` cover July admission papers and May simulations for 2023–2026 plus March presimulations for 2024–2026. General and dental medicine share the biology content for July 2023, May 2023, March 2024 and March 2025, retaining distinct attempt IDs by specialty. The 18 JSON banks under `assets/data/umf/` contain 610 questions and 3,050 option explanations. Edit the JSON and regenerate the companion files and both offline manifests. Keep the question order, answer keys and PDF page references. The 2023 papers have 25 questions and each subsequent paper has 35.

The GinaMed biology PDFs linked by the registry are the source for prompts, choices and grading keys, including discrepancies. They are third-party transcriptions. The option explanations use only the supplied 17-lesson manual export and its corresponding textbook figures. The source suffix is rendered by the same helper as in the chapter quizzes. Archived reviews can display revised explanations from the current bank when the ID, prompt, options and key still match. If unavailable, the saved explanations remain visible. Stored snapshots and grades stay unchanged. The PDF link appears only after submission. The archive includes only biology papers based on Barron’s. Earlier admissions used a different textbook.

`archiveId` is part of the existing personal simulation snapshot. The user-specific `bb.simulation.v1:` key, immutable submission, outbox, conflict handling and Supabase RPC are shared with chapter tests. Guest practice stays local until account import. Starting from either the archive or an older review checks for an active draft, waits for initial hydration when online and coordinates creation across tabs. Offline devices can create independent drafts, which remain separate in history.

## Selected simulation questions

In `testare.html#recapitulare`, the 34-question review covers selected biology items from the March and May papers. Reading the explanations creates no attempt. The timed practice keeps a separate `recap-simulari` ID, no deadline, its own last completed grade and the same owner-scoped history. Opening the grade returns to the submitted review. The 22 full papers remain unchanged as separate sessions.

The selection in `scripts/generate-site-assets.mjs` lists the original paper IDs and question numbers. Edit the source banks and run `npm run generate` to rebuild the selection, direct-file companions and both precaches. The generator retains the original ID, choice order, key, PDF page and explanation for each question. Shared papers occur once. Only the displayed sequence runs from 1 to 34.

## Sampling and scoring

`simulation-core.js` allocates one question per selected non-exhausted chapter in shuffled rounds until 35 slots are assigned. The preview allocation is the allocation used to create the run. It samples without replacement, shuffles questions, preserves A–E option order, and copies complete question data and source metadata (key, URL, number, dataset version) into the run.

The partial-credit table follows the UMF Cluj **2023** admissions guide, printed page 18 (PDF page 16): https://cdn.umfcluj.ro/uploads/2023/08/Ghid-Admitere-2023-UMFDigital.pdf#page=16 . A concordance is a correct box selection or a correctly unselected incorrect box. One correct option requires all five concordances; two correct options earn 1 for five concordances and 0.5 for four; three or four correct options additionally earn 0.25 for three concordances. Other answers and blanks earn zero. Do not import another university's cancellation/penalty rules.

Equal weight of one point per question and `10 * points / questionCount` without a default point are explicitly **training** choices approved for this feature, not a verified 2026 admission-grade formula. Display two decimals only at the end. Scoring version remains `umf-cluj-2023-equal-weights-v1` and submitted results are frozen. The official 2026 guide and regulation were checked on 30 September 2026; they do not supply the detailed table or grade conversion. See [source verification and exact limits](simulation-scoring-sources.md). This is explicitly biology training, not an official full-exam grade.

## Data and persistence

The existing site generator emits `assets/data/simulation/<storageKey>.json` from each registered authored quiz dataset, exposes its `bankUrl` in the quiz index, and precaches every bank. Runtime loads only selected banks. No datasets are hand-copied or rewritten.

When HTML is opened directly from disk (`file:`), browser policy blocks JSON fetches. The generator also emits identical `.json.js` companions, loaded as classic scripts only for the selected chapters in this mode. Hosted pages continue to request JSON. Missing local files have a specific error; data validation and storage remain shared between both modes.

`simulation-store.js` stores each run separately through `BBUserStorage`, using `bb.simulation.v1:<uuid>`. Authenticated runs enter the durable cloud outbox and transfer their actual question snapshot, answers, dates and scoring version. Existing local rows migrate automatically on hydration. Guest records remain local and are claimed once by the first account, following the existing import boundary; they never move to a second account. Owner changes immediately remove previous content. Unsupported records remain available in the owner export and do not block supported records. The migration and deployment order are documented in [personal synchronization](personal-study-sync.md).

The cloud RPC uses atomic compare-and-swap revisions. Independent question edits merge; same-question concurrent variants are retained in `syncConflicts` and the UI asks the student to review the displayed answers. Answer edits record causal ancestors, so a newer observed edit is distinct from independent offline edits. The acknowledged cloud submission is authoritative; competing local submissions or late answers remain exportable, without recalculating the submitted result. Deletion stores a tombstone and prevents stale devices from resurrecting the run.

Web Locks serialize read/compare/write across tabs; a persisted integer revision rejects stale edits. Browsers lacking Web Locks cannot start a simulation and receive a visible explanation. No new browser dependency is installed. UI operations are queued with owner/epoch and expected revisions. A completed run rejects all further writes.

Chapter tests retain the optional 60/90/120-minute deadline. Papers in the archive always use elapsed time. Store the absolute deadline; reload/background time does not extend it. A write after expiry finalizes first, without applying that answer. The completion timestamp is capped to the deadline. Timekeeping is a local training aid, not proctored exam enforcement.

If a run exceeds the remaining localStorage quota, the browser saves its snapshot and pending revision together in IndexedDB (`bb.simulation-cache.v1`). The editor waits for the transaction to commit before navigation. The same owner can reopen the test from history, including offline. Older tab drafts are recovered on startup. A guest import requires a durable claim by the first account.

If both durable stores fail, a tab copy allows same-tab navigation. If only memory remains, the builder blocks navigation. The player offers a JSON export until the current revision is saved locally or acknowledged by the account. A later unsaved edit restores the warning. Exports include the current snapshot after queued edits finish. The site does not import JSON files.

## Verification and release

`npm run test:simulation` covers all 960 valid-key/answer-mask pairs, balanced sampling, exact authored-data preservation, owner isolation, cloud migration, stale writes, snapshots and deadline enforcement. The archive test compares every paper to the PDF-derived key fixture, checks references, verifies the 25-question flow, repeat grades, nested hosting and offline access. The personal cloud browser test checks cross-device resumption and grade hydration with a mock backend. Browser cases cover real creation/review, history, two tabs, storage quota/export, failed bank requests, navigation/reload, keyboard selection, dialog Escape/Tab/Enter and focus restoration, reduced motion, responsive 1440/768/390/320 widths, fresh offline creation and an installed cache-first worker's first upgrade visit.

After asset changes run `npm run generate`, `npm test`, and `git diff --check`. Changed shared index/storage URLs are versioned in every public consumer. The service worker explicitly permits the simulation query URL to fall back to the precached shell; the UUID identifies local data, never a public server resource. Cache replacement must retain study data. For rollback, regenerate the manifest and deploy the reverted assets together; do not delete simulation records or unrelated caches.
