// The thaali on the screen: the plates above the footer while he practises, the sheet where he writes his
// message, and the page where a sent one can be read as a whole.

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ChevronRight, Hourglass, Send, Soup, X } from 'lucide-react'
import { db } from '../db/db'
import { useLiveQuery } from '../db/live'
import type { Question } from '../content/schema'
import { answerInWords } from '../engine/marking'
import { savePyqSet } from '../engine/pyq'
import { plainText } from '../ui/rich'
import { QuestionStem, Rich } from '../ui/content'
import { Button, Empty, Sheet, TopBar, Waiting, cx, toast } from '../ui/kit'
import { HisWay, LessonView, Photos, SolutionView, TagPill } from './AskCard'
import { sendThaali, useAsk } from './engine'
import { useTag } from './tags'
import { emptyThaali, removeFromThaali, sentThaalis, served, useThaali, type Plate, type Sent } from './thaali'

/** What stands on the plate: its tag, or for a question of his notes its number there. */
function usePlateName(qid: string, q?: Question): string {
  const tag = useTag(qid)
  if (tag) return tag
  const place = q?.tags.find((t) => /^n:\d+$/.test(t))
  return place ? `#${Number(place.slice(2))}` : '?'
}

function PlateCard({ p, onRemove }: { p: Plate; onRemove?: () => void }) {
  const q = useLiveQuery(async () => ((await db.questions.get(p.qid)) as Question | undefined) ?? p.q, [p.qid])
  const name = usePlateName(p.qid, q)
  return (
    <span className="plate" title={q && plainText(q.stem).slice(0, 120)}>
      <span className="plate-paper" aria-hidden>
        <Rich as="span" text={q?.stem} />
      </span>
      <b>{name}</b>
      {onRemove && (
        <button
          type="button"
          aria-label={`Take ${name} out of the thaali`}
          onClick={(e) => {
            e.stopPropagation()
            onRemove()
          }}
        >
          <X size={13} />
        </button>
      )}
    </span>
  )
}

/** Above the footer, as soon as something is in it; `inline`: in its place on the page. */
export function ThaaliBar({ inline }: { inline?: boolean }) {
  const list = useThaali()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    document.documentElement.classList.toggle('has-thaali', !inline && list.length > 0)
    return () => document.documentElement.classList.remove('has-thaali')
  }, [list.length, inline])
  if (!list.length) return null
  return (
    <>
      <div className={cx('thaali-bar', inline && 'inline')} role="region" aria-label="Chachu ki thaali">
        <div className="plates">
          {list.map((p) => (
            <PlateCard key={p.qid} p={p} onRemove={() => void removeFromThaali(p.qid)} />
          ))}
        </div>
        <Button variant="primary" size="sm" icon={<Soup size={16} />} onClick={() => setOpen(true)}>
          Thaali · {list.length}
        </Button>
      </div>
      {/* Outside the footer: its blur would hold a full-screen sheet inside it. */}
      {createPortal(<ThaaliSheet list={list} open={open} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

function ThaaliSheet({ list, open, onClose }: { list: Plate[]; open: boolean; onClose: () => void }) {
  const nav = useNavigate()
  const [note, setNote] = useState('')
  const [photos, setPhotos] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    try {
      const items = await served(list)
      const id = await sendThaali(items, { note, photos })
      await emptyThaali()
      setNote('')
      setPhotos([])
      onClose()
      toast(`${items.length} ${items.length === 1 ? 'question is' : 'questions are'} with Chachu`)
      nav(`/thaali/${id}`)
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title="Chachu ki thaali">
      <div className="thaali-sheet ask">
        <div className="plates wrap">
          {list.map((p) => (
            <PlateCard key={p.qid} p={p} onRemove={() => void removeFromThaali(p.qid)} />
          ))}
        </div>
        <textarea
          rows={4}
          value={note}
          maxLength={2000}
          aria-label="Message to Chachu for all of them"
          placeholder="One message for all of them. For example: Newton's formula se yeh sab jhatpat kaise bante hain? Formula zero se, kahan lagta hai, kahan nahi."
          onChange={(e) => setNote(e.target.value)}
        />
        <Photos files={photos} onChange={setPhotos} />
        <Button variant="primary" size="lg" block icon={<Send size={18} />} disabled={busy || !note.trim()} onClick={send}>
          Send {list.length} to Chachu
        </Button>
        <Link className="link-btn" to="/thaali" onClick={onClose}>
          Purani thaaliyan
        </Link>
      </div>
    </Sheet>
  )
}

/** The way to the ones already sent; nothing while there are none. */
export function ThaaliLink() {
  const n = useLiveQuery(async () => (await sentThaalis()).length, [], 0)
  if (!n) return null
  return (
    <Link className="card thaali-row" to="/thaali">
      <span>
        <b>Chachu ki thaali</b>
        <span className="muted small">
          {n} sent: the shared lesson and every solution
        </span>
      </span>
      <ChevronRight size={18} className="muted" />
    </Link>
  )
}

const day = (at: number) => new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

/** All thaalis he sent. */
export function ThaalisPage() {
  const all = useLiveQuery(sentThaalis, [])
  return (
    <div>
      <TopBar title="Chachu ki thaali" sub="Several questions, one message" back="/notebooks" />
      {!all ? (
        <Waiting />
      ) : !all.length ? (
        <Empty icon={<Soup />} title="No thaali yet">
          Under a question you have tried, tap "+ Thaali mein". Collect the ones that stand on the same idea, write one message and send them together.
        </Empty>
      ) : (
        <ol className="thaali-list">
          {all.map((t) => (
            <li key={t.id}>
              <Link className="card thaali-row" to={`/thaali/${t.id}`}>
                <span>
                  <b>{t.lesson ? <Rich as="span" text={t.lesson.title} /> : `${t.qids.length} questions`}</b>
                  <span className="muted small">
                    {day(t.at)} · {t.done < t.qids.length ? `${t.done} of ${t.qids.length} answered` : `${t.qids.length} questions`}
                  </span>
                </span>
                <ChevronRight size={18} className="muted" />
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** One thaali: the shared lesson, then each question with its own short solution. */
export function ThaaliPage() {
  const { id = '' } = useParams()
  const nav = useNavigate()
  const t = useLiveQuery(async () => (await sentThaalis()).find((x) => x.id === id) ?? null, [id])
  if (t === undefined) return <Waiting />
  if (!t)
    return (
      <div>
        <TopBar title="Chachu ki thaali" back="/thaali" />
        <Empty title="This thaali is not on this device">Its answers appear here once they have arrived.</Empty>
      </div>
    )
  const again = () => {
    savePyqSet({ title: 'Thaali', ids: t.qids, at: 0 })
    nav('/pyq/solve')
  }
  return (
    <div className="thaali-page">
      <TopBar title="Chachu ki thaali" sub={`${t.qids.length} questions · ${day(t.at)}`} back="/thaali" />
      {t.lesson ? (
        <section className="card">
          <LessonView l={t.lesson} />
        </section>
      ) : (
        t.done < t.qids.length && (
          <p className="card thaali-wait" role="status">
            <Hourglass size={18} />
            <span>
              Chachu is at your thaali. You can go on; everything will be waiting here and under each question.
            </span>
          </p>
        )
      )}
      {t.qids.map((qid, i) => (
        <Dish key={qid} qid={qid} n={i + 1} thaali={t} />
      ))}
      <Button block onClick={again}>
        Solve these {t.qids.length} again
      </Button>
    </div>
  )
}

function Dish({ qid, n, thaali }: { qid: string; n: number; thaali: Sent }) {
  const q = useLiveQuery(async () => (await db.questions.get(qid)) as Question | undefined, [qid])
  const state = useAsk(qid)
  const s = state?.solution
  if (!q) return null
  // The lesson stands at the top of this page: here only what belongs to this question.
  const own = s?.thaali === thaali.id ? { ...s, lesson: undefined } : s
  return (
    <details className="card dish">
      <summary>
        <b>{n}</b>
        <TagPill qid={qid} />
        <span className="dish-stem">
          <Rich as="span" text={q.stem} />
        </span>
        {!own && <Hourglass size={16} className="muted" aria-label="Not answered yet" />}
      </summary>
      <QuestionStem q={q} />
      {'options' in q && (
        <ol className="dish-options">
          {q.options.map((o) => (
            <li key={o.id}>
              <b>{o.id}</b> <Rich as="span" text={o.text} />
            </li>
          ))}
        </ol>
      )}
      <p className="small">
        <b>Answer:</b> <Rich as="span" text={answerInWords(q)} />
      </p>
      {state?.his.map((h) => <HisWay key={h.name} h={h} q={q} />)}
      {own && <SolutionView s={own} q={q} />}
    </details>
  )
}
