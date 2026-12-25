import { useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLive } from '../db/live'
import { Anvil, BookOpen, Brain, EyeOff, Eye, Landmark, ListChecks, NotebookPen, PenLine, Play, ScrollText, Sparkles, StickyNote, Trash2 } from 'lucide-react'
import { db, newNoteUid, type RememberRow } from '../db/db'
import { useChapter, useChapterStats } from '../db/queries'
import { getSubject } from '../content/syllabus'
import { FORMATS, FORMAT_LABEL, SHELVES, type QuestionFormat } from '../content/schema'
import { Button, Chip, Empty, Tabs, TopBar, Waiting, cx, toast } from '../ui/kit'
import { MathBlock, MediaImage, Rich } from '../ui/content'
import { SUBJECT_COLOR } from './Home'
import { GaltiList } from './Notebooks'
import { chapterInk, createInkNote } from '../ink/store'
import { InkCard } from '../ink/InkCard'
import { ChapterNotes } from '../notes/NoteList'
import { Drills, useDrills } from './Drills'
import { chapterParts, isDrillPack, loadContent } from '../engine/digest'
import { useProofTotals } from '../engine/proofs'
import { FAMILY_PACK } from '../ask/family'
import { BANK_IDS, BANKS, type BankId } from '../engine/pyq'

type Tab = 'remember' | 'practice' | 'galti' | 'notes'

export function ChapterPage() {
  const { chapter: cid = '' } = useParams()
  const ch = useChapter(cid)
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'remember'
  const stats = useChapterStats()?.get(cid)
  const notesCount = useLive(`notes-count:${cid}`, async () => (await db.notes.where('chapter').equals(cid).count()) + (await db.ink.where('chapter').equals(cid).count()) + (await db.noteDocs.where('chapterIds').equals(cid).count()))
  if (!ch) return <TopBar title="Chapter not found" />
  const unit = getSubject(ch.subject).units.find((u) => u.id === ch.unit)?.name

  return (
    <div style={{ ['--tint' as string]: SUBJECT_COLOR[ch.subject] }}>
      <TopBar title={ch.name} sub={`${ch.no ? `Ch ${ch.no} · ` : ''}${getSubject(ch.subject).name} · ${unit} · Class ${ch.cls}`} back={`/s/${ch.subject}`} />
      <Tabs
        value={tab}
        onChange={(t) => setParams({ tab: t }, { replace: true })}
        items={[
          { id: 'remember', label: 'To Remember', badge: stats?.remember },
          { id: 'practice', label: 'Practice', badge: stats?.total },
          { id: 'galti', label: 'Galti', badge: stats?.galti },
          { id: 'notes', label: 'Notes', badge: notesCount },
        ]}
      />
      {tab === 'remember' && <RememberTab chapter={cid} />}
      {tab === 'practice' && <PracticeTab chapter={cid} />}
      {tab === 'galti' && <GaltiList chapter={cid} />}
      {tab === 'notes' && <NotesTab chapter={cid} />}
    </div>
  )
}

function RememberTab({ chapter }: { chapter: string }) {
  const drills = useDrills(chapter)
  const items = useLive(`remember:${chapter}`, () => db.remember.where('chapter').equals(chapter).toArray(), { heavy: true })
  const [hide, setHide] = useState(false)
  const groups = useMemo(() => {
    const m = new Map<string, RememberRow[]>()
    for (const r of items ?? []) m.set(r.topic ?? '', [...(m.get(r.topic ?? '') ?? []), r])
    return [...m.entries()]
  }, [items])
  // From top to bottom, each part as soon as it is there.
  if (!drills) return <Waiting />
  if (items && !items.length && !drills.length)
    return (
      <Empty icon={<BookOpen />} title="Nothing to remember here yet">
        The lessons and problems made from your notes will be here. What Chachu makes from your PYQs is under Practice, in Chachu ki Bhatthi.
      </Empty>
    )
  return (
    <div className="remember">
      {drills.length > 0 && <Drills chapter={chapter} topics={drills} />}
      {!items && <Waiting rows={3} />}
      {!!items?.length && (
        <div className="remember-bar">
          <Button variant={hide ? 'primary' : 'soft'} icon={hide ? <EyeOff size={18} /> : <Eye size={18} />} onClick={() => setHide(!hide)}>
            {hide ? 'Self-test on: tap to reveal' : 'Self-test mode'}
          </Button>
        </div>
      )}
      {groups.map(([topic, list]) => (
        <section key={topic}>
          {topic && <h3 className="topic-title">{topic}</h3>}
          <div className="remember-grid">
            {list.map((r) => (
              <RememberCard key={r.id} r={r} hide={hide} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

function Hidden({ hide, children, className }: { hide: boolean; children: ReactNode; className?: string }) {
  const [shown, setShown] = useState(false)
  const covered = hide && !shown
  return (
    <div className={cx('hideable', covered && 'covered', className)} onClick={() => hide && setShown(!shown)} role={hide ? 'button' : undefined} tabIndex={hide ? 0 : undefined}>
      {children}
    </div>
  )
}

export function RememberCard({ r, hide }: { r: RememberRow; hide: boolean }) {
  return (
    <article className={cx('card rcard', `rcard-${r.kind}`)}>
      <header className="rcard-head">
        <h4>
          <Rich as="span" text={r.title} />
        </h4>
        {r.verified === 'unverified' && <span className="pill pill-warn">unverified</span>}
      </header>
      {r.kind === 'formula' && (
        <>
          {r.condition && (
            <div className="condition">
              When: <Rich as="span" text={r.condition} />
            </div>
          )}
          <Hidden hide={hide}>
            <MathBlock tex={r.latex} />
          </Hidden>
          {r.where?.length ? (
            <ul className="where">
              {r.where.map((w) => (
                <li key={w.symbol}>
                  <Rich as="span" text={`$${w.symbol}$`} /> — {w.meaning}
                  {w.unit && <span className="muted"> ({w.unit})</span>}
                </li>
              ))}
            </ul>
          ) : null}
          {r.note && <Rich text={r.note} className="muted small" />}
        </>
      )}
      {r.kind === 'note' && (
        <Hidden hide={hide}>
          <Rich text={r.body} />
          <MediaImage src={r.image} />
        </Hidden>
      )}
      {r.kind === 'table' && (
        <div className="table-wrap">
          <table className="rtable">
            <thead>
              <tr>
                {r.columns.map((c) => (
                  <th key={c.key}>
                    <Rich as="span" text={c.label} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.rows.map((row, i) => (
                <tr key={i}>
                  {r.columns.map((c) => (
                    <td key={c.key}>
                      {c.key === r.keyColumn ? (
                        <Rich as="span" text={row[c.key]} />
                      ) : (
                        <Hidden hide={hide} className="cell">
                          <Rich as="span" text={row[c.key]} />
                        </Hidden>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {r.note && <Rich text={r.note} className="muted small" />}
        </div>
      )}
      {r.kind === 'trend' && (
        <>
          <div className="muted small">Increasing {r.property}</div>
          <Hidden hide={hide}>
            <div className="trend">
              {r.order.map((x, i) => (
                <span key={i} className="trend-item">
                  {i > 0 && <span className="trend-lt">&lt;</span>}
                  <Rich as="span" text={x} />
                </span>
              ))}
            </div>
          </Hidden>
          {r.basis && <Rich text={`**Why:** ${r.basis}`} className="small" />}
          {r.exceptions && <Rich text={`**Exceptions:** ${r.exceptions}`} className="small warn-text" />}
        </>
      )}
    </article>
  )
}

function PracticeTab({ chapter }: { chapter: string }) {
  const nav = useNavigate()
  const data = useLive(`practice:${chapter}`, async () => {
    const [parts, content, galti] = await Promise.all([chapterParts(chapter), loadContent(), db.galti.where('chapter').equals(chapter).filter((g) => g.status === 'active').count()])
    let children = 0
    let bhatthi = 0
    let other = 0
    let questions = 0
    let facts = 0
    const formats = new Map<QuestionFormat, number>()
    const pyq: Record<BankId, number> = { ja: 0, jm: 0 }
    const add = (f: QuestionFormat, n: number) => formats.set(f, (formats.get(f) ?? 0) + n)
    for (const { pack, d } of parts) {
      if (pack === FAMILY_PACK) bhatthi += d.ids.length
      else if (isDrillPack(pack)) children += d.ids.length
      else {
        questions += d.ids.length
        other += d.bank.filter((b) => !b).length
      }
      facts += d.facts
      d.format.forEach((f) => add(FORMATS[f], 1))
      for (const [f, n] of Object.entries(d.made)) add(f as QuestionFormat, n)
      for (const b of d.bank) if (b) pyq[BANK_IDS[b - 1]]++
    }
    return { questions, other, bhatthi, parents: content.families.get(chapter) ?? 0, pyq, facts, children, generated: facts + children, galti, formats: [...formats.entries()] }
  })
  const go = (m: string, f?: string) => nav(`/practice?c=${encodeURIComponent(chapter)}&m=${m}${f ? `&f=${f}` : ''}`)
  const proofs = useProofTotals(chapter)
  const ghar = !!proofs?.total && (
    <button type="button" className="card action" onClick={() => nav(`/proofs/${SHELVES[proofs.shelves.findIndex((n) => n > 0)]}/${chapter}`)}>
      <ScrollText size={20} />
      <b>Proof Ghar</b>
      <span className="muted small">{proofs.total} · on paper</span>
    </button>
  )
  if (!data) return <Waiting />
  if (!data.questions && !data.generated && !data.bhatthi && !ghar)
    return (
      <Empty icon={<ListChecks />} title="No questions yet">
        Questions for this chapter arrive with content packs. Tables and trends in "To Remember" also turn into questions automatically.
      </Empty>
    )
  return (
    <div className="practice-start">
      <button type="button" className="card big-action" onClick={() => go('mixed')}>
        <div className="tile tone-accent">
          <Play size={24} />
        </div>
        <div>
          <b>Mixed practice</b>
          <p className="muted small">
            {[`${data.questions} questions`, data.generated && `${data.generated} from To Remember`, data.bhatthi && `${data.bhatthi} from the Bhatthi`].filter(Boolean).join(' + ')}
          </p>
        </div>
      </button>
      <div className="action-grid">
        {BANK_IDS.filter((b) => data.pyq[b]).map((b) => (
          <button key={b} type="button" className="card action" onClick={() => nav(`/pyq/${b}/c/${chapter}`)}>
            <Landmark size={20} />
            <b>{BANKS[b].name} PYQs</b>
            <span className="muted small">{data.pyq[b]} · pick your own</span>
          </button>
        ))}
        <button type="button" className="card action" onClick={() => nav(`/bhatthi/${chapter}`)}>
          <Anvil size={20} />
          <b>Chachu ki Bhatthi</b>
          <span className="muted small">{data.bhatthi ? `${data.bhatthi} questions from ${data.parents} ${data.parents === 1 ? 'PYQ' : 'PYQs'}` : 'Empty: ask Claude about a PYQ'}</span>
        </button>
        <button type="button" className="card action" onClick={() => nav(`/from-remember/${chapter}`)} disabled={!data.generated}>
          <Sparkles size={20} />
          <b>From To Remember</b>
          <span className="muted small">
            {[data.children && `${data.children} ${data.children === 1 ? 'problem' : 'problems'}`, data.facts && `${data.facts} facts`, data.children && 'choose the level'].filter(Boolean).join(' · ') || '0'}
          </span>
        </button>
        {ghar}
        {data.other > 0 && (
          <button type="button" className="card action" onClick={() => go('other')}>
            <Brain size={20} />
            <b>Other questions</b>
            <span className="muted small">{data.other} · not from PYQs</span>
          </button>
        )}
        <button type="button" className="card action" onClick={() => go('mistakes')} disabled={!data.galti}>
          <NotebookPen size={20} />
          <b>Only my mistakes</b>
          <span className="muted small">{data.galti}</span>
        </button>
      </div>
      {data.formats.length > 1 && (
        <>
          <h3 className="section-title small">By format</h3>
          <div className="chip-row wrap">
            {data.formats.map(([f, n]) => (
              <Chip key={f} onClick={() => go('mixed', f)}>
                {FORMAT_LABEL[f]} · {n}
              </Chip>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function NotesTab({ chapter }: { chapter: string }) {
  const nav = useNavigate()
  const notes = useLive(`notes:${chapter}`, () => db.notes.where('chapter').equals(chapter).reverse().sortBy('at'))
  const ink = useLive(`ink:${chapter}`, () => chapterInk(chapter), { heavy: true })
  const [text, setText] = useState('')
  const [hide, setHide] = useState(false)
  const add = async () => {
    if (!text.trim()) return
    await db.notes.add({ uid: newNoteUid(), chapter, text: text.trim(), at: Date.now() })
    setText('')
    toast('Note saved')
  }
  const write = async () => nav(`/ink/${await createInkNote(chapter)}`)
  return (
    <div className="notes">
      <ChapterNotes chapter={chapter} />
      <section className="ink-section">
        <div className="ink-head">
          <h3 className="section-title small">Handwritten points{ink?.length ? ` · ${ink.length}` : ''}</h3>
          <div className="row gap">
            {!!ink?.length && (
              <Button variant={hide ? 'primary' : 'soft'} size="sm" icon={hide ? <EyeOff size={16} /> : <Eye size={16} />} onClick={() => setHide(!hide)}>
                {hide ? 'Self-test on' : 'Self-test'}
              </Button>
            )}
            <Button variant="primary" size="sm" icon={<PenLine size={16} />} onClick={write}>
              Write a point
            </Button>
          </div>
        </div>
        {ink && !ink.length && (
          <button type="button" className="card ink-empty muted" onClick={write}>
            <PenLine size={22} />
            <div>Write points for this chapter by hand — one card per point. They work with a stylus or a finger.</div>
          </button>
        )}
        <div className="ink-list">
          {ink?.map((r, i) => (
            <InkCard key={r.id} row={r} n={i + 1} hide={hide} />
          ))}
        </div>
      </section>

      <h3 className="section-title small">Typed notes</h3>
      <div className="card note-new">
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a note for this chapter… ($x^2$ works for maths)" rows={3} />
        <Button variant="primary" icon={<StickyNote size={18} />} onClick={add} disabled={!text.trim()}>
          Save note
        </Button>
      </div>
      {notes?.map((n) => (
        <div key={n.id} className="card note">
          <Rich text={n.text} />
          <div className="note-foot">
            <span className="muted small">{new Date(n.at).toLocaleString()}</span>
            <button type="button" className="icon-btn" aria-label="Delete note" onClick={() => db.notes.delete(n.id!)}>
              <Trash2 size={16} />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
