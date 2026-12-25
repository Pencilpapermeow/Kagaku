// Proof Ghar, one problem or theorem: the statement, its answer (or Nil), and every proof that has
// gathered under it: the pack's, his own, Chachu's. The app judges nothing here; the tick is his.

import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Bookmark, BookmarkCheck, Camera, CheckCircle2, ChevronLeft, Circle, Eye, Flag, PenLine, Plus, Sparkles, Trash2, X } from 'lucide-react'
import type { ProofQuestion } from '../../content/schema'
import { db } from '../../db/db'
import { useLiveQuery } from '../../db/live'
import { useChapter } from '../../db/queries'
import { AskCard, SolutionView, TagPill } from '../../ask/AskCard'
import { askClaude, speaks } from '../../ask/engine'
import { MAX_PHOTOS } from '../../ask/build'
import { deleteItem, deleteWay, proofById, proofList, saveAnswer, saveWay, setDone, SHELF } from '../../engine/proofs'
import type { ProofPhotoRow, ProofWorkRow } from '../../engine/proofTypes'
import { MediaImage, QuestionStem, Rich } from '../../ui/content'
import { Button, Empty, Field, Sheet, TopBar, Waiting, cx, toast } from '../../ui/kit'
import { report, toggleBookmark } from '../Practice'

export function ProofItemPage() {
  const { id = '' } = useParams()
  return <Item key={id} id={id} />
}

function Item({ id }: { id: string }) {
  const nav = useNavigate()
  const found = useLiveQuery(async () => ({ q: await proofById(id) }), [id])
  const q = found?.q
  const chapter = useChapter(q?.chapter)
  const around = useLiveQuery(async () => (q ? (await proofList(q.shelf, q.chapter)).map((x) => x.id) : []), [q?.shelf, q?.chapter], [] as string[])
  const work = useLiveQuery(() => db.proofWork.where('qid').equals(id).sortBy('at'), [id])
  const photos = useLiveQuery(() => db.proofPhotos.where('qid').equals(id).toArray(), [id], [] as ProofPhotoRow[])
  const chachu = useLiveQuery(async () => (await db.solutions.where('qid').equals(id).sortBy('at')).filter(speaks), [id])
  const bookmarked = useLiveQuery(async () => !!(await db.bookmarks.get(id)), [id], false)
  const [open, setOpen] = useState(false)
  const [writing, setWriting] = useState<ProofWorkRow | 'new'>()
  const [answering, setAnswering] = useState(false)
  // Empty when he came: nothing to hide, and it stays open while the first proof is written.
  const empty = !!q && !!work && !!chachu && !q.answer && !q.proofs?.length && !chachu.length && !work.some((w) => w.kind !== 'done' && w.kind !== 'item')
  useEffect(() => {
    if (empty) setOpen(true)
  }, [empty])

  if (!found || !work || !chachu)
    return (
      <div>
        <TopBar title="Proof Ghar" />
        <Waiting />
      </div>
    )
  if (!q)
    return (
      <div>
        <TopBar title="Proof Ghar" back="/proofs" />
        <Empty title="This one is not on this device">Install its pack from the Update Center, or let device sync finish.</Empty>
      </div>
    )

  const ways = work.filter((w) => w.kind === 'way')
  const mine = work.find((w) => w.kind === 'answer')?.text
  const done = work.some((w) => w.kind === 'done')
  // Chachu gives a final result only where there is one to give.
  const his = [...chachu].reverse().map((s) => (typeof s.answer === 'string' ? s.answer.trim() : '')).find((a) => a && !/^(proved|shown|nil|-)\.?$/i.test(a))
  const answer = mine ?? q.answer ?? his
  const from = mine ? 'Written by you' : q.answer ? 'From the book' : his ? 'From Chachu' : ''
  const ready = q.proofs ?? []
  const older = chachu.slice(0, -1)
  const count = ready.length + ways.length + chachu.length
  const shown = open || empty
  const i = around.indexOf(id)
  const back = `/proofs/${q.shelf}/${q.chapter}`
  const step = (n: number) => nav(`/proofs/q/${encodeURIComponent(around[n])}`, { replace: true })
  let n = 0

  return (
    <div className="ghar-item">
      <TopBar
        title={q.title ?? q.source?.label ?? SHELF[q.shelf].short}
        sub={chapter?.name}
        back={back}
      />
      <div className={cx('pcard', done && 'is-right')}>
        <div className="pcard-meta">
          <TagPill qid={id} />
          {q.title && q.source?.label && <span className="pill pill-accent">{q.source.label}</span>}
          {q.tags.includes('own') && <span className="pill">Added by you</span>}
          {q.topic && <span className="muted small">{q.topic}</span>}
          {i >= 0 && (
            <span className="muted small">
              {i + 1} of {around.length}
            </span>
          )}
        </div>
        <QuestionStem q={q} />
        {q.uncertain && <p className="muted small">{q.uncertain}</p>}
        <div className="ghar-tools">
          <button type="button" className={cx('ghar-done', done && 'on')} aria-pressed={done} onClick={() => void setDone(id, !done)}>
            {done ? <CheckCircle2 size={20} /> : <Circle size={20} />} {done ? 'I can do this' : 'Tick when you can do it'}
          </button>
          <span className="row">
            <button type="button" className="icon-btn" aria-label={bookmarked ? 'Remove bookmark' : 'Bookmark'} onClick={() => void toggleBookmark(q, bookmarked)}>
              {bookmarked ? <BookmarkCheck size={20} /> : <Bookmark size={20} />}
            </button>
            {q.tags.includes('own') ? (
              <button
                type="button"
                className="icon-btn"
                aria-label="Delete this entry"
                onClick={async () => {
                  if (!window.confirm('Delete this entry with all your proofs and photos under it?')) return
                  await deleteItem(id)
                  nav(back, { replace: true })
                }}
              >
                <Trash2 size={20} />
              </button>
            ) : (
              <button type="button" className="icon-btn" aria-label="Report a problem" onClick={() => void report(id)}>
                <Flag size={20} />
              </button>
            )}
          </span>
        </div>
      </div>

      {!shown && (
        <Button block size="lg" icon={<Eye size={18} />} onClick={() => setOpen(true)}>
          Show {[answer && 'the answer', count > 0 && (count === 1 ? '1 proof' : `${count} proofs`)].filter(Boolean).join(' and ')}
        </Button>
      )}

      {shown && (
        <>
          <section className="card ghar-answer" aria-label="Answer">
            <div className="row between">
              <h2 className="section-title small">Answer</h2>
              <button type="button" className="link-btn" onClick={() => setAnswering(true)}>
                <PenLine size={15} /> {answer ? 'Change' : 'Write it'}
              </button>
            </div>
            {answer ? <Rich text={answer} /> : <p className="ghar-nil">Nil</p>}
            <p className="muted small">{from || 'No answer yet. Write yours, or ask Chachu and his will stand here.'}</p>
          </section>

          <h2 className="section-title">Proofs{count ? ` · ${count}` : ''}</h2>
          {ready.map((p) => (
            <article key={p.name} className="card ghar-proof">
              <h3>
                <span className="ask-n">{++n}</span> <Rich as="span" text={p.name} />
              </h3>
              <Rich text={p.text} />
              <MediaImage src={p.image} alt={`Drawing: ${p.name}`} />
              {p.limits && (
                <p className="muted small">
                  <b>Limit:</b> <Rich as="span" text={p.limits} />
                </p>
              )}
            </article>
          ))}
          {ways.map((w) => (
            <MyWay key={w.id} n={++n} w={w} q={q} photos={photos.filter((p) => w.photos?.includes(p.id))} onEdit={() => setWriting(w)} />
          ))}
          {older.map((s) => (
            <details key={s.id} className="card ghar-proof ghar-older">
              <summary>
                <span className="ask-n">{++n}</span> <Rich as="span" text={`Chachu: ${s.methods[0]?.name ?? s.lesson?.title ?? 'his reply'}`} />
              </summary>
              <SolutionView s={s} q={q} />
            </details>
          ))}
          <Button block icon={<Plus size={18} />} onClick={() => setWriting('new')}>
            Add my own proof
          </Button>
          <div className="card ghar-chachu">
            <AskCard q={q} />
          </div>
        </>
      )}
      {around.length > 1 && i >= 0 && (
        <nav className="ghar-steps" aria-label="Other entries of this chapter">
          <Button icon={<ChevronLeft size={18} />} disabled={i === 0} onClick={() => step(i - 1)}>
            Previous
          </Button>
          <Button disabled={i === around.length - 1} onClick={() => step(i + 1)}>
            Next
          </Button>
        </nav>
      )}
      <WaySheet qid={id} open={!!writing} way={writing === 'new' ? undefined : writing} photos={photos} onClose={() => setWriting(undefined)} />
      <AnswerSheet qid={id} open={answering} text={mine ?? ''} onClose={() => setAnswering(false)} />
    </div>
  )
}

function MyWay({ n, w, q, photos, onEdit }: { n: number; w: ProofWorkRow; q: ProofQuestion; photos: ProofPhotoRow[]; onEdit: () => void }) {
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    try {
      const files = await Promise.all(photos.slice(0, MAX_PHOTOS).map(async (p) => (await fetch(p.data)).blob()))
      await askClaude(q, { note: `Yeh mera apna proof hai, jaanchiye: kya har step sahi aur poora hai?${w.name ? ` (${w.name})` : ''}${w.text ? `\n${w.text}` : ''}`, photos: files })
      toast('Sent to Chachu')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <article className="card ghar-proof ghar-mine">
      <h3>
        <span className="ask-n">{n}</span> <Rich as="span" text={w.name || 'My proof'} />
      </h3>
      {w.text && <Rich text={w.text} />}
      {photos.map((p, i) => (
        <img key={p.id} src={p.data} alt={`Page ${i + 1} of my proof`} className="ghar-page" />
      ))}
      <div className="row gap wrap">
        <button type="button" className="link-btn" disabled={busy} onClick={send}>
          <Sparkles size={15} /> Ask Chachu to check it
        </button>
        <button type="button" className="link-btn" onClick={onEdit}>
          <PenLine size={15} /> Edit
        </button>
        <button type="button" className="link-btn" onClick={() => window.confirm('Delete this proof?') && void deleteWay(w.id)}>
          <Trash2 size={15} /> Delete
        </button>
      </div>
    </article>
  )
}

function WaySheet({ qid, open, way, photos, onClose }: { qid: string; open: boolean; way?: ProofWorkRow; photos: ProofPhotoRow[]; onClose: () => void }) {
  const [name, setName] = useState('')
  const [text, setText] = useState('')
  const [keep, setKeep] = useState<string[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!open) return
    setName(way?.name ?? '')
    setText(way?.text ?? '')
    setKeep(way?.photos ?? [])
    setFiles([])
  }, [open, way])
  const [urls, setUrls] = useState<string[]>([])
  useEffect(() => {
    const made = files.map((f) => URL.createObjectURL(f))
    setUrls(made)
    return () => made.forEach((u) => URL.revokeObjectURL(u))
  }, [files])
  const save = async () => {
    setBusy(true)
    try {
      await saveWay(qid, { id: way?.id, name, text, photos: keep, files })
      onClose()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet open={open} onClose={onClose} title={way ? 'Edit my proof' : 'My own proof'}>
      <div className="ghar-form">
        <Field label="Its idea in a few words">
          <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="By similar triangles" />
        </Field>
        <div className="ask-photos">
          {keep.map((id, i) => (
            <span key={id} className="ask-photo">
              <img src={photos.find((p) => p.id === id)?.data} alt={`Page ${i + 1}`} />
              <button type="button" aria-label={`Remove page ${i + 1}`} onClick={() => setKeep(keep.filter((x) => x !== id))}>
                <X size={14} />
              </button>
            </span>
          ))}
          {urls.map((u, i) => (
            <span key={u} className="ask-photo">
              <img src={u} alt={`New page ${i + 1}`} />
              <button type="button" aria-label={`Remove new page ${i + 1}`} onClick={() => setFiles(files.filter((_, k) => k !== i))}>
                <X size={14} />
              </button>
            </span>
          ))}
          <button type="button" className="link-btn" onClick={() => input.current?.click()}>
            <Camera size={16} /> Photo of my page
          </button>
          <input
            ref={input}
            type="file"
            accept="image/*"
            multiple
            hidden
            aria-label="Photo of my page"
            onChange={(e) => {
              setFiles([...files, ...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
        </div>
        <Field label="Or type it" hint="Maths between dollar signs: $a^{2}+b^{2}=c^{2}$">
          <textarea rows={7} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {text.includes('$') && <Rich text={text} className="ghar-preview" />}
        <Button variant="primary" block disabled={busy || !(text.trim() || keep.length || files.length)} onClick={save}>
          Save
        </Button>
      </div>
    </Sheet>
  )
}

function AnswerSheet({ qid, open, text: at, onClose }: { qid: string; open: boolean; text: string; onClose: () => void }) {
  const [text, setText] = useState(at)
  useEffect(() => {
    if (open) setText(at)
  }, [open, at])
  return (
    <Sheet open={open} onClose={onClose} title="Answer">
      <div className="ghar-form">
        <Field label="The final result" hint="Maths between dollar signs. Empty it to go back to the earlier answer.">
          <textarea autoFocus rows={3} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {text.includes('$') && <Rich text={text} className="ghar-preview" />}
        <Button
          variant="primary"
          block
          onClick={async () => {
            await saveAnswer(qid, text)
            onClose()
          }}
        >
          Save
        </Button>
      </div>
    </Sheet>
  )
}
