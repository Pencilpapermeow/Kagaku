// Practice: the cute, light mood. Big option cards, small animations, a combo streak.

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from '../db/live'
import { Bookmark, BookmarkCheck, Flag, Flame, PartyPopper, RotateCcw, ShieldCheck, Swords, X } from 'lucide-react'
import { noteTrouble, withStorage } from '../db/health'
import { db, GALTI_REASONS, GALTI_REASON_LABEL, type GaltiReason } from '../db/db'
import { getSetting, setSetting, useSettings } from '../db/settings'
import { useChapters } from '../db/queries'
import { FORMAT_LABEL, type Question, type QuestionFormat } from '../content/schema'
import { answerInWords, check, isEmpty, type Response, type Verdict } from '../engine/marking'
import { buildSlots, type BhatthiKind, type PracticeMode } from '../engine/session'
import { LEVEL_UP_AFTER, levelKey, materialize, repeatOf, repeatPosition, startLevel, stepLevel, type LevelState, type Slot } from '../engine/adaptive'
import { clampLevel, LEVEL_NAME, levelOf, MAX_LEVEL, type Level } from '../engine/generate'
import { presentQuestion } from '../engine/variants'
import { makeRng, randomSeed } from '../engine/rng'
import { recordAttempt, setGaltiReason } from '../engine/progress'
import { reportQuestion } from '../engine/verify'
import { isTrusted } from '../engine/review'
import { AnswerInput } from '../ui/answer'
import { hasSolution, QuestionStem, Rich, SolutionBody } from '../ui/content'
import { Bar, Button, Chip, Empty, Stat, Waiting, cx, formatDuration, goBack, toast } from '../ui/kit'
import { VerifySheet } from '../ui/VerifySheet'
import { BachaoButton, BachaoSheet, hasHelp } from '../ui/Bachao'
import { ClockPill, targetMs, useStopwatch } from '../ui/Stopwatch'
import { AskCard, TagPill } from '../ask/AskCard'
import { ThaaliBar } from '../ask/Thaali'
import { openRivals } from '../ask/Family'
import { familyOf, isFamilyId, nextRivals } from '../ask/family'
import { isDrill } from '../engine/drill'
import { useTag } from '../ask/tags'

interface Done {
  q: Question
  verdict: Verdict
  timeMs: number
}

const CHEERS = ['Nice!', 'Sahi jawab!', 'Brilliant!', 'Exactly!', 'Senku would approve.', 'Ten billion percent!']

export function PracticePage() {
  const [params] = useSearchParams()
  const nav = useNavigate()
  const settings = useSettings()
  const chapters = useChapters()
  const chapterIds = params.get('c')?.split(',').filter(Boolean)
  const mode = (params.get('m') as PracticeMode) || 'mixed'
  const parent = params.get('q') ?? undefined
  const topic = params.get('t') ?? undefined
  const format = (params.get('f') as QuestionFormat) || undefined
  // The toughness he chose in the Bhatthi stays; without a choice it climbs with him.
  const levels = params.get('lv') ?? ''
  const kind = (params.get('k') as BhatthiKind) || undefined
  const fixed = (mode === 'bhatthi' || mode === 'remember') && !!levels
  const lvKey = (mode === 'bhatthi' ? 'b:' : mode === 'remember' ? 'r:' : '') + levelKey(chapterIds)
  const [seed, setSeed] = useState(randomSeed)
  const [slots, setSlots] = useState<Slot[]>()
  const [failed, setFailed] = useState(false)
  const [i, setI] = useState(0)
  const [q, setQ] = useState<Question>()
  const [response, setResponse] = useState<Response>()
  const [verdict, setVerdict] = useState<Verdict>()
  const [done, setDone] = useState<Done[]>([])
  const [combo, setCombo] = useState(0)
  const [lv, setLv] = useState<LevelState>(startLevel(1))
  const [peak, setPeak] = useState<Level>(1)
  const [verifyOpen, setVerifyOpen] = useState(false)
  const [cheer, setCheer] = useState('')
  const [help, setHelp] = useState(false)
  const watch = useStopwatch(!!q && !verdict && !help)
  const rng = useRef(makeRng(seed ^ 0x9e3779b9))
  const shownSlot = useRef<Slot>(undefined)

  useEffect(() => {
    let alive = true
    withStorage(() => Promise.all([buildSlots({ chapters: chapterIds, mode, parent, topic, format, kind, levels: levels ? levels.split(',').map((x) => clampLevel(Number(x))) : undefined, size: settings.practiceSize, seed }), getSetting('practiceLevels')])).then(([list, reached]) => {
      if (!alive) return
      const level = clampLevel(reached?.[lvKey] ?? 1)
      rng.current = makeRng(seed ^ 0x9e3779b9)
      shownSlot.current = undefined
      setLv(startLevel(level))
      setPeak(level)
      setSlots(list)
      setI(0)
      setQ(undefined)
      setDone([])
      setCombo(0)
      setFailed(false)
    }, (e: unknown) => {
      noteTrouble('practice', e)
      if (alive) setFailed(true)
    })
    return () => {
      alive = false
    }
  }, [seed, mode, parent, topic, format, levels, kind, params.get('c'), settings.practiceSize])

  // Make the question for the current place when it is reached, at the level reached by then
  // (before paint, so moving on never flashes an empty screen).
  useLayoutEffect(() => {
    if (!slots || i >= slots.length) return
    const slot = slots[i]
    if (shownSlot.current === slot) return
    const made = materialize(slot, lv.level, rng.current, format)
    if (!made) {
      setSlots((list) => list?.filter((x) => x !== slot))
      return
    }
    shownSlot.current = slot
    setQ(presentQuestion(made, rng.current, { noneOfTheseRate: settings.noneOfTheseRate }))
    setResponse(undefined)
    setVerdict(undefined)
    setHelp(false)
    watch.reset()
  }, [slots, i])

  const bookmarked = useLiveQuery(async () => (q ? !!(await db.bookmarks.get(q.id)) : false), [q?.id], false)
  const galtiRow = useLiveQuery(async () => (q ? db.galti.get(q.id) : undefined), [q?.id])
  const meta = useLiveQuery(async () => (q ? db.qmeta.get(q.id) : undefined), [q?.id])
  const hasFacts = useMemo(() => !fixed && !!slots?.some((x) => x.type !== 'question'), [slots, fixed])

  const submit = useCallback(async () => {
    if (!q || verdict || !slots) return
    const v = check(q, response)
    const timeMs = watch.ms
    setVerdict(v)
    setDone((d) => [...d, { q, verdict: v, timeMs }])
    setCombo((c) => (v.correct ? c + 1 : 0))
    setCheer(v.correct ? CHEERS[Math.floor(Math.random() * CHEERS.length)] : '')
    const slot = slots[i]
    if (slot && slot.type !== 'question') {
      const { next, change } = fixed ? { next: lv, change: undefined } : stepLevel(lv, v)
      setLv(next)
      if (change) {
        setPeak((p) => (next.level > p ? next.level : p))
        toast(change === 'up' ? `⬆ Level ${next.level} · ${LEVEL_NAME[next.level]}` : `Level ${next.level} · ${LEVEL_NAME[next.level]} — steady now`)
        getSetting('practiceLevels').then((all) => setSetting('practiceLevels', { ...all, [lvKey]: next.level }))
      }
      if (!v.correct) {
        const again = repeatOf(slot, q, response)
        if (again)
          setSlots((list) => {
            if (!list) return list
            const at = repeatPosition(i, list.length, rng.current)
            return [...list.slice(0, at), again, ...list.slice(at)]
          })
      }
    } else if (mode === 'drill' && slot && !v.correct && v.attempted && !q.tags.includes('repeat')) {
      // A problem he missed comes back once, a few places later.
      setSlots((list) => {
        if (!list) return list
        const at = repeatPosition(i, list.length, rng.current)
        return [...list.slice(0, at), { type: 'question', q: { ...q, tags: [...q.tags, 'repeat'] } }, ...list.slice(at)]
      })
    }
    const { graduated } = await withStorage(() => recordAttempt({ q, qid: q.id, verdict: v, response, mode: mode === 'mistakes' ? 'galti' : 'practice', timeMs }))
    if (graduated) toast('🎓 Graduated from the Galti Notebook!')
  }, [q, response, verdict, mode, slots, i, lv, lvKey, fixed])

  const next = () => setI((x) => x + 1)
  const closeHelp = useCallback(() => setHelp(false), [])
  const chapterName = useMemo(() => new Map(chapters.map((c) => [c.id, c.name])), [chapters])

  if (!slots)
    return (
      <div className="practice loading">
        <PracticeHeader onClose={() => goBack(nav)} progress={0} total={0} combo={0} />
        {failed ? (
          <Empty title="Couldn't read the questions">
            <Button variant="primary" onClick={() => setSeed(randomSeed())}>
              Try again
            </Button>
          </Empty>
        ) : (
          <Waiting />
        )}
      </div>
    )
  if (!slots.length)
    return (
      <div className="practice">
        <PracticeHeader onClose={() => goBack(nav)} progress={0} total={0} combo={0} />
        <Empty title="Nothing to practise here">{mode === 'mistakes' ? 'No active mistakes — wonderful.' : mode === 'bhatthi' ? 'No question of this toughness here yet. Choose another one.' : 'Add content packs from the Update Center first.'}</Empty>
      </div>
    )

  if (i >= slots.length)
    return (
      <Summary
        done={done}
        peak={hasFacts ? peak : undefined}
        onAgain={() => setSeed(randomSeed())}
        onMistakes={() => nav('/practice?m=mistakes' + (chapterIds ? `&c=${chapterIds.join(',')}` : ''))}
        onExit={() => goBack(nav)}
        parent={mode === 'family' ? parent : undefined}
      />
    )
  if (!q || shownSlot.current !== slots[i])
    return (
      <div className="practice loading">
        <Waiting />
      </div>
    )

  const empty = isEmpty(response)
  const generated = q.tags.includes('generated')
  const wrongish = !!verdict && !verdict.correct
  return (
    <div className="practice">
      <PracticeHeader
        onClose={() => (done.length && !window.confirm('Leave this practice session?') ? null : goBack(nav))}
        progress={i + (verdict ? 1 : 0)}
        total={slots.length}
        combo={combo}
        level={hasFacts ? lv : undefined}
        clock={<ClockPill watch={watch} target={targetMs(q)} />}
      />
      <div className={cx('pcard', verdict && (verdict.correct ? 'is-right' : 'is-wrong'))} key={q.id + i}>
        {hasHelp(q) && <BachaoButton onClick={() => setHelp(true)} />}
        <div className="pcard-meta">
          <span className="pill">{FORMAT_LABEL[q.format]}</span>
          <TagPill qid={q.id} />
          {isDrill(q) && q.topic && <span className="pill pill-accent">{q.topic}</span>}
          {isFamilyId(q.id) && <ParentPill qid={q.id} level={levelOf(q)} />}
          <span className="muted small">{chapterName.get(q.chapter)}</span>
          {q.source?.label && <span className="muted small">· {q.source.label}</span>}
          {generated && <span className="pill pill-accent">To Remember{levelOf(q) ? ` · Lv ${levelOf(q)}` : ''}</span>}
          {q.tags.includes('repeat') && <span className="pill pill-warn">Again — you missed this</span>}
          {!isTrusted(q.verified, meta) && <span className="pill pill-warn">key unverified</span>}
          {galtiRow?.status === 'active' && <span className="pill pill-bad">Galti · {galtiRow.streak}/{settings.graduateAfter}</span>}
        </div>
        <QuestionStem q={q} />
        <AnswerInput q={q} value={response} onChange={setResponse} reveal={!!verdict} />
      </div>

      {verdict && (
        <div className={cx('feedback', verdict.correct ? 'good' : verdict.partial ? 'partial' : 'bad')} role="status">
          <div className="feedback-title">
            {verdict.correct ? (
              <>
                <PartyPopper size={22} /> {cheer}
              </>
            ) : !verdict.attempted ? (
              'Skipped — here is the answer.'
            ) : verdict.partial ? (
              'Partly right — one or more correct options missing.'
            ) : (
              'Not quite.'
            )}
          </div>
          {wrongish && (
            <div className="right-answer">
              <span className="muted small">Correct answer</span>
              <Rich text={answerInWords(q)} />
            </div>
          )}
          {hasSolution(q) &&
            (wrongish ? (
              <div className="solution">
                <span className="muted small">Why</span>
                <SolutionBody q={q} />
              </div>
            ) : (
              // A question on a concept teaches in its Why, also when the answer was right.
              <details className="solution" open={isFamilyId(q.id) && !!q.topic}>
                <summary className="muted small">Why? (tap)</summary>
                <SolutionBody q={q} />
              </details>
            ))}
          {generated && wrongish && <p className="muted small again-note">This will come back in a few questions, asked another way.</p>}
          <AskCard key={q.id + i} q={q} response={verdict.attempted ? response : undefined} timeMs={done.at(-1)?.timeMs} />
          {!verdict.correct && verdict.attempted && <ReasonChips qid={q.id} />}
        </div>
      )}

      <footer className="pfoot">
        <ThaaliBar />
        <div className="pfoot-tools">
          <button type="button" className="icon-btn" aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark'} onClick={() => toggleBookmark(q, bookmarked)}>
            {bookmarked ? <BookmarkCheck size={20} /> : <Bookmark size={20} />}
          </button>
          <button type="button" className="icon-btn" aria-label="Verify answer key" onClick={() => setVerifyOpen(true)}>
            <ShieldCheck size={20} />
          </button>
          <button type="button" className="icon-btn" aria-label="Report a problem" onClick={() => report(q.id)}>
            <Flag size={20} />
          </button>
        </div>
        {!verdict ? (
          <div className="pfoot-main">
            <Button variant="ghost" onClick={submit}>
              Skip
            </Button>
            <Button variant="primary" size="lg" onClick={submit} disabled={empty}>
              Check
            </Button>
          </div>
        ) : (
          <div className="pfoot-main">
            <Button variant="primary" size="lg" onClick={next} autoFocus>
              {i + 1 < slots.length ? 'Next' : 'Finish'}
            </Button>
          </div>
        )}
      </footer>
      {hasHelp(q) && <BachaoSheet q={q} open={help} onClose={closeHelp} />}
      <VerifySheet
        open={verifyOpen}
        onClose={() => setVerifyOpen(false)}
        shown={q}
        response={response}
        onFixed={(nowCorrect) => nowCorrect && setVerdict((v) => (v ? { ...v, correct: true, partial: false } : v))}
      />
    </div>
  )
}

function PracticeHeader({ onClose, progress, total, combo, level, clock }: { onClose: () => void; progress: number; total: number; combo: number; level?: LevelState; clock?: ReactNode }) {
  return (
    <header className="phead">
      <button type="button" className="icon-btn" aria-label="Close practice" onClick={onClose}>
        <X size={22} />
      </button>
      <Bar value={progress} max={total} color="linear-gradient(90deg, var(--accent), var(--cyan))" />
      {level && (
        <div className={cx('lv', `lv-${level.level}`)} aria-label={`Level ${level.level}, ${LEVEL_NAME[level.level]}. ${level.rightRun} of ${LEVEL_UP_AFTER} right in a row towards the next level.`} title={LEVEL_NAME[level.level]}>
          <b>Lv {level.level}</b>
          {level.level < MAX_LEVEL &&
            Array.from({ length: LEVEL_UP_AFTER }, (_, k) => <i key={k} className={k < level.rightRun ? 'on' : undefined} />)}
        </div>
      )}
      {clock}
      <div className={cx('combo', combo >= 3 && 'hot')} aria-label={`${combo} in a row`}>
        <Flame size={18} />
        <b>{combo}</b>
      </div>
    </header>
  )
}

export function ReasonChips({ qid }: { qid: string }) {
  const row = useLiveQuery(() => db.galti.get(qid), [qid])
  return (
    <div className="reason">
      <span className="muted small">Why did it go wrong? (helps spot patterns)</span>
      <div className="chip-row wrap">
        {GALTI_REASONS.map((r: GaltiReason) => (
          <Chip key={r} active={row?.reason === r} onClick={() => setGaltiReason(qid, row?.reason === r ? undefined : r)}>
            {GALTI_REASON_LABEL[r]}
          </Chip>
        ))}
      </div>
    </div>
  )
}

export async function toggleBookmark(q: Question, on: boolean) {
  if (on) await db.bookmarks.delete(q.id)
  else await db.bookmarks.put({ qid: q.id, chapter: q.chapter, at: Date.now() })
  toast(on ? 'Bookmark removed' : 'Bookmarked')
}

export async function report(qid: string) {
  const text = window.prompt('What is wrong with this question? (typo, missing figure, wrong chapter…)')
  if (text?.trim()) {
    await reportQuestion(qid, text.trim())
    toast('Reported — Claude will see it during the content check')
  }
}

/** "from JM67-035" on a problem that was made from that question. */
function ParentPill({ qid, level }: { qid: string; level?: Level }) {
  const family = useLiveQuery(() => familyOf(qid), [qid])
  const tag = useTag(family?.qid) ?? family?.tag
  return (
    <span className="pill pill-accent">
      {[tag && `from ${tag}`, level && `Lv ${level} · ${LEVEL_NAME[level]}`].filter(Boolean).join(' · ')}
    </span>
  )
}

function Summary({ done, peak, onAgain, onMistakes, onExit, parent }: { done: Done[]; peak?: Level; onAgain: () => void; onMistakes: () => void; onExit: () => void; parent?: string }) {
  const nav = useNavigate()
  const rivals = useLiveQuery(async () => (parent ? nextRivals(parent) : []), [parent], [])

  const late = done.filter((d) => d.timeMs > targetMs(d.q)).length
  const right = done.filter((d) => d.verdict.correct).length
  const attempted = done.filter((d) => d.verdict.attempted).length
  const fight = right === done.length && rivals.length > 0
  const time = done.reduce((a, d) => a + d.timeMs, 0)
  const pct = attempted ? Math.round((right / attempted) * 100) : 0
  return (
    <div className="practice summary">
      <div className="summary-hero">
        <PartyPopper size={44} />
        <h1>Session complete</h1>
        <p className="muted">{pct >= 80 ? 'Excellent recall. The neurons are wired!' : pct >= 50 ? 'Good work — the mistakes are now in your Galti Notebook.' : 'Tough round. Every mistake caught here is one less in JA.'}</p>
      </div>
      <div className="stats-row">
        <Stat label="Correct" value={`${right}/${done.length}`} tone="good" />
        <Stat label="Accuracy" value={`${pct}%`} tone="accent" />
        <Stat label="Time" value={formatDuration(time)} />
        {done.length > 0 && <Stat label="Per question" value={formatDuration(time / done.length)} />}
        {peak && <Stat label="Top level" value={`${peak} · ${LEVEL_NAME[peak]}`} tone="accent" />}
      </div>
      {done.length > 0 && <p className="muted small summary-time">{late ? `${late} of ${done.length} took longer than the aim.` : 'Every question within the aim.'}</p>}
      <div className="summary-actions">
        {fight && (
          <Button variant="primary" size="lg" icon={<Swords size={18} />} onClick={() => openRivals(nav, rivals)}>
            Now beat {rivals[0].tag ?? 'the parent question'}
          </Button>
        )}
        <Button variant={fight ? 'soft' : 'primary'} size="lg" icon={<RotateCcw size={18} />} onClick={onAgain}>
          Practise again
        </Button>
        {done.some((d) => !d.verdict.correct) && <Button onClick={onMistakes}>Only my mistakes</Button>}
        <Button variant="ghost" onClick={onExit}>
          Done
        </Button>
      </div>
    </div>
  )
}
