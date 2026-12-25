// The "Ask Claude" button under an answered question, and the solution when it arrives.

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { BellRing, BookOpen, Camera, Check, GraduationCap, Lightbulb, PenLine, Plus, Sparkles, Timer, TriangleAlert, X } from 'lucide-react'
import type { Question } from '../content/schema'
import { answerInWords, type Response } from '../engine/marking'
import { isDrill } from '../engine/drill'
import { MediaImage, Rich } from '../ui/content'
import { Button, cx, toast } from '../ui/kit'
import { MAX_PHOTOS, withShownLetters } from './build'
import { askClaude, cancelAsk, LATE, ringAgain, useAsk, useAskError } from './engine'
import { useTag } from './tags'
import { addToThaali, MAX_THAALI, removeFromThaali, useThaali } from './thaali'
import type { AskRow, ClaudeSolution, FamilyRow, HisSolution, Lesson } from './types'

export function TagPill({ qid }: { qid: string }) {
  const tag = useTag(qid)
  return tag ? <span className="pill tag-pill">{tag}</span> : null
}

function minutes(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`
}

export function AskCard({ q, response, timeMs }: { q: Question; response?: Response; timeMs?: number }) {
  const state = useAsk(q.id)
  const pollError = useAskError()
  const [note, setNote] = useState('')
  const [photos, setPhotos] = useState<File[]>([])
  const [writing, setWriting] = useState(false)
  const [busy, setBusy] = useState(false)
  const ask = state?.ask
  const pending = ask && ask.status !== 'done'
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!pending) return
    setNow(Date.now())
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [pending])

  if (!state) return null
  const send = async () => {
    setBusy(true)
    try {
      await askClaude(q, { response, timeMs, note, photos })
      setWriting(false)
      setNote('')
      setPhotos([])
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const mine = state.his.map((h) => <HisWay key={h.name} h={h} q={q} />)
  if (pending) {
    const since = now - (ask.sentAt ?? ask.at)
    const late = ask.status === 'waiting' && now - (ask.rangAt ?? ask.at) > (ask.thaali ? 2 : 1) * LATE
    const problem = ask.error ?? pollError
    return (
      <>
        {mine}
        <section className="ask ask-wait" aria-live="polite">
          <div className="ask-head">
            <Sparkles size={17} className="ask-spin" />
            <b>{ask.status === 'sending' ? 'Sending to Claude…' : ask.thaali ? 'Chachu is at your thaali…' : 'Claude is solving…'}</b>
            <span className="muted small">{minutes(since)}</span>
          </div>
          {problem ? (
            <p className="warn-text small">
              {problem} {/token/i.test(problem) && <Link to="/settings">Open Settings</Link>}
            </p>
          ) : late ? (
            <p className="muted small">
              Longer than usual: your usage limit, or today's number of automatic chats may be used up. The question stays in line, nothing is lost. You can also wake Chachu yourself: start a new chat in your Claude project "Kagaku" and write <b>Chachu jaagiye</b>.
            </p>
          ) : (
            <p className="muted small">You can go on to the next question. The solution will be waiting here.</p>
          )}
          {(late || problem) && (
            <div className="row gap wrap">
              <Button size="sm" icon={<BellRing size={15} />} onClick={() => ringAgain().then(() => toast('Called Claude again'), (e: Error) => toast(e.message))}>
                Call Claude again
              </Button>
              <Button size="sm" variant="ghost" icon={<X size={15} />} onClick={() => cancelAsk(q.id)}>
                Cancel
              </Button>
            </div>
          )}
        </section>
      </>
    )
  }

  const open = writing || !state.solution
  return (
    <>
      {mine}
      {state.solution && <SolutionView s={state.solution} q={q} />}
      <CardsLine ask={ask} family={state.family} />
      <section className={cx('ask', state.solution && 'ask-more')}>
        {open && (
          <textarea
            autoFocus={writing}
            rows={2}
            value={note}
            maxLength={2000}
            aria-label="Message to Claude"
            placeholder={
              q.format === 'proof'
                ? 'Message to Chachu: a doubt, another proof, or yours to check'
                : isDrill(q)
                ? 'Message to Chachu: a doubt, your own solution, or new questions'
                : 'Message to Chachu: a doubt, a concept from zero, or a Bhatthi'
            }
            onChange={(e) => setNote(e.target.value)}
          />
        )}
        {open && <Photos files={photos} onChange={setPhotos} />}
        <div className="row gap wrap">
          {state.solution && !writing ? (
            <button type="button" className="link-btn" onClick={() => setWriting(true)}>
              <PenLine size={15} /> {q.format === 'proof' ? 'Ask for another proof, or a doubt' : 'Ask again about this question'}
            </button>
          ) : (
            <Button variant="primary" icon={<Sparkles size={17} />} disabled={busy || (!!state.solution && !note.trim() && !photos.length)} onClick={send}>
              Ask Claude
            </Button>
          )}
          {!writing && <PlateButton q={q} response={response} timeMs={timeMs} />}
          {writing && (
            <Button variant="ghost" onClick={() => setWriting(false)}>
              Close
            </Button>
          )}
        </div>
      </section>
    </>
  )
}

/** Puts this question into the thaali, or takes it out again. */
function PlateButton({ q, response, timeMs }: { q: Question; response?: Response; timeMs?: number }) {
  const list = useThaali()
  const there = list.some((x) => x.qid === q.id)
  const go = async () => {
    if (there) return removeFromThaali(q.id)
    // A question made on the spot has no stored twin: it goes as he saw it.
    if (!(await addToThaali([{ qid: q.id, response, timeMs, ...(q.tags.includes('generated') && { q }) }]))) toast(`The thaali is full: ${MAX_THAALI} questions at most.`)
  }
  return (
    <button type="button" className={cx('link-btn plate-btn', there && 'on')} aria-pressed={there} onClick={go}>
      {there ? <Check size={15} /> : <Plus size={15} />} {there ? 'Thaali mein hai' : 'Thaali mein'}
    </button>
  )
}

/** Photos of his own work, before they are sent. */
export function Photos({ files, onChange }: { files: File[]; onChange: (f: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => {
    const made = files.map((f) => URL.createObjectURL(f))
    setUrls(made)
    return () => made.forEach((u) => URL.revokeObjectURL(u))
  }, [files])
  return (
    <div className="ask-photos">
      {urls.map((u, i) => (
        <span key={u} className="ask-photo">
          <img src={u} alt={`Your photo ${i + 1}`} />
          <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => onChange(files.filter((_, k) => k !== i))}>
            <X size={14} />
          </button>
        </span>
      ))}
      {files.length < MAX_PHOTOS && (
        <button type="button" className="link-btn" onClick={() => input.current?.click()}>
          <Camera size={16} /> {files.length ? 'One more photo' : 'Photo of my solution'}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label="Photo of my solution"
        onChange={(e) => {
          onChange([...files, ...(e.target.files ?? [])].slice(0, MAX_PHOTOS))
          e.target.value = ''
        }}
      />
    </div>
  )
}

/** A concept taught from zero because he asked. */
export function LessonView({ l, q }: { l: Lesson; q?: Question }) {
  const t = (x: string) => (q ? withShownLetters(x, q) : x)
  return (
    <div className="ask-lesson">
      <div className="ask-head">
        <GraduationCap size={18} />
        <b>
          <Rich as="span" text={t(l.title)} />
        </b>
      </div>
      <Rich text={t(l.text)} />
      <MediaImage src={l.figure} alt="Drawing of the lesson" className="ask-his-figure" />
    </div>
  )
}

/** The way he found himself, kept under the question, with a short remark. */
export function HisWay({ h, q }: { h: HisSolution; q: Question }) {
  const t = (x: string) => withShownLetters(x, q)
  return (
    <section className="ask-solution ask-his" aria-label="Uttam bachwa ka solution">
      <div className="ask-head">
        <PenLine size={17} />
        <b>Uttam bachwa ka solution</b>
      </div>
      <h4>
        <Rich as="span" text={t(h.name)} />
      </h4>
      <MediaImage src={h.figure} alt="Drawing of his solution" className="ask-his-figure" />
      {h.steps.length > 0 && (
        <div className="ask-method">
          <ol>
            {h.steps.map((x, k) => (
              <li key={k}>
                <Rich as="span" text={t(x)} />
              </li>
            ))}
          </ol>
        </div>
      )}
      {h.remark && (
        <div className="ask-reply">
          <b>Chachu ki tippani</b>
          <Rich text={t(h.remark)} />
        </div>
      )}
    </section>
  )
}

/** Under the solution: its cards are being written, or are in To Remember. */
function CardsLine({ ask, family }: { ask?: AskRow; family?: FamilyRow }) {
  if (family)
    return (
      <Link className="ask-cards" to={`/bhatthi/${family.chapter}?f=${encodeURIComponent(family.qid)}`}>
        <BookOpen size={17} />
        <span>
          <b>In Chachu ki Bhatthi:</b> {family.cards.length > 0 && `${family.cards.length} ${family.cards.length === 1 ? 'card' : 'cards'} and `}
          {family.problems.length} {family.cards.length ? (family.problems.length === 1 ? 'problem' : 'problems') : 'questions'} from this question
        </span>
      </Link>
    )
  if (!ask?.cardsAt || Date.now() - ask.cardsAt > 20 * 60_000) return null
  return (
    <p className="ask-cards muted small">
      <Sparkles size={15} className="ask-spin" /> Chachu is forging its questions for the Bhatthi. You can go on.
    </p>
  )
}

export function SolutionView({ s, q }: { s: ClaudeSolution; q: Question }) {
  const t = (x: string) => withShownLetters(x, q)
  let answer = ''
  try {
    answer = answerInWords({ ...q, answer: s.answer } as Question)
  } catch {
    answer = String(s.answer)
  }
  return (
    <section className="ask-solution" aria-label="Claude's solution">
      <div className="ask-head">
        <Sparkles size={17} />
        <b>Claude</b>
        {s.tag && <span className="pill tag-pill">{s.tag}</span>}
      </div>
      {s.note && (
        // His message gets its answer first, not somewhere under the methods.
        <div className="ask-reply">
          <b>Chachu</b>
          <Rich text={t(s.note)} />
        </div>
      )}
      {s.lesson &&
        (s.thaali ? (
          <details className="ask-shared">
            <summary>
              <GraduationCap size={17} /> <Rich as="span" text={`Thaali ka saajha paath: ${s.lesson.title}`} />
            </summary>
            <LessonView l={s.lesson} q={q} />
            <Link className="link-btn" to={`/thaali/${s.thaali}`}>
              Poori thaali dekho
            </Link>
          </details>
        ) : (
          <LessonView l={s.lesson} q={q} />
        ))}
      {s.agrees === false && (
        <div className="ask-differs">
          <TriangleAlert size={16} />
          <span>
            Claude gets a different answer from the printed key: <Rich as="span" text={answer} />. Check it once with Verify.
          </span>
        </div>
      )}
      {s.uses.length > 0 && (
        <ul className="ask-uses">
          {s.uses.map((u, i) => (
            <li key={i}>
              <Rich as="span" text={t(u)} />
            </li>
          ))}
        </ul>
      )}
      {s.methods.map((m, i) => (
        <div className="ask-method" key={i}>
          <h4>
            {s.methods.length > 1 && <span className="ask-n">{i + 1}</span>}
            <Rich as="span" text={t(m.name)} />
            {m.time && (
              <span className="muted small ask-time">
                <Timer size={13} /> {m.time}
              </span>
            )}
          </h4>
          {m.new && (
            <p className="ask-new">
              <Lightbulb size={15} /> <Rich as="span" text={t(m.new)} />
            </p>
          )}
          <ol>
            {m.steps.map((x, k) => (
              <li key={k}>
                <Rich as="span" text={t(x)} />
              </li>
            ))}
          </ol>
          {m.limits && (
            <p className="muted small">
              <b>Limit:</b> <Rich as="span" text={t(m.limits)} />
            </p>
          )}
        </div>
      ))}
      {s.saved && (
        <p className="ask-saved small">
          <b>Time saved:</b> <Rich as="span" text={t(s.saved)} />
        </p>
      )}
    </section>
  )
}

/** After a set or a test: send all the wrong ones together (one chat answers them in turn). */
export function AskAll({ items, label }: { items: { q: Question; response?: Response; timeMs?: number }[]; label: string }) {
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  if (!items.length) return null
  const go = async () => {
    if (items.length > 10 && !window.confirm(`Send ${items.length} questions to Claude? That uses a good part of your Claude limit.`)) return
    setBusy(true)
    try {
      for (const x of items) await askClaude(x.q, x)
      setSent(true)
      toast(`${items.length} sent. Solutions will appear under each question.`)
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button icon={<Sparkles size={18} />} disabled={busy || sent} onClick={go}>
      {sent ? 'Sent to Claude' : label}
    </Button>
  )
}
