# Must finish before 10 Nov 2026

Features need a paid, capable AI; content can keep coming after 10 Nov through the free Claude Project. Uttam decides the order. Update this file at the end of every session.

## Done (21 Oct)

- [x] PWA shell, offline cache, update prompt, dark default + light theme, phone/iPad layouts
- [x] Pack format v1, validation, import by paste / file / `.kagaku` zip, demo pack
- [x] Private content-repo sync (token in Settings) — waiting for the repo to exist
- [x] Home: daily goal, streak, JA countdown (editable date), subject progress, backup reminder
- [x] Subject → Units/Class filters → chapters with progress
- [x] Chapter: To Remember (formulas, notes, tables, trends, self-test hide), Practice, Galti, Notes
- [x] Practice: all 8 formats, shuffle, distractor pool, "None of these" both ways, combo streak, reasons for mistakes
- [x] Questions generated from tables and trends (forward, reverse, true/false, match, ordering, highest/lowest)
- [x] Galti Notebook: auto-add, manual photo add with rotate/brighten, reasons, graduation (2–4 in a row), mistake patterns, mistakes practice/test
- [x] CBT in NTA layout: instructions, sections, palette states, Save & Next / Mark for Review / Clear, timer, submit, analysis (score, accuracy, time per question, section and chapter breakdown)
- [x] Create-your-own test (Subject → Chapters → Preferences), configurable marking schemes incl. JA partial marking; papers from packs
- [x] Verify: share to Claude, Google, Gemini (optional), key right / fix / doubtful; Report button
- [x] Bookmarks, Notes, Doubtful list, Search
- [x] Backup download / restore, storage use, "protect my data" (persist)
- [x] Tools: PDF question cropper, photo cleaner, pack builder, content-repo check
- [x] Unit tests + browser tests at phone and iPad sizes; CI deploys only when all pass
- [x] Uttam's chapter list in the registry with his numbers 1–95
- [x] Mixed form only (text + LaTeX + diagram crops); photo-form questions are refused; tools extract diagrams separately
- [x] Review screen (accuracy layer 4): every new item waits for his tick; flagged/AI-solved first
- [x] "Download app" option: one-tap install on Android Chrome, Add to Home Screen steps on iPad (Home card + Settings)

## Done (3 Nov)

- [x] To Remember practice made adaptive: 4 levels (Warm-up → Tricky → JA mode → Boss); 2 right in a row → level up, 2 wrong → down; level saved per chapter
- [x] Look-alike wrong options (SO₄²⁻/SO₃²⁻, Z 26/27, stannous/stannic); questions that print their own answer (ion charge) are dropped
- [x] Multiple-correct from To Remember: "which of these have…", "which statements about X are correct", "correctly matched pairs", "which comparisons are correct"; also typed numbers, two-step recall, correct-order MCQ
- [x] After a wrong/skipped answer: correct answer in words + explanation from the source row/trend; the missed fact comes back 3–5 questions later in another form
- [x] Fixed a crash on newer Chrome: `window.scrollTo` now returns a Promise, which an effect must not return (App, Review, Settings)

## Done (18 Nov)

- [x] **Test from paper**: question paper + answer key PDFs → offline NTA-style CBT (details: `docs/PAPER_TEST.md`)
  - [x] Upload screen (paper + key zones, key-inside-paper suggestion), PDF reader downloaded once then offline
  - [x] Question finding ported from `pdf_questions.py`: 1/2 columns, questions running into the next column/page, headers/page numbers, cover instructions skipped
  - [x] Sections, types and marks from headings/instructions (Mains AITS and JA style), duration, title
  - [x] Answer-key parser for every listed format, grids, subject columns, Paper 1/Paper 2 keys; 120 unit tests in `src/paper/`
  - [x] Check & start: doubts only, one-tap start; crop editor (edges, draw, split, join), add missed question, key/type/marks/sections/title/time
  - [x] JA Paper 1 + Paper 2 in one PDF → two papers; key with both papers → right answers per paper
  - [x] My papers (re-attempt, size, delete images), chapter picking on the result sheet, Galti crops in backups
  - [x] Tried on his real AITS-04 Mains PDFs: 75/75 questions, 75/75 keys, nothing doubtful (files never committed)
  - [x] Photos work as a secondary path (OCR downloaded only when needed) — he said he won't use photos

## Done (24 Nov)

- [x] **Handwritten point cards** per chapter (Notes tab → "Write a point"): full-screen pad for his capacitive stylus or a finger — pens (6 colours, 3 widths), highlighter, stroke eraser, undo/redo, ruled/squares/plain paper, title, card grows downwards, two-finger scroll, one-finger "hand" scroll, palm guard on/off with adjustable height; cards numbered with Self-test cover; Notebooks → Notes lists them per chapter; in backups
- [x] **Device sync** through the `kagaku-sync` branch of the content repo: handwritten cards, typed notes, "Test from paper" papers with their pictures, packs added by paste/file; automatic + "Sync now"; edits never lost to deletes, cards changed on both devices kept twice

## Done (22 Dec)

- [x] **PYQ Bank**: JEE Advanced/IIT-JEE and JEE Main PYQs, chapter-wise or year-wise; groups (topic, year, paper/shift, chapter), filters (type, level, years, status, bookmarks, syllabus), own pick, jump grid, time per question, solution shown after right and wrong answers
- [x] Speed: every screen opens with its last known content at once and refreshes quietly (Home start 6 s → 0.4 s, going back 3 s → instant, in the slowed-down test with all 303 packs)
- [x] Wide maths and pictures in options no longer widen the page (practice and CBT too)

## Done (23 Dec)

- [x] **Ask Claude** under every answered question (PYQ, practice, test result) and for all wrong ones of a set or test; crisp solution with one or more methods comes back into the app (`docs/ASK_CLAUDE.md`)
- [x] First real question end to end (JM67-035): 21 s from question to solution. His task is "Kagaku solver" (Claude Code, GitHub event issue opened, follows `tools/ask/SOLVE.md` in the content repo)
- [x] Message box for Claude shown before the first ask too
- [x] Permanent tags for all 17,554 stored questions (JM35-042), shown on the question and searchable

## Dropped by Uttam (22 Dec)

- Writing solutions for all PYQs: cancelled, too much of his usage limit before JEE Main. Don't start it unless he asks.

## Waiting on Uttam


- [ ] Give the content-repo token **Contents: Read and write** (GitHub → Settings → Developer settings → Fine-grained tokens → the Kagaku token → Edit), then Settings → "Sync between devices" on the iPad and the phone

- [ ] Install the Claude GitHub App on both repos (push to `Kagaku` was refused on 21 Oct)
- [ ] Enable GitHub Pages: repo Settings → Pages → Source: **GitHub Actions**
- [ ] Create the private `kagaku-content` repo, then the read-only token (Claude will guide)
- [ ] Priority order for materials (suggested: To Remember/ratta → JA PYQs → AITS → handwritten)
- [ ] Confirm the 2 AM IST nightly bug-hunt time
- [ ] Number for "Dual nature of radiation and matter"
- [ ] Experiments (JA "General" physics): own chapter or inside Units and Measurement?

## Still to build

- [x] "RA sir ke sawaal" in To Remember, 23 Dec: every practice problem of his organic notes, plus mixed JEE-type ones made from the same facts. His rules: JEE Main form (four options or a number) with structures drawn as in the paper, and JEE Advanced kinds too (match, paragraph, true/false, statements, assertion–reason, several correct, ordering, how-many-correct); the app checks every answer (never "mark yourself"); reasons in full; easiest concept first. Packs `drill-<chapter>` (tag `drill`, order `n:0001`), made in the content repo (`tools/drill`); code `src/engine/drill.ts`, `src/pages/Drills.tsx`
- [x] Cards from each solved question (To Remember), 23 Dec. His rules: they live in To Remember, never inside the solution; every PYQ gets its own "children" even if a similar card exists; problems of different kinds and levels like JEE Advanced; practice gives harder ones as he keeps getting them right; then the parent, then a real JA PYQ on the same idea
- [x] 24 Dec, his order: no cards to read any more. The solver asks the concept itself (is the statement, the explanation, the limit right; find the mistake; ...), each concept from 4 to 7 angles, then the problems as before. They have their own place, "Chachu ki Bhatthi" (instead of "Questions only"), where he chooses the toughness; "From To Remember" holds only what comes from the notes
- [x] 25 Dec, his order: Chachu can be asked under the questions of his notes too, with photos of his page; his own solution stays there as "Uttam bachwa ka solution" with Chachu's remark
- [x] 25 Dec, discussed point by point, then "shuru kijiye": Chachu stays awake 25 minutes and takes 25 questions per chat; a message gets a detailed answer, no message the short one; asked again he sees his earlier answer; "Chachu ki thaali" (several questions, one message, one lesson); the Bhatthi only on request, as a shunyakaran of those PYQs with Bachao; his shelf per chapter also knows the questions of the notes, his own ways and the lessons
- [x] 26 Dec, his idea: **Proof Ghar**, a part of its own for written questions, olympiads and proofs of every formula (many proofs in one place, his own with photos, Chachu's, answers "Nil" until filled)
- [ ] Proof Ghar: the rest of the written IIT-JEE questions (Mathematics from chapter 4 of his Arihant book, all of Physics and Chemistry), as soon as he attaches the books
- [x] 25 Dec: Notes count chapters, not pages (Chemistry 13, not 43)
- [ ] After JEE Advanced: a compact archive of old solutions, so that a new device needn't read every comment; olympiad PYQs with proofs checked from photos

- [ ] Try "Test from paper" on a real JA-style (Paper 1 / Paper 2) AITS PDF and its key when he sends one
- [ ] Old JA matrix-match (several answers per row) keys can't be read yet — they show as doubts

- [ ] MathLive keyboard for editing formulas/answers in the app (no LaTeX typing)
- [ ] Stylus drawing pad on iPad → AI converts to LaTeX
- [ ] In-app diagram cropping for his own photos (manual box) if needed
- [ ] Automated rule checks: dimensions, periodic data (NCERT), oxidation-state sum, trend order
- [ ] Parametric questions with changing numbers; reverse-format switching for stored questions
- [ ] Mistake patterns by topic (e.g. "sign convention") once topics are tagged
- [ ] Per-chapter download/remove of content from the repo; storage per subject
- [ ] Nightly bug hunt (scheduled task) once v1 is live
- [ ] Hindi user guide, Claude Project master prompt on his free plan, final ARCHITECTURE pass
- [ ] Sync progress too (attempts, Galti, tests, bookmarks, days, his photo questions) — needs per-record merge rules (attempts append-only, Galti streaks, day counters)
- [ ] Packs he added by paste/file **before 24 Nov** have no stored source: re-add once to sync them
- [ ] Optional/undecided: Anki export
