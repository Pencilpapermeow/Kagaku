# Ask Claude

He answers a question, taps **Ask Claude**, and a Claude chat solves it. The solution
appears under the question, on every device with his token.

```
Kagaku ──(issue + comments)──▶ kagaku-content ──(issue opened)──▶ scheduled task "Kagaku solver"
   ▲                                                                   │ tools/ask/kagaku.py get / put
   └──────────────(new comments, read every 6 s while waiting)◀────────┘
```

Why this way: a web page may not call Claude's task address itself (no CORS on the `/fire` endpoint, checked
23 Dec 2026), an API key costs money on top of Pro, and GitHub issues can start a scheduled task. It uses his
normal Pro limit.

- **Queue** = one issue (`<!-- kagaku-queue {…} -->`). Opening it starts one chat. Further questions go to the same
  issue as comments while that chat is awake (`AWAKE`), so 100 questions don't start 100 chats. The script stays
  awake 4 minutes for new questions and hands over to a fresh chat after 15.
- **Question** = pictures (`kagaku-pic <id> <name> <ext>` + base64, at most 45 KB each), then the text with a
  `kagaku-ask` marker. Always the stored question with its own option ids (`[[A]]`), because practice shuffles; the
  screen turns `[[A]]` into the letter he sees. The key travels encoded and the script compares it after solving.
- **Solution** = `kagaku-solution` + JSON (`src/ask/types.ts`). `agrees: false` shows a warning.
- `src/ask/engine.ts`: outbox (`asks` table, survives no internet), ringing again (once by itself after 8 minutes,
  then his button), reading new comments with a cursor (`kv: ask-cursor`). `src/ask/build.ts`: question → text.
  `src/ask/AskCard.tsx`: button, waiting state, solution, "Ask Claude for the N wrong".
- **Tags** (`src/ask/tags.ts`): `JM35-042` = JEE Main, chapter 35, question 42; JA = JEE Advanced/IIT-JEE, KG = drills;
  chapters without a number in his list are 96 and up. The list is `tags.json` in the content repo, append-only:
  after adding packs run `python3 tools/ask/make_tags.py` there. Search opens a question by its tag.
- **Cards** (`src/ask/family.ts`, `Family.tsx`): after the solution the same chat writes a "family" for the question
  (`kagaku-cards` + JSON): questions on 1 to 4 concepts (the concept is their `topic`; until 24 Dec 2026 these were cards to read, in `db.families`) and 5 or 6 problems (`db.questions`, pack `family`, ids
  `c:<ask id>:<n>`, tag `lv:1` to `lv:4`). One family per parent; the problems of a family never get their own.
  They live in **Chachu ki Bhatthi** (`src/pages/Bhatthi.tsx`, `/bhatthi/<chapter>`, opened from the Practice tab), not in
  To Remember, which is for the notes. There he chooses the toughness (levels, several at once, or automatic:
  `takeProblem` in `engine/adaptive.ts`) and concepts or problems; `bhatthiSlots` in `engine/session.ts` gives new and
  missed ones first. There can be thousands: they are counted from `families.brief` (`familyDigest`), never by reading them,
  and in mixed practice they take at most a third. When all are right the parent comes back, then the
  JEE Advanced PYQ on the same idea (`nextRivals`). The solver's script checks shape, LaTeX and every number.
- **His message** always gets a short personal reply (`NOTE`; the script refuses a solution without it), shown first, above
  the methods. If he asks there for more questions, the solution carries `more: true` and a second family follows; asked
  on a Bhatthi question, it joins the family of the PYQ behind it (`saveFamily`).
- **Questions of his notes** (To Remember, ids `d:...`) have the button too (his wish, 25 Dec 2026). The script takes their
  drawing and Why from the pack, Chachu does what the message asks (a doubt gets a reply, no full solution needed), and
  new questions are forged only when he asks for them (`wantsCards`, `MORE: yes`).
- **His own solution**: he adds photos of his page (at most `MAX_PHOTOS`; a big one travels in parts, `kagaku-pic <id> his1 jpg 2/3`)
  or types it. The solver writes it up as `MINE` (`his` in the JSON: name, steps, drawing, remark), and it stays under the
  question for good as "Uttam bachwa ka solution", above Claude's own (`HisWay`). Sent again under the same name it is replaced.
- The token needs **Issues: Read and write** for `kagaku-content` (Contents: Read stays for the packs).
- Tests: `src/ask/ask.test.ts`, `tests/e2e/ask.spec.ts` (GitHub stand-in: `src/test/fakeIssues.ts`).
