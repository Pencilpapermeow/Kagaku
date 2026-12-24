// Chachu ki Bhatthi: the "children" of his solved questions. Each old card asks first; the rest opens
// on a tap. The questions climb towards the parent, and when all are right the parent comes back.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, ChevronDown, Circle, Eye, Play, Swords, TriangleAlert } from 'lucide-react'
import { db } from '../db/db'
import { useLive } from '../db/live'
import type { Question } from '../content/schema'
import { LEVEL_NAME, levelOf } from '../engine/generate'
import { loadAnswers } from '../engine/answers'
import { savePyqSet } from '../engine/pyq'
import { Rich } from '../ui/content'
import { Button, Waiting, cx } from '../ui/kit'
import { familyProblems, nextRivals } from './family'
import { useTag } from './tags'
import type { FamilyCard, FamilyRow } from './types'

interface FamilyData {
  /** Newest first. */
  rows: FamilyRow[]
  solved: Set<string>
}

/** There can be hundreds of families in a chapter: their questions are read when one is opened. */
export function useFamilies(chapter: string): FamilyData | undefined {
  return useLive(`families:${chapter}`, async () => {
    const [rows, { solved }] = await Promise.all([db.families.where('chapter').equals(chapter).sortBy('at'), loadAnswers()])
    return { rows: rows.reverse(), solved }
  })
}

/** Opens the parent, with the JEE Advanced one right behind it. */
export function openRivals(nav: (to: string) => void, rivals: { qid: string; tag?: string }[]) {
  savePyqSet({ title: rivals.map((r) => r.tag).filter(Boolean).join(' · ') || 'The parent question', ids: rivals.map((r) => r.qid), at: 0 })
  nav('/pyq/solve')
}

const FIRST = 12

export function Families({ data, open: wanted }: { data: FamilyData; open?: string }) {
  // One parent asked twice still is one family.
  const groups = useMemo(() => {
    const m = new Map<string, FamilyRow[]>()
    for (const r of data.rows) m.set(r.qid, [...(m.get(r.qid) ?? []), r])
    return [...m.entries()]
  }, [data])
  const [all, setAll] = useState(false)
  const shown = all ? groups : groups.filter(([qid], i) => i < FIRST || qid === wanted)
  return (
    <section className="families" aria-label="From your solved questions">
      <h3 className="topic-title">From your solved questions · {groups.length}</h3>
      {shown.map(([qid, rows]) => (
        <Family key={qid} qid={qid} rows={rows} solved={data.solved} startOpen={qid === wanted || groups.length === 1} scroll={qid === wanted} />
      ))}
      {shown.length < groups.length && (
        <Button variant="ghost" icon={<ChevronDown size={17} />} onClick={() => setAll(true)}>
          Show all {groups.length}
        </Button>
      )}
    </section>
  )
}

function Family({ qid, rows, solved, startOpen, scroll }: { qid: string; rows: FamilyRow[]; solved: Set<string>; startOpen: boolean; scroll: boolean }) {
  const tag = useTag(qid) ?? rows[0].tag
  const [open, setOpen] = useState(startOpen)
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    if (scroll) ref.current?.scrollIntoView({ block: 'start' })
  }, [scroll])
  const problems = rows.flatMap((r) => r.problems)
  const right = problems.filter((id) => solved.has(id)).length
  const ready = problems.length > 0 && right === problems.length
  return (
    <article className="card family" ref={ref}>
      <button type="button" className="family-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="pill tag-pill">{tag ?? 'your question'}</span>
        <Rich as="span" text={rows[0].title ?? rows[0].cards[0]?.title} className="family-title" />
        <span className={cx('family-count', ready && 'ready')} aria-label={`${right} of ${problems.length} problems right`}>
          {right}/{problems.length}
        </span>
        <ChevronDown size={18} className={cx('family-chev', open && 'open')} />
      </button>
      {open && <FamilyBody qid={qid} rows={rows} solved={solved} name={tag ?? 'your question'} ready={ready} />}
    </article>
  )
}

function FamilyBody({ qid, rows, solved, name, ready }: { qid: string; rows: FamilyRow[]; solved: Set<string>; name: string; ready: boolean }) {
  const nav = useNavigate()
  const data = useLive(`family:${qid}`, async () => {
    const [qs, rivals] = await Promise.all([familyProblems(qid), nextRivals(qid)])
    return { qs, rivals }
  })
  if (!data) return <Waiting rows={2} />
  // One part for each concept that is asked, then the problems.
  const parts = new Map<string, Question[]>()
  for (const q of data.qs) parts.set(q.topic ?? '', [...(parts.get(q.topic ?? '') ?? []), q])
  return (
    <div className="family-body">
      {rows.flatMap((r) => r.cards.map((c, i) => <ConceptCard key={`${r.id}${i}`} c={c} titled={c !== rows[0].cards[0]} />))}
      {[...parts].map(([concept, qs]) => (
        <div className="family-problems" key={concept}>
          <h4>{concept ? <Rich as="span" text={concept} /> : 'Practice problems'}</h4>
          <ol>
            {qs.map((q) => (
              <li key={q.id}>
                {solved.has(q.id) ? <CheckCircle2 size={17} className="ok" aria-label="Right" /> : <Circle size={17} aria-label="Not yet" />}
                <Rich as="span" text={stemOf(q)} />
                <span className="muted small family-lv">{LEVEL_NAME[levelOf(q) ?? 1]}</span>
              </li>
            ))}
          </ol>
        </div>
      ))}
      <div className="row gap wrap">
        {data.qs.length > 0 && (
          <Button variant={ready ? 'soft' : 'primary'} icon={<Play size={17} />} onClick={() => nav(`/practice?m=family&q=${encodeURIComponent(qid)}&c=${rows[0].chapter}`)}>
            {ready ? 'Practise again' : 'Solve these'}
          </Button>
        )}
        {data.rivals.map((r, i) => (
          <Button key={r.qid} variant={ready && i === 0 ? 'primary' : 'ghost'} icon={<Swords size={17} />} onClick={() => openRivals(nav, data.rivals.slice(i))}>
            {ready && i === 0 ? `Now beat ${r.tag ?? name}` : i > 0 ? `Then ${r.tag}` : `Open ${r.tag ?? name}`}
          </Button>
        ))}
      </div>
    </div>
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
