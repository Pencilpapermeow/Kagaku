// PYQ Bank, question list of one chapter or one year. He picks what he wants: filters,
// a topic/paper group, a single question (tap it), or his own ticked questions.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowDownUp, Bookmark, Check, CheckCircle2, ChevronRight, Image as ImageIcon, ListChecks, Play, SlidersHorizontal, Soup, X, XCircle } from 'lucide-react'
import { SUBJECTS } from '../../content/syllabus'
import { FORMATS, FORMAT_LABEL, type QuestionFormat } from '../../content/schema'
import { useChapters } from '../../db/queries'
import { useLive } from '../../db/live'
import {
  BANKS,
  LEVEL_TAGS,
  examName,
  filterPyqs,
  groupPyqs,
  isOutOfSyllabus,
  keepAtHand,
  loadPyqSet,
  pyqByChapter,
  pyqByYear,
  savePyqSet,
  sortPyqs,
  type BankId,
  type GroupBy,
  type PyqFilter,
  type PyqSort,
  type StatusFilter,
} from '../../engine/pyq'
import { Rich } from '../../ui/content'
import { Bar, Button, Chip, Empty, Sheet, Tabs, TopBar, Waiting, cx, toast } from '../../ui/kit'
import { ThaaliBar } from '../../ask/Thaali'
import { addToThaali, MAX_THAALI } from '../../ask/thaali'
import { usePyqStatus, useSaved } from './data'

const PAGE = 30
const STATUS: { id: StatusFilter; label: string }[] = [
  { id: 'new', label: 'Not attempted' },
  { id: 'wrong', label: 'Got wrong' },
  { id: 'right', label: 'Got right' },
  { id: 'saved', label: 'Bookmarked' },
]
const GROUP_LABEL: Record<GroupBy, string> = { topic: 'Topic-wise', year: 'Year-wise', paper: 'Paper-wise', chapter: 'Chapter-wise' }

export function PyqListPage() {
  const { bank = '', chapter, year } = useParams()
  if (!(bank in BANKS) || (year && !/^\d{4}$/.test(year))) return <Navigate to="/pyq/ja" replace />
  return <QuestionList key={`${bank}/${chapter ?? year}`} bank={bank as BankId} chapter={chapter} year={year ? Number(year) : undefined} />
}

function QuestionList({ bank, chapter, year }: { bank: BankId; chapter?: string; year?: number }) {
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const chapters = useChapters()
  const names = useMemo(() => new Map(chapters.map((c) => [c.id, c.name])), [chapters])
  const rows = useLive(`pyq-rows:${bank}/${chapter ?? year}`, () => (chapter ? pyqByChapter(bank, chapter) : pyqByYear(bank, year!)), { heavy: true })
  const status = usePyqStatus()
  const saved = useSaved()
  const [sheet, setSheet] = useState(false)
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [shown, setShown] = useState(PAGE)

  const groups: GroupBy[] = chapter ? ['topic', 'year'] : ['paper', 'chapter']
  const tab = (groups as string[]).includes(params.get('tab') ?? '') ? (params.get('tab') as GroupBy) : 'all'
  const sort: PyqSort = params.get('o') === 'old' ? 'old' : 'new'
  const query = params.toString()
  const filter = useMemo<PyqFilter>(() => {
    const p = new URLSearchParams(query)
    const by = p.get('gb') as GroupBy | null
    return {
      subject: p.get('s') || undefined,
      years: p.get('y')?.split(',').map(Number),
      formats: p.get('f')?.split(',') as QuestionFormat[] | undefined,
      status: (p.get('st') as StatusFilter) || undefined,
      level: p.get('lv') || undefined,
      syllabus: p.get('syl') === '1',
      group: by ? { by, value: p.get('g') ?? '' } : undefined,
    }
  }, [query])

  const update = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params)
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v)
      else next.delete(k)
    }
    setShown(PAGE)
    setParams(next, { replace: true })
  }

  const sorted = useMemo(() => (rows ? sortPyqs(rows, sort) : undefined), [rows, sort])
  const list = useMemo(() => (sorted && status && saved ? filterPyqs(sorted, filter, status, saved) : undefined), [sorted, filter, status, saved])
  const base = useMemo(() => (sorted && status && saved ? filterPyqs(sorted, { ...filter, group: undefined }, status, saved) : []), [sorted, filter, status, saved])

  // Coming back from solving: show the question he was on.
  const returned = useRef(false)
  useEffect(() => {
    if (!list || returned.current) return
    returned.current = true
    const set = loadPyqSet()
    const i = set ? list.findIndex((q) => q.id === set.ids[set.at]) : -1
    if (i <= 2 || tab !== 'all') return
    setShown(Math.ceil((i + 1) / PAGE) * PAGE)
    setTimeout(() => document.getElementById(`pyq-${list[i].id}`)?.scrollIntoView({ block: 'center' }), 60)
  }, [list, tab])

  const place = chapter ? (names.get(chapter) ?? chapter) : `${examName(bank, year!)} ${year}`
  const label = (by: GroupBy, value: string) => (by === 'chapter' ? (names.get(value) ?? value) : value)
  const title = filter.group ? `${place} · ${label(filter.group.by, filter.group.value)}` : place
  const backTo = `/pyq/${bank}${chapter ? `?s=${chapter.split('.')[0]}` : '?view=year'}`

  if (!rows || !sorted || !list || !status || !saved) 
    return (
      <div>
        <TopBar title={place} back={backTo} />
        <Waiting rows={6} />
      </div>
    )
  if (!rows.length)
    return (
      <div>
        <TopBar title={place} back={backTo} />
        <Empty title="No PYQs here">
          Install the PYQ packs from the <Link to="/update"><b>Update Center</b></Link>.
        </Empty>
      </div>
    )

  const start = (ids: string[], at: number, name = title) => {
    savePyqSet({ title: name, ids, at })
    keepAtHand(rows)
    nav('/pyq/solve')
  }
  const ids = list.map((q) => q.id)
  const firstNew = Math.max(0, ids.findIndex((id) => !status.has(id)))
  const doneHere = ids.filter((id) => status.has(id)).length
  const toggle = (id: string) =>
    setPicked((s) => {
      const next = new Set(s)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const inSheet = (filter.years?.length ? 1 : 0) + (filter.formats?.length ? 1 : 0) + (filter.level ? 1 : 0) + (filter.syllabus ? 1 : 0)

  return (
    <div className="pyq-list-page">
      <TopBar title={place} sub={`${chapter ? `${BANKS[bank].name} PYQs · ` : ''}${rows.length} questions`} back={backTo} />
      <Tabs value={tab as string} onChange={(t) => update({ tab: t === 'all' ? undefined : t })} items={[{ id: 'all', label: 'All PYQs' }, ...groups.map((g) => ({ id: g as string, label: GROUP_LABEL[g] }))]} />

      {!chapter && (
        <div className="chip-row" aria-label="Subject">
          {SUBJECTS.map((s) => (
            <Chip key={s.id} active={filter.subject === s.id} onClick={() => update({ s: filter.subject === s.id ? undefined : s.id })}>
              {s.name}
            </Chip>
          ))}
        </div>
      )}
      <div className="chip-row" aria-label="Filters">
        <Chip active={inSheet > 0} onClick={() => setSheet(true)}>
          <SlidersHorizontal size={15} /> Filters{inSheet ? ` · ${inSheet}` : ''}
        </Chip>
        {filter.group && (
          <Chip active onClick={() => update({ gb: undefined, g: undefined })}>
            {label(filter.group.by, filter.group.value)} <X size={14} aria-label="Clear" />
          </Chip>
        )}
        {STATUS.map((s) => (
          <Chip key={s.id} active={filter.status === s.id} onClick={() => update({ st: filter.status === s.id ? undefined : s.id })}>
            {s.label}
          </Chip>
        ))}
      </div>

      {tab !== 'all' ? (
        <ol className="chapter-list pyq-groups" style={{ ['--tint' as string]: 'var(--accent)' }}>
          {groupPyqs(base, tab, status).map((g) => (
            <li key={g.value}>
              <button type="button" className="chapter-row" onClick={() => update({ tab: undefined, gb: tab, g: g.value })}>
                <span className="chapter-main">
                  <b>{tab === 'year' ? `${examName(bank, Number(g.value))} ${g.value}` : label(tab, g.value)}</b>
                  <Bar value={g.done} max={g.total} />
                </span>
                <span className="count">
                  {g.done}/{g.total}
                </span>
                <ChevronRight size={18} className="muted" />
              </button>
            </li>
          ))}
        </ol>
      ) : (
        <>
          <div className="pyq-bar">
            <b>
              {list.length} question{list.length === 1 ? '' : 's'}
              <span className="muted small"> · {doneHere} done</span>
            </b>
            <span className="row gap">
              <Button size="sm" variant="ghost" icon={<ArrowDownUp size={15} />} onClick={() => update({ o: sort === 'new' ? 'old' : undefined })}>
                {sort === 'new' ? 'New to old' : 'Old to new'}
              </Button>
              <Button
                size="sm"
                variant={picking ? 'primary' : 'soft'}
                icon={<ListChecks size={15} />}
                onClick={() => {
                  setPicking(!picking)
                  setPicked(new Set())
                }}
              >
                {picking ? 'Cancel' : 'Pick'}
              </Button>
            </span>
          </div>
          {!list.length && <Empty title="No questions match">Remove a filter to see more.</Empty>}
          <ol className="pyq-list">
            {list.slice(0, shown).map((q, i) => {
              const st = status.get(q.id)
              const on = picked.has(q.id)
              return (
                <li key={q.id} id={`pyq-${q.id}`}>
                  <button type="button" className={cx('card pyq-row', on && 'on')} aria-pressed={picking ? on : undefined} onClick={() => (picking ? toggle(q.id) : start(ids, i))}>
                    {picking ? <span className={cx('checkbox', on && 'on')}>{on && <Check size={15} />}</span> : <span className="pyq-n">{i + 1}</span>}
                    <span className="pyq-main">
                      <span className="pyq-stem">
                        {q.passage && <b>Passage · </b>}
                        <Rich as="span" text={q.stem} />
                      </span>
                      <span className="pyq-meta muted small">
                        {q.source?.label ?? place}
                        {!chapter && <> · {names.get(q.chapter)}</>}
                        {q.image && <ImageIcon size={14} aria-label="Has a diagram" />}
                        {saved.has(q.id) && <Bookmark size={14} aria-label="Bookmarked" />}
                        {isOutOfSyllabus(q) && <span className="pill">Out of syllabus</span>}
                      </span>
                    </span>
                    {st === 'right' && <CheckCircle2 size={20} className="good-text" aria-label="Got right" />}
                    {st === 'wrong' && <XCircle size={20} className="bad-text" aria-label="Got wrong" />}
                  </button>
                </li>
              )
            })}
          </ol>
          {shown < list.length && (
            <Button block onClick={() => setShown(shown + PAGE)}>
              Show more ({list.length - shown} left)
            </Button>
          )}
          {list.length > 0 && (
            <div className="pyq-start">
              <ThaaliBar inline />
              {picking && picked.size > 0 && (
                <Button
                  block
                  icon={<Soup size={18} />}
                  onClick={async () => {
                    const n = await addToThaali(sorted.filter((q) => picked.has(q.id)).map((q) => ({ qid: q.id })))
                    toast(n < picked.size ? `${n} added. The thaali holds ${MAX_THAALI} questions.` : `${n} in the thaali`)
                    setPicking(false)
                    setPicked(new Set())
                  }}
                >
                  Thaali mein: {picked.size}
                </Button>
              )}
              {picking ? (
                <Button
                  variant="primary"
                  size="lg"
                  block
                  icon={<Play size={18} />}
                  disabled={!picked.size}
                  onClick={() =>
                    start(
                      sorted.filter((q) => picked.has(q.id)).map((q) => q.id),
                      0,
                      `${place} · my pick`,
                    )
                  }
                >
                  {picked.size ? `Practise ${picked.size} picked` : 'Tick the questions you want'}
                </Button>
              ) : (
                <Button variant="primary" size="lg" block icon={<Play size={18} />} onClick={() => start(ids, firstNew)}>
                  {doneHere && doneHere < ids.length ? `Continue from question ${firstNew + 1}` : `Practise these ${ids.length}`}
                </Button>
              )}
            </div>
          )}
        </>
      )}

      <Sheet open={sheet} onClose={() => setSheet(false)} title="Filters">
        <FilterSheet rows={rows} bank={bank} showYears={!!chapter} filter={filter} update={update} count={list.length} onClose={() => setSheet(false)} />
      </Sheet>
    </div>
  )
}

function FilterSheet({
  rows,
  bank,
  showYears,
  filter,
  update,
  count,
  onClose,
}: {
  rows: import('../../db/db').QuestionRow[]
  bank: BankId
  showYears: boolean
  filter: PyqFilter
  update: (c: Record<string, string | undefined>) => void
  count: number
  onClose: () => void
}) {
  const years = useMemo(() => [...new Set(rows.map((q) => q.source!.year!))].sort((a, b) => b - a), [rows])
  const formats = useMemo(() => FORMATS.filter((f) => rows.some((q) => q.format === f)), [rows])
  const chosenYears = filter.years ?? []
  const chosenFormats = filter.formats ?? []
  const flip = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])
  const last = (n: number) => years.filter((y) => y > years[0] - n)
  const same = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x))
  return (
    <div className="pyq-filters">
      <h3 className="section-title small">Question type</h3>
      <div className="chip-row wrap">
        {formats.map((f) => (
          <Chip key={f} active={chosenFormats.includes(f)} onClick={() => update({ f: flip(chosenFormats, f).join(',') })}>
            {FORMAT_LABEL[f]}
          </Chip>
        ))}
      </div>
      {bank === 'jm' && (
        <>
          <h3 className="section-title small">Level</h3>
          <div className="chip-row wrap">
            {LEVEL_TAGS.map((l) => (
              <Chip key={l.tag} active={filter.level === l.tag} onClick={() => update({ lv: filter.level === l.tag ? undefined : l.tag })}>
                {l.label}
              </Chip>
            ))}
            <Chip active={!!filter.syllabus} onClick={() => update({ syl: filter.syllabus ? undefined : '1' })}>
              Hide out of syllabus
            </Chip>
          </div>
        </>
      )}
      {showYears && (
        <>
          <h3 className="section-title small">Years</h3>
          <div className="chip-row wrap">
            {[1, 3, 5, 10].map((n) => (
              <Chip key={n} active={same(chosenYears, last(n))} onClick={() => update({ y: same(chosenYears, last(n)) ? undefined : last(n).join(',') })}>
                {n === 1 ? 'Last year' : `Last ${n} years`}
              </Chip>
            ))}
          </div>
          <div className="chip-row wrap" aria-label="Pick years">
            {years.map((y) => (
              <Chip key={y} active={chosenYears.includes(y)} onClick={() => update({ y: flip(chosenYears, y).join(',') })}>
                {y}
              </Chip>
            ))}
          </div>
        </>
      )}
      <div className="row gap pyq-filter-foot">
        <Button variant="ghost" onClick={() => update({ f: undefined, lv: undefined, syl: undefined, y: undefined })}>
          Clear filters
        </Button>
        <Button variant="primary" onClick={onClose}>
          Show {count} question{count === 1 ? '' : 's'}
        </Button>
      </div>
    </div>
  )
}
