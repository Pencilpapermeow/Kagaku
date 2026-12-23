# Ask Claude

He answers a question, taps **Ask Claude**, and a Claude chat in his "Kagaku" project solves it. The solution
appears under the question, on every device with his token.

```
Kagaku ──(issue + comments)──▶ kagaku-content ──(issue opened)──▶ scheduled task "Kagaku: solve"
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
- The token needs **Issues: Read and write** for `kagaku-content` (Contents: Read stays for the packs).
- Tests: `src/ask/ask.test.ts`, `tests/e2e/ask.spec.ts` (GitHub stand-in: `src/test/fakeIssues.ts`).
