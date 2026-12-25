// PYQ Bank, solving: the chosen questions in order, exactly as in the paper (options keep
// their printed order, no "None of these"). Moving on without answering leaves a question
// unattempted; the answer and solution show only after Check or "Show answer".

import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { useLiveQuery } from '../../db/live'
import { Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, Eye, Flag, LayoutGrid, RotateCcw, ShieldCheck, Timer, X } from 'lucide-react'
import { db } from '../../db/db'
import { withStorage } from '../../db/health'
import { useSettings } from '../../db/settings'
import { useChapter } from '../../db/queries'
import { FORMAT_LABEL, type Question } from '../../content/schema'
import { answerInWords, check, isEmpty, type Response, type Verdict } from '../../engine/marking'
import { loadPyqSet, questionAtHand, savePyqSet, type PyqSet } from '../../engine/pyq'
import { recordAttempt } from '../../engine/progress'
import { withFix } from '../../engine/session'
import { isTrusted } from '../../engine/review'
import { AnswerInput } from '../../ui/answer'
import { hasSolution, QuestionStem, Rich, SolutionBody } from '../../ui/content'
import { Bar, Button, Empty, Sheet, Stat, Waiting, cx, formatDuration, goBack, toast } from '../../ui/kit'
import { VerifySheet } from '../../ui/VerifySheet'
import { clock, targetMs } from '../../ui/Stopwatch'
import { AskAll, AskCard, TagPill } from '../../ask/AskCard'
import { ThaaliBar } from '../../ask/Thaali'
import { usePyqStatus } from './data'
import { ReasonChips, report, toggleBookmark } from '../Practice'

interface Work {
  response?: Response
  verdict?: Verdict
  /** Answer opened without trying: not logged as an attempt. */
  peeked?: boolean
  timeMs: number
}

export function PyqSolvePage() {
  const [set] = useState(loadPyqSet)
  if (!set?.ids.length) return <Navigate to="/pyq/ja" replace />
  return <Solve initial={set} />
}

function Solve({ initial }: { initial: PyqSet }) {
  const nav = useNavigate()
  const settings = useSettings()
  const [set, setSet] = useState(initial)
  const [i, setI] = useState(Math.min(initial.at, initial.ids.length))
  const [work, setWork] = useState<Record<string, Work>>({})
  const [grid, setGrid] = useState(false)
  const [verifyOpen, setVerifyOpen] = useState(false)
  const id = set.ids[i] as string | undefined
  const { ids } = set

  const loaded = useLiveQuery(async () => {
    if (!id) return null
    const [q, meta] = await Promise.all([db.questions.get(id), db.qmeta.get(id)])
    return { id, meta, q: q ? (withFix(q, meta) as Question) : undefined }
  }, [id])
  const here = loaded && loaded.id === id ? loaded : undefined
  const q = here ? here.q : questionAtHand(id)
  const chapter = useChapter(q?.chapter)
  const bookmarked = useLiveQuery(async () => (id ? !!(await db.bookmarks.get(id)) : false), [id], false)
  const galti = useLiveQuery(async () => (id ? db.galti.get(id) : undefined), [id])
  const before = usePyqStatus()

  const w: Work = (id && work[id]) || { timeMs: 0 }
  const open = !!w.verdict || !!w.peeked

  // Time per question: runs while the question is on screen, unanswered, and the app is visible.
  const [, tick] = useState(0)
  const since = useRef(Date.now())
  const spent = useRef<Record<string, number>>({})
  const bank = useCallback((qid: string | undefined) => {
    if (qid) spent.current[qid] = (spent.current[qid] ?? 0) + (Date.now() - since.current)
    since.current = Date.now()
  }, [])
  useEffect(() => {
    since.current = Date.now()
    if (!id || open) return
    const t = setInterval(() => tick((n) => n + 1), 1000)
    const vis = () => (document.hidden ? bank(id) : (since.current = Date.now()))
    document.addEventListener('visibilitychange', vis)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', vis)
      if (!document.hidden) bank(id)
    }
  }, [id, open, bank])
  const time = id ? (open ? w.timeMs : (spent.current[id] ?? 0) + (Date.now() - since.current)) : 0

  const go = (n: number) => {
    setGrid(false)
    setI(n)
    window.scrollTo(0, 0)
    const next = { ...set, at: Math.min(n, ids.length - 1) }
    setSet(next)
    savePyqSet(next)
  }
  const patch = (p: Partial<Work>) => id && setWork((all) => ({ ...all, [id]: { ...(all[id] ?? { timeMs: 0 }), ...p } }))

  const submit = async () => {
    if (!q || !id || open || isEmpty(w.response)) return
    const verdict = check(q, w.response)
    patch({ verdict, timeMs: time })
    const { graduated } = await withStorage(() => recordAttempt({ q, qid: id, verdict, response: w.response, mode: 'practice', timeMs: time }))
    if (graduated) toast('🎓 Graduated from the Galti Notebook!')
  }
  const again = () => {
    if (!id) return
    spent.current[id] = 0
    setWork((all) => ({ ...all, [id]: { timeMs: 0 } }))
  }

  if (i >= ids.length)
    return (
      <Finished
        set={set}
        work={work}
        onBack={() => goBack(nav)}
        onReview={() => go(ids.length - 1)}
        onWrong={(wrong) => {
          const next = { title: `${set.title} · wrong ones`, ids: wrong, at: 0 }
          spent.current = {}
          savePyqSet(next)
          setWork({})
          setSet(next)
          setI(0)
        }}
      />
    )
  if (!q && !here)
    return (
      <div className="practice loading">
        <header className="phead">
          <button type="button" className="icon-btn" aria-label="Close PYQ practice" onClick={() => goBack(nav)}>
            <X size={22} />
          </button>
        </header>
        <Waiting />
      </div>
    )

  const last = i + 1 >= ids.length
  return (
    <div className="practice pyq-solve">
      <header className="phead">
        <button type="button" className="icon-btn" aria-label="Close PYQ practice" onClick={() => goBack(nav)}>
          <X size={22} />
        </button>
        <div className="pyq-head-mid">
          <span className="pyq-head-title">{set.title}</span>
          <Bar value={i + 1} max={ids.length} />
        </div>
        <button type="button" className="btn btn-soft btn-sm" aria-label="All questions of this set" onClick={() => setGrid(true)}>
          <LayoutGrid size={16} />
          <span>
            {i + 1}/{ids.length}
          </span>
        </button>
      </header>

      {!q ? (
        <Empty title="This question is not on this device any more">Install its pack again from the Update Center, or go to the next one.</Empty>
      ) : (
        <>
          <div className={cx('pcard', w.verdict && (w.verdict.correct ? 'is-right' : 'is-wrong'))} key={id}>
            <div className="pcard-meta">
              <span className="pill">{FORMAT_LABEL[q.format]}</span>
              <TagPill qid={id!} />
              {q.source?.label && <span className="pill pill-accent">{q.source.label}</span>}
              <span className={cx('pill pyq-clock', !open && time > targetMs(q) && 'pill-warn')} title="Time on this question">
                <Timer size={13} /> {clock(time)} / {clock(targetMs(q))}
              </span>
              <span className="muted small">
                {chapter?.name}
                {q.topic && ` · ${q.topic}`}
              </span>
              {!isTrusted(q.verified, here?.meta) && <span className="pill pill-warn">key unverified</span>}
              {!open && before?.has(id!) && <span className={cx('pill', before.get(id!) === 'wrong' && 'pill-bad')}>{before.get(id!) === 'wrong' ? 'Got wrong last time' : 'Got right last time'}</span>}
              {galti?.status === 'active' && (
                <span className="pill pill-bad">
                  Galti · {galti.streak}/{settings.graduateAfter}
                </span>
              )}
            </div>
            <QuestionStem q={q} />
            <AnswerInput q={q} value={w.response} onChange={(r) => !open && patch({ response: r })} reveal={open} />
            {!open && (
              <button type="button" className="link-btn" onClick={() => patch({ peeked: true, response: undefined, timeMs: time })}>
                <Eye size={16} /> Show answer without attempting
              </button>
            )}
          </div>

          {open && (
            <div className={cx('feedback', w.verdict?.correct ? 'good' : w.verdict?.partial ? 'partial' : w.verdict ? 'bad' : 'peek')} role="status">
              <div className="feedback-title">
                {!w.verdict ? 'Here is the answer (not counted as an attempt).' : w.verdict.correct ? `Correct, in ${formatDuration(w.timeMs)}` : w.verdict.partial ? 'Partly right: one or more correct options missing.' : 'Not quite.'}
              </div>
              <div className="right-answer">
                <span className="muted small">Correct answer</span>
                <Rich text={answerInWords(q)} />
              </div>
              {hasSolution(q) ? (
                <div className="solution">
                  <span className="muted small">Solution</span>
                  <SolutionBody q={q} />
                </div>
              ) : (
                <p className="muted small solution">No written solution in the pack yet.</p>
              )}
              <AskCard key={id} q={q} response={w.verdict ? w.response : undefined} timeMs={w.timeMs} />
              {w.verdict && !w.verdict.correct && <ReasonChips qid={id!} />}
              <Button size="sm" variant="ghost" icon={<RotateCcw size={15} />} onClick={again}>
                Try again
              </Button>
            </div>
          )}
        </>
      )}

      <footer className="pfoot">
        <ThaaliBar />
        <div className="pfoot-tools">
          {q && (
            <>
              <button type="button" className="icon-btn" aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark'} onClick={() => toggleBookmark(q, bookmarked)}>
                {bookmarked ? <BookmarkCheck size={20} /> : <Bookmark size={20} />}
              </button>
              <button type="button" className="icon-btn" aria-label="Verify answer key" onClick={() => setVerifyOpen(true)}>
                <ShieldCheck size={20} />
              </button>
              <button type="button" className="icon-btn" aria-label="Report a problem" onClick={() => report(q.id)}>
                <Flag size={20} />
              </button>
            </>
          )}
        </div>
        <div className="pfoot-main">
          <button type="button" className="icon-btn" aria-label="Previous question" disabled={i === 0} onClick={() => go(i - 1)}>
            <ChevronLeft size={22} />
          </button>
          {q && !open ? (
            <>
              <Button variant="primary" onClick={submit} disabled={isEmpty(w.response)}>
                Check
              </Button>
              <button type="button" className="icon-btn" aria-label={last ? 'Finish' : 'Next question'} onClick={() => go(i + 1)}>
                <ChevronRight size={22} />
              </button>
            </>
          ) : (
            <Button variant="primary" onClick={() => go(i + 1)}>
              {last ? 'Finish' : 'Next'}
            </Button>
          )}
        </div>
      </footer>

      {q && <VerifySheet open={verifyOpen} onClose={() => setVerifyOpen(false)} shown={q} response={w.response} onFixed={(ok) => ok && w.verdict && patch({ verdict: { ...w.verdict, correct: true, partial: false } })} />}
      <Sheet open={grid} onClose={() => setGrid(false)} title={set.title}>
        <div className="pyq-legend muted small">
          <span className="dot right" /> right <span className="dot wrong" /> wrong <span className="dot" /> not attempted
        </div>
        <div className="palette-grid">
          {ids.map((qid, n) => {
            const v = work[qid]?.verdict
            const st = v ? (v.correct ? 'right' : 'wrong') : before?.get(qid)
            return (
              <button key={qid} type="button" className={cx('pyq-cell', st, n === i && 'now')} aria-label={`Question ${n + 1}${st ? `, ${st}` : ''}`} aria-current={n === i || undefined} onClick={() => go(n)}>
                {n + 1}
              </button>
            )
          })}
        </div>
      </Sheet>
    </div>
  )
}

function Finished({ set, work, onBack, onReview, onWrong }: { set: PyqSet; work: Record<string, Work>; onBack: () => void; onReview: () => void; onWrong: (ids: string[]) => void }) {
  const tried = set.ids.filter((id) => work[id]?.verdict)
  const right = tried.filter((id) => work[id].verdict!.correct)
  const wrong = tried.filter((id) => !work[id].verdict!.correct)
  const time = tried.reduce((a, id) => a + work[id].timeMs, 0)
  return (
    <div className="practice summary">
      <div className="summary-hero">
        <h1>End of this set</h1>
        <p className="muted">{set.title}</p>
      </div>
      <div className="stats-row">
        <Stat label="Correct" value={`${right.length}/${tried.length}`} tone="good" />
        <Stat label="Left unattempted" value={set.ids.length - tried.length} />
        <Stat label="Per question" value={tried.length ? formatDuration(time / tried.length) : '–'} tone="accent" />
      </div>
      <div className="summary-actions">
        <Button variant="primary" size="lg" onClick={onBack}>
          Back to the list
        </Button>
        {wrong.length > 0 && (
          <Button icon={<RotateCcw size={18} />} onClick={() => onWrong(wrong)}>
            Redo the {wrong.length} wrong
          </Button>
        )}
        <AskWrong ids={wrong} work={work} />
        <Button variant="ghost" onClick={onReview}>
          Go back to the last question
        </Button>
      </div>
    </div>
  )
}

/** All the wrong ones of this set, sent to Claude together. */
function AskWrong({ ids, work }: { ids: string[]; work: Record<string, Work> }) {
  const qs = useLiveQuery(() => db.questions.bulkGet(ids), [ids.join()])
  const items = (qs ?? []).filter((q) => !!q).map((q) => ({ q: q as Question, response: work[q!.id].response, timeMs: work[q!.id].timeMs }))
  return <AskAll items={items} label={`Ask Claude for the ${items.length} wrong`} />
}
