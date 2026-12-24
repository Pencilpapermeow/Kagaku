// To Remember: the "children" of his solved questions. Each card asks first; the rest opens on a
// tap. The problems climb towards the parent, and when all are right the parent comes back.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, ChevronDown, Circle, Eye, Play, Swords, TriangleAlert } from 'lucide-react'
import { db } from '../db/db'
import { useLive } from '../db/live'
import type { Question } from '../content/schema'
import { LEVEL_NAME, levelOf } from '../engine/generate'
import { savePyqSet } from '../engine/pyq'
import { Rich } from '../ui/content'
import { Button, cx } from '../ui/kit'
import { inOrder, nextRivals, solvedNow } from './family'
import { useTag } from './tags'
import type { FamilyCard, FamilyRow } from './types'

interface FamilyData {
  rows: FamilyRow[]
  questions: Map<string, Question>
  solved: Set<string>
  /** Parent → who is still to be beaten (the parent itself, then a JEE Advanced one). */
  rivals: Map<string, { qid: string; tag?: string }[]>
}

export function useFamilies(chapter: string): FamilyData | undefined {
  return useLive(`families:${chapter}`, async () => {
    const rows = (await db.families.where('chapter').equals(chapter).sortBy('at')).reverse()
    const ids = rows.flatMap((r) => [r.qid, ...r.problems])
    const [qs, solved] = await Promise.all([db.questions.bulkGet(ids), solvedNow(rows.flatMap((r) => r.problems))])
    const rivals = new Map(await Promise.all([...new Set(rows.map((r) => r.qid))].map(async (id) => [id, await nextRivals(id)] as const)))
    return { rows, rivals, questions: new Map(qs.filter((q) => !!q).map((q) => [q.id, q as Question])), solved }
  })
}

/** Opens the parent, with the JEE Advanced one right behind it. */
export function openRivals(nav: (to: string) => void, rivals: { qid: string; tag?: string }[]) {
  savePyqSet({ title: rivals.map((r) => r.tag).filter(Boolean).join(' · ') || 'The parent question', ids: rivals.map((r) => r.qid), at: 0 })
  nav('/pyq/solve')
}

export function Families({ data, open: wanted }: { data: FamilyData; open?: string }) {
  // One parent asked twice still is one family.
  const groups = useMemo(() => {
    const m = new Map<string, FamilyRow[]>()
    for (const r of data.rows) m.set(r.qid, [...(m.get(r.qid) ?? []), r])
    return [...m.entries()]
  }, [data])
  return (
    <section className="families" aria-label="From your solved questions">
      <h3 className="topic-title">From your solved questions · {groups.length}</h3>
      {groups.map(([qid, rows]) => (
        <Family key={qid} qid={qid} rows={rows} data={data} startOpen={qid === wanted || groups.length === 1} scroll={qid === wanted} />
      ))}
    </section>
  )
}

function Family({ qid, rows, data, startOpen, scroll }: { qid: string; rows: FamilyRow[]; data: FamilyData; startOpen: boolean; scroll: boolean }) {
  const nav = useNavigate()
  const tag = useTag(qid) ?? rows[0].tag
  const name = tag ?? 'your question'
  const [open, setOpen] = useState(startOpen)
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (scroll) ref.current?.scrollIntoView({ block: 'start' })
  }, [scroll])
  const rivals = data.rivals.get(qid) ?? []
  const all = inOrder(rows.flatMap((r) => r.problems.flatMap((id) => data.questions.get(id) ?? [])))
  const problems = all.map((q) => q.id)
  const right = problems.filter((id) => data.solved.has(id)).length
  // One part for each concept that is asked, then the problems.
  const parts = new Map<string, Question[]>()
  for (const q of all) parts.set(q.topic ?? '', [...(parts.get(q.topic ?? '') ?? []), q])
  const title = rows[0].cards[0]?.title ?? all[0]?.topic
  const ready = problems.length > 0 && right === problems.length
  return (
    <article className="card family" ref={ref}>
      <button type="button" className="family-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="pill tag-pill">{name}</span>
        <Rich as="span" text={title} className="family-title" />
        <span className={cx('family-count', ready && 'ready')} aria-label={`${right} of ${problems.length} problems right`}>
          {right}/{problems.length}
        </span>
        <ChevronDown size={18} className={cx('family-chev', open && 'open')} />
      </button>
      {open && (
        <div className="family-body">
          {rows.flatMap((r) => r.cards.map((c, i) => <ConceptCard key={`${r.id}${i}`} c={c} titled={c !== rows[0].cards[0]} />))}
          {[...parts].map(([concept, qs]) => (
            <div className="family-problems" key={concept}>
              <h4>{concept ? <Rich as="span" text={concept} /> : 'Practice problems'}</h4>
              <ol>
                {qs.map((q) => (
                  <li key={q.id}>
                    {data.solved.has(q.id) ? <CheckCircle2 size={17} className="ok" aria-label="Right" /> : <Circle size={17} aria-label="Not yet" />}
                    <Rich as="span" text={stemOf(q)} />
                    <span className="muted small family-lv">{LEVEL_NAME[levelOf(q) ?? 1]}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
          <div className="row gap wrap">
            {problems.length > 0 && (
              <Button variant={ready ? 'soft' : 'primary'} icon={<Play size={17} />} onClick={() => nav(`/practice?m=family&q=${encodeURIComponent(qid)}&c=${rows[0].chapter}`)}>
                {ready ? 'Practise again' : 'Solve these'}
              </Button>
            )}
            {rivals.map((r, i) => (
              <Button key={r.qid} variant={ready && i === 0 ? 'primary' : 'ghost'} icon={<Swords size={17} />} onClick={() => openRivals(nav, rivals.slice(i))}>
                {ready && i === 0 ? `Now beat ${r.tag ?? name}` : i > 0 ? `Then ${r.tag}` : `Open ${r.tag ?? name}`}
              </Button>
            ))}
          </div>
        </div>
      )}
    </article>
  )
}

const stemOf = (q: Question) => q.stem || (q.format === 'assertion' ? `**A:** ${q.assertion}\n**R:** ${q.reason}` : '')

/** The drawing as an image: an SVG inside <img> can't run anything. */
const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`

/** `titled` false: the family's heading already says it. */
export function ConceptCard({ c, titled }: { c: FamilyCard; titled: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="ccard">
      {titled && (
        <h4>
          <Rich as="span" text={c.title} />
        </h4>
      )}
      <Rich text={c.ask} className="ccard-ask" />
      {!open ? (
        <Button size="sm" icon={<Eye size={16} />} onClick={() => setOpen(true)}>
          Thought it through? Open
        </Button>
      ) : (
        <>
          <Rich text={c.say} className="ccard-say" />
          {c.figure && <img className="ccard-figure" src={svgUrl(c.figure)} alt={`Figure: ${c.title.replace(/\$/g, '')}`} />}
          <Part name="Kyon?" text={c.why} className="ccard-why" />
          <Part name="How far it goes" text={c.more} />
          <Part name="Where it fails" text={c.limits} />
          <Part name={<><TriangleAlert size={15} /> Trap</>} text={c.trap} className="ccard-trap" />
        </>
      )}
    </div>
  )
}

function Part({ name, text, className }: { name: ReactNode; text?: string; className?: string }) {
  if (!text) return null
  return (
    <div className={cx('ccard-part', className)}>
      <b>{name}</b>
      <Rich text={text} />
    </div>
  )
}
