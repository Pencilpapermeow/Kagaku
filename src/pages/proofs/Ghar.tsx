// Proof Ghar, the front door: three shelves, and the chapters of the open one.

import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { CheckCircle2, ChevronRight, Medal, Plus, ScrollText, Sigma } from 'lucide-react'
import { SUBJECTS, type SubjectId } from '../../content/syllabus'
import { SHELVES, type Shelf } from '../../content/schema'
import { useVisibleChapters } from '../../db/queries'
import { isShelf, SHELF, useProofRefs } from '../../engine/proofs'
import { Bar, Button, Empty, Tabs, TopBar, Waiting, cx } from '../../ui/kit'
import { SUBJECT_COLOR } from '../Home'
import { AddItem } from './AddItem'

const ICON: Record<Shelf, typeof Sigma> = { ja: ScrollText, olympiad: Medal, theorem: Sigma }

export function ProofGharPage() {
  const refs = useProofRefs()
  const chapters = useVisibleChapters()
  const [params, setParams] = useSearchParams()
  const [adding, setAdding] = useState(false)
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    next.set(k, v)
    setParams(next, { replace: true })
  }
  const wanted = params.get('shelf') ?? undefined
  const shelf: Shelf = isShelf(wanted) ? wanted : 'ja'
  const ShelfIcon = ICON[shelf]
  const here = useMemo(() => refs?.filter((r) => r.shelf === shelf) ?? [], [refs, shelf])
  const per = useMemo(() => {
    const m = new Map<string, { total: number; done: number; nil: number }>()
    for (const r of here) {
      let c = m.get(r.chapter)
      if (!c) m.set(r.chapter, (c = { total: 0, done: 0, nil: 0 }))
      c.total++
      if (r.done) c.done++
      if (r.nil) c.nil++
    }
    return m
  }, [here])
  // The subject he chose; else the first one that has something.
  const filled = SUBJECTS.filter((s) => here.some((r) => r.chapter.startsWith(`${s.id}.`)))
  const s = params.get('s')
  const sid = (SUBJECTS.find((x) => x.id === s) ?? filled[0] ?? SUBJECTS[0]).id as SubjectId
  const list = chapters.filter((c) => c.subject === sid && per.has(c.id))

  return (
    <div className="ghar" style={{ ['--tint' as string]: SUBJECT_COLOR[sid] }}>
      <TopBar
        title="Proof Ghar"
        sub="Worked out on paper. Nothing is checked, nothing stops you."
        back="/"
        right={
          <Button variant="primary" size="sm" icon={<Plus size={16} />} onClick={() => setAdding(true)}>
            Add
          </Button>
        }
      />
      <div className="ghar-shelves" role="group" aria-label="Shelves">
        {SHELVES.map((x) => {
          const Icon = ICON[x]
          const mine = refs?.filter((r) => r.shelf === x)
          return (
            <button key={x} type="button" className={cx('card ghar-shelf', shelf === x && 'on')} aria-pressed={shelf === x} onClick={() => set('shelf', x)}>
              <Icon size={22} />
              <b>{SHELF[x].name}</b>
              <span className="muted small">{SHELF[x].about}</span>
              <span className="count">{mine ? (mine.length ? `${mine.filter((r) => r.done).length}/${mine.length}` : 'Empty') : '…'}</span>
            </button>
          )
        })}
      </div>
      {!refs ? (
        <Waiting rows={5} />
      ) : !here.length ? (
        <Empty icon={<ShelfIcon />} title={`${SHELF[shelf].short}: nothing here yet`}>
          <p>{SHELF[shelf].empty}</p>
          {shelf === 'ja' ? (
            <Link to="/update">
              <b>Open the Update Center</b>
            </Link>
          ) : (
            <Button icon={<Plus size={17} />} onClick={() => setAdding(true)}>
              {shelf === 'theorem' ? 'Add a formula or theorem' : 'Add a problem'}
            </Button>
          )}
        </Empty>
      ) : (
        <>
          <Tabs value={sid} onChange={(v) => set('s', v)} items={SUBJECTS.map((x) => ({ id: x.id, label: x.name }))} className="tabs-subject" />
          {!list.length && <p className="muted pad">Nothing in this subject yet.</p>}
          <ol className="chapter-list">
            {list.map((c) => {
              const n = per.get(c.id)!
              return (
                <li key={c.id}>
                  <Link to={`/proofs/${shelf}/${c.id}`} className="chapter-row">
                    <span className="chapter-n">{c.no ?? '–'}</span>
                    <span className="chapter-main">
                      <b>{c.name}</b>
                      <span className="muted small">{n.nil ? `${n.nil} without an answer yet` : 'Every one has an answer or a proof'}</span>
                      <Bar value={n.done} max={n.total} />
                    </span>
                    <span className="count">
                      {n.done}/{n.total}
                    </span>
                    {n.done === n.total ? <CheckCircle2 size={18} className="good-text" /> : <ChevronRight size={18} className="muted" />}
                  </Link>
                </li>
              )
            })}
          </ol>
        </>
      )}
      <AddItem open={adding} onClose={() => setAdding(false)} shelf={shelf} />
    </div>
  )
}
