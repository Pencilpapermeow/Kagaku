import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search } from 'lucide-react'
import { db } from '../db/db'
import { useChapters } from '../db/queries'
import { buildSearchIndex, searchIndex, type Hits } from '../engine/search'
import { Rich } from '../ui/content'
import { Empty, TopBar } from '../ui/kit'
import { QuestionSnippet } from './Notebooks'
import { findByTag } from '../ask/tags'
import { savePyqSet } from '../engine/pyq'
import { TagPill } from '../ask/AskCard'

export function SearchPage() {
  const [text, setText] = useState('')
  const q = useDeferredValue(text.trim().toLowerCase())
  const chapters = useChapters()
  const name = useMemo(() => new Map(chapters.map((c) => [c.id, c.name])), [chapters])
  const words = useMemo(() => q.split(/\s+/).filter(Boolean), [q])
  const chapterHits = words.length ? chapters.filter((c) => !c.hidden && words.every((w) => c.name.toLowerCase().includes(w))) : []
  const [hits, setHits] = useState<Hits>({ rem: [], qs: [] })
  const [left, setLeft] = useState<number>()

  useEffect(() => {
    if (!words.length) return
    let alive = true
    const show = async () => {
      const h = await searchIndex(words)
      if (alive) setHits(h)
    }
    void (async () => {
      let shown = 0
      const ready = await buildSearchIndex(
        () => alive,
        (done, total) => {
          if (!alive) return
          setLeft(Math.round((done / total) * 100))
          // First results early, then again now and then while the rest is read.
          if (Date.now() - shown > 700) {
            shown = Date.now()
            void show()
          }
        },
      )
      if (!ready || !alive) return
      await show()
      if (alive) setLeft(100)
    })()
    return () => {
      alive = false
    }
  }, [words])
  // A tag like JM35-042 goes straight to its question.
  const [tagged, setTagged] = useState<{ id: string; label: string; proof: boolean }>()
  useEffect(() => {
    let alive = true
    void findByTag(q).then(async (id) => {
      const proof = !!id && (await db.questions.get(id))?.format === 'proof'
      if (alive) setTagged(id ? { id, label: q.toUpperCase(), proof } : undefined)
    })
    return () => {
      alive = false
    }
  }, [q])
  const remHits = hits.rem
  const qHits = hits.qs

  return (
    <div>
      <TopBar title="Search" back={false} />
      <div className="search-box">
        <Search size={18} />
        <input autoFocus type="search" placeholder="Formulas, questions, chapters, or a tag like JM35-042" value={text} onChange={(e) => setText(e.target.value)} aria-label="Search" />
      </div>
      {!words.length ? (
        <Empty icon={<Search />} title="Search everything">
          Try "isothermal", "parabola focus", "nitrate" or a chapter name.
        </Empty>
      ) : (
        <div className="search-results">
          {tagged && (
            <Link to={tagged.proof ? `/proofs/q/${encodeURIComponent(tagged.id)}` : '/pyq/solve'} className="card result" onClick={() => !tagged.proof && savePyqSet({ title: tagged.label, ids: [tagged.id], at: 0 })}>
              <TagPill qid={tagged.id} />
              <b>Open this question</b>
            </Link>
          )}
          {chapterHits.length > 0 && (
            <section>
              <h2 className="section-title small">Chapters</h2>
              {chapterHits.map((c) => (
                <Link key={c.id} to={`/c/${c.id}`} className="card result">
                  <b>{c.name}</b>
                </Link>
              ))}
            </section>
          )}
          {remHits.length > 0 && (
            <section>
              <h2 className="section-title small">To Remember</h2>
              {remHits.map((r) => (
                <Link key={r.id} to={`/c/${r.chapter}`} className="card result">
                  <span className="muted small">{name.get(r.chapter)}</span>
                  <Rich text={r.title} />
                </Link>
              ))}
            </section>
          )}
          {qHits.length > 0 && (
            <section>
              <h2 className="section-title small">Questions</h2>
              {qHits.map((x) => (
                <Link key={x.id} to={x.format === 'proof' ? `/proofs/q/${encodeURIComponent(x.id)}` : `/c/${x.chapter}?tab=practice`} className="card result">
                  <span className="muted small">{name.get(x.chapter)}</span>
                  <QuestionSnippet q={x} />
                </Link>
              ))}
            </section>
          )}
          {left !== 100 && <p className="muted small pad">Searching…{left ? ` ${left}%` : ''}</p>}
          {left === 100 && !chapterHits.length && !remHits.length && !qHits.length && !tagged && <Empty title="No matches" />}
        </div>
      )}
    </div>
  )
}
