// Proof Ghar, one chapter of one shelf.

import { useMemo, useState } from 'react'
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Bookmark, CheckCircle2, Image as ImageIcon, Plus } from 'lucide-react'
import type { ProofQuestion } from '../../content/schema'
import { useChapter } from '../../db/queries'
import { useLive } from '../../db/live'
import { isShelf, proofList, SHELF, useProofRefs, type ProofRef } from '../../engine/proofs'
import { Rich } from '../../ui/content'
import { Button, Chip, Empty, TopBar, Waiting } from '../../ui/kit'
import { useSaved } from '../pyq/data'
import { AddItem } from './AddItem'

type Filter = 'left' | 'done' | 'nil' | 'proved' | 'saved'
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'left', label: 'Not done yet' },
  { id: 'done', label: 'Done by me' },
  { id: 'nil', label: 'Answer: Nil' },
  { id: 'proved', label: 'Has a proof' },
  { id: 'saved', label: 'Bookmarked' },
]
const PAGE = 30

export function ProofListPage() {
  const { shelf, chapter = '' } = useParams()
  if (!isShelf(shelf)) return <Navigate to="/proofs" replace />
  return <List key={`${shelf}/${chapter}`} shelf={shelf} chapter={chapter} />
}

function List({ shelf, chapter }: { shelf: ProofRef['shelf']; chapter: string }) {
  const nav = useNavigate()
  const name = useChapter(chapter)?.name ?? chapter
  const [params, setParams] = useSearchParams()
  const [shown, setShown] = useState(PAGE)
  const [adding, setAdding] = useState(false)
  const rows = useLive(`proofs:${shelf}/${chapter}`, () => proofList(shelf, chapter), { heavy: true })
  const refs = useProofRefs()
  const saved = useSaved()
  const by = useMemo(() => new Map((refs ?? []).map((r) => [r.id, r])), [refs])
  const f = params.get('f') as Filter | null
  const back = `/proofs?shelf=${shelf}&s=${chapter.split('.')[0]}`
  if (!rows || !refs || !saved)
    return (
      <div>
        <TopBar title={name} back={back} />
        <Waiting rows={6} />
      </div>
    )
  const fits = (q: ProofQuestion) => {
    const r = by.get(q.id)
    return !f || (f === 'left' ? !r?.done : f === 'done' ? !!r?.done : f === 'nil' ? !!r?.nil : f === 'proved' ? !!r?.proved || !!q.proofs?.length : saved.has(q.id))
  }
  const list = rows.filter(fits)
  return (
    <div className="pyq-list-page">
      <TopBar
        title={name}
        sub={`${SHELF[shelf].short} · ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`}
        back={back}
        right={
          <Button size="sm" icon={<Plus size={16} />} onClick={() => setAdding(true)}>
            Add
          </Button>
        }
      />
      <div className="chip-row" aria-label="Filters">
        {FILTERS.map((x) => (
          <Chip
            key={x.id}
            active={f === x.id}
            onClick={() => {
              setShown(PAGE)
              setParams(f === x.id ? {} : { f: x.id }, { replace: true })
            }}
          >
            {x.label}
          </Chip>
        ))}
      </div>
      {!list.length && <Empty title={rows.length ? 'Nothing matches' : 'Nothing here yet'}>{rows.length > 0 && 'Remove the filter to see all.'}</Empty>}
      <ol className="pyq-list">
        {list.slice(0, shown).map((q, i) => {
          const r = by.get(q.id)
          return (
            <li key={q.id}>
              <button type="button" className="card pyq-row" onClick={() => nav(`/proofs/q/${encodeURIComponent(q.id)}`)}>
                <span className="pyq-n">{i + 1}</span>
                <span className="pyq-main">
                  {q.title && <b className="ghar-title">{q.title}</b>}
                  <span className="pyq-stem">
                    <Rich as="span" text={q.stem} />
                  </span>
                  <span className="pyq-meta muted small">
                    {q.source?.label ?? (q.tags.includes('own') ? 'Added by you' : SHELF[shelf].short)}
                    {q.image && <ImageIcon size={14} aria-label="Has a diagram" />}
                    {saved.has(q.id) && <Bookmark size={14} aria-label="Bookmarked" />}
                    {(r?.proved || !!q.proofs?.length) && <span className="pill pill-accent">Proof inside</span>}
                    {r?.nil && <span className="pill">Nil</span>}
                  </span>
                </span>
                {r?.done && <CheckCircle2 size={20} className="good-text" aria-label="Done by you" />}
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
      <AddItem open={adding} onClose={() => setAdding(false)} shelf={shelf} chapter={chapter} />
    </div>
  )
}
