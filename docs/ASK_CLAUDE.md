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
  issue as comments while that chat is awake: **25 minutes after its last answer, 25 questions per chat** (his rule,
  25 Dec 2026: he solves one, understands it, then the next; ten breaks a day). `awake` in `engine.ts` knows it from the
  comments, also after the app was closed; the script (`WAIT`, `PER_CHAT`) closes the queue when it goes to sleep. After 25
  questions the app opens the next queue: an issue opened by a Claude chat starts no other chat (seen on 25 Dec 2026). The number
  of automatic chats per day is limited by his plan: when none comes, the card says so and how to wake Chachu by hand (project doc
  `claude/chachu-jaagiye.md`).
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
- **Chachu ki thaali** (`src/ask/thaali.ts`, `Thaali.tsx`): up to 10 questions, one message (his idea, 25 Dec 2026). He puts them in with
  "+ Thaali mein" under a tried question or by ticking them in the PYQ list; the plates stand on the footer (`ThaaliBar`, kv `thaali`,
  this device only). Sent, each question is an ordinary ask with the same `g` (and `gn`, `go`) in its marker, the message and
  photos with the first. The script serves them together, wants one `LESSON` for all and copies it into every solution
  (`lesson`, `thaali`, `place`), so it is there under each question and on `/thaali/<id>`, on every device.
- **Lesson** (`lesson` in a solution): what he asked to be taught, from zero. Without a message the solution stays short.
- **Asked again**: the text carries what Chachu said before (`lastAnswer` in `build.ts`), so he starts from another side.
- **Cards** (`src/ask/family.ts`, `Family.tsx`): only when he asks for the Bhatthi in his message (`more: true` in the solution; the marker
  always says `cards: false`). The Bhatthi is a shunyakaran of the PYQs he names. The same chat then writes a "family" for the question
  (`kagaku-cards` + JSON): questions on 1 to 4 concepts (the concept is their `topic`) and 5 or 6 problems (`db.questions`, pack `family`, ids
  `c:<ask id>:<n>`, tag `lv:1` to `lv:4`). `books` holds the open book of each concept, once; `saveFamily` puts it, with the question's own
  `think`, into `help`, so "Bachao bachao!" stands on every one of them. One family per parent.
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
  drawing and Why from the pack, and Chachu does what the message asks (a doubt gets a reply, no full solution needed).
- **His own solution**: he adds photos of his page (at most `MAX_PHOTOS`; a big one travels in parts, `kagaku-pic <id> his1 jpg 2/3`)
  or types it. The solver writes it up as `MINE` (`his` in the JSON: name, steps, drawing, remark), and it stays under the
  question for good as "Uttam bachwa ka solution", above Claude's own (`HisWay`). Sent again under the same name it is replaced.
- The token needs **Issues: Read and write** for `kagaku-content` (Contents: Read stays for the packs).
- Tests: `src/ask/ask.test.ts`, `tests/e2e/ask.spec.ts` (GitHub stand-in: `src/test/fakeIssues.ts`).
