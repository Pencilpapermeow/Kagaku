// PYQ Bank, first screen: one exam, chapter-wise or year-wise.

import { useMemo } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CalendarDays, ChevronRight, Landmark, LayoutList } from 'lucide-react'
import { SUBJECTS, getSubject, type SubjectId } from '../../content/syllabus'
import { useChapters } from '../../db/queries'
import { BANK_IDS, BANKS, examName, type BankId } from '../../engine/pyq'
import { Bar, Chip, Empty, Tabs, TopBar, Waiting } from '../../ui/kit'
import { SUBJECT_COLOR } from '../Home'
import { usePyqRefs, usePyqStatus } from './data'

interface Count {
  total: number
  done: number
  years: Map<number, number>
}

export function PyqPage() {
  const { bank: b = '' } = useParams()
  if (!(b in BANKS)) return <Navigate to="/pyq/ja" replace />
  return <Bank key={b} bank={b as BankId} />
}

function Bank({ bank }: { bank: BankId }) {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'year' ? 'year' : 'chapter'
  const refs = usePyqRefs(bank)
  const status = usePyqStatus()
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v)
    else next.delete(k)
    setParams(next, { replace: true })
  }

  return (
    <div>
      <TopBar title="PYQ Bank" sub={refs ? `${BANKS[bank].name} · ${refs.length} questions` : BANKS[bank].name} back="/" />
      <Tabs value={bank} onChange={(v) => nav(`/pyq/${v}${view === 'year' ? '?view=year' : ''}`, { replace: true })} items={BANK_IDS.map((id) => ({ id, label: BANKS[id].name }))} />
      <div className="seg" role="group" aria-label="Browse by">
        <button type="button" className={view === 'chapter' ? 'on' : ''} aria-pressed={view === 'chapter'} onClick={() => set('view', '')}>
          <LayoutList size={18} /> Chapter-wise
        </button>
        <button type="button" className={view === 'year' ? 'on' : ''} aria-pressed={view === 'year'} onClick={() => set('view', 'year')}>
          <CalendarDays size={18} /> Year-wise
        </button>
      </div>
      {!refs || !status ? (
        <Waiting rows={7} />
      ) : !refs.length ? (
        <Empty icon={<Landmark />} title={`No ${BANKS[bank].name} PYQs on this device`}>
          Open the <Link to="/update"><b>Update Center</b></Link>, tap “Check for new packs” and install the PYQ packs.
        </Empty>
      ) : view === 'chapter' ? (
        <ChapterView bank={bank} refs={refs} status={status} params={params} set={set} />
      ) : (
        <YearView bank={bank} refs={refs} status={status} />
      )}
    </div>
  )
}

type Refs = NonNullable<ReturnType<typeof usePyqRefs>>
type StatusMap = NonNullable<ReturnType<typeof usePyqStatus>>

function ChapterView({ bank, refs, status, params, set }: { bank: BankId; refs: Refs; status: StatusMap; params: URLSearchParams; set: (k: string, v: string) => void }) {
  const chapters = useChapters()
  const s = params.get('s')
  const sid = (SUBJECTS.some((x) => x.id === s) ? s : 'phy') as SubjectId
  const cls = params.get('class') ?? ''
  const left = params.get('left') ?? ''
  const subject = getSubject(sid)
  const u = params.get('unit') ?? ''
  const unit = subject.units.some((x) => x.id === u) ? u : ''
  const { counts, years } = useMemo(() => {
    const counts = new Map<string, Count>()
    const ys = new Set<number>()
    for (const r of refs) {
      ys.add(r.year)
      let c = counts.get(r.chapter)
      if (!c) counts.set(r.chapter, (c = { total: 0, done: 0, years: new Map() }))
      c.total++
      if (status.has(r.id)) c.done++
      c.years.set(r.year, (c.years.get(r.year) ?? 0) + 1)
    }
    return { counts, years: [...ys].sort((a, b) => b - a).slice(0, 2) }
  }, [refs, status])
  const list = chapters.filter((c) => {
    const n = counts.get(c.id)
    if (!n || c.subject !== sid || (unit && c.unit !== unit) || (cls && String(c.cls) !== cls)) return false
    return left === 'new' ? n.done === 0 : left === 'going' ? n.done > 0 && n.done < n.total : left === 'done' ? n.done === n.total : true
  })

  return (
    <div style={{ ['--tint' as string]: SUBJECT_COLOR[sid] }}>
      <Tabs value={sid} onChange={(v) => set('s', v)} items={SUBJECTS.map((x) => ({ id: x.id, label: x.name }))} className="tabs-subject" />
      <div className="filters">
        <div className="chip-row" aria-label="Units">
          <Chip active={!unit} onClick={() => set('unit', '')}>
            All units
          </Chip>
          {subject.units.map((u) => (
            <Chip key={u.id} active={unit === u.id} onClick={() => set('unit', u.id)}>
              {u.name}
            </Chip>
          ))}
        </div>
        <div className="chip-row" aria-label="Class and progress">
          {['11', '12'].map((c) => (
            <Chip key={c} active={cls === c} onClick={() => set('class', cls === c ? '' : c)}>
              Class {c}
            </Chip>
          ))}
          {[
            ['new', 'Not started'],
            ['going', 'In progress'],
            ['done', 'Finished'],
          ].map(([v, label]) => (
            <Chip key={v} active={left === v} onClick={() => set('left', left === v ? '' : v)}>
              {label}
            </Chip>
          ))}
        </div>
      </div>
      {!list.length && <p className="muted pad">No chapters match these filters.</p>}
      <ol className="chapter-list">
        {list.map((c) => {
          const n = counts.get(c.id)!
          return (
            <li key={c.id}>
              <Link to={`/pyq/${bank}/c/${c.id}`} className="chapter-row">
                <span className="chapter-n">{c.no ?? '–'}</span>
                <span className="chapter-main">
                  <b>{c.name}</b>
                  <span className="muted small">{years.map((y) => `${y}: ${n.years.get(y) ?? 0} Qs`).join(' · ')}</span>
                  <Bar value={n.done} max={n.total} />
                </span>
                <span className="chapter-side">
                  <span className="count">
                    {n.done}/{n.total}
                  </span>
                </span>
                <ChevronRight size={18} className="muted" />
              </Link>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

function YearView({ bank, refs, status }: { bank: BankId; refs: Refs; status: StatusMap }) {
  const years = useMemo(() => {
    const m = new Map<number, { total: number; done: number; phy: number; chem: number; math: number }>()
    for (const r of refs) {
      let y = m.get(r.year)
      if (!y) m.set(r.year, (y = { total: 0, done: 0, phy: 0, chem: 0, math: 0 }))
      y.total++
      if (status.has(r.id)) y.done++
      y[r.chapter.split('.')[0] as SubjectId]++
    }
    return [...m.entries()].sort((a, b) => b[0] - a[0])
  }, [refs, status])
  return (
    <ol className="chapter-list" style={{ ['--tint' as string]: 'var(--accent)' }}>
      {years.map(([y, n]) => (
        <li key={y}>
          <Link to={`/pyq/${bank}/y/${y}`} className="chapter-row">
            <span className="chapter-main">
              <b>
                {examName(bank, y)} {y}
              </b>
              <span className="muted small">
                Physics {n.phy} · Chemistry {n.chem} · Maths {n.math}
              </span>
              <Bar value={n.done} max={n.total} />
            </span>
            <span className="chapter-side">
              <span className="count">
                {n.done}/{n.total}
              </span>
            </span>
            <ChevronRight size={18} className="muted" />
          </Link>
        </li>
      ))}
    </ol>
  )
}
