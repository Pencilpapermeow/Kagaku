// To Remember: his sir's problems of this chapter, topic by topic, easiest concept first.

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, ChevronDown, Play } from 'lucide-react'
import { useLive } from '../db/live'
import { loadAnswers } from '../engine/answers'
import { drillTopics } from '../engine/drill'
import { BASE_CHAPTERS } from '../content/syllabus'
import { Bar, Button, cx } from '../ui/kit'

export interface DrillTopic {
  topic: string
  total: number
  right: number
}

export function useDrills(chapter: string): DrillTopic[] | undefined {
  return useLive(`drills:${chapter}`, async () => {
    const [topics, { solved }] = await Promise.all([drillTopics(chapter), loadAnswers()])
    return topics.map(({ topic, ids }) => ({ topic, total: ids.length, right: ids.filter((id) => solved.has(id)).length }))
  })
}

/** Sir's own problems (organic, motion), or questions on every concept of the notes. */
export function drillTitle(chapter: string): string {
  if (chapter === 'phy.motion-1d') return 'NKC sir ke sawaal'
  return BASE_CHAPTERS.find((c) => c.id === chapter)?.unit === 'organic' ? 'RA sir ke sawaal' : 'Notes ke sawaal'
}

export function Drills({ chapter, topics }: { chapter: string; topics: DrillTopic[] }) {
  const nav = useNavigate()
  const title = drillTitle(chapter)
  const [open, setOpen] = useState(false)
  const total = topics.reduce((n, t) => n + t.total, 0)
  const right = topics.reduce((n, t) => n + t.right, 0)
  const now = topics.find((t) => t.right < t.total)
  const go = (topic?: string) => nav(`/practice?m=drill&c=${chapter}${topic ? `&t=${encodeURIComponent(topic)}` : ''}`)
  // Around the topic he is at; the rest opens on a tap.
  const at = now ? topics.indexOf(now) : 0
  const shown = open || topics.length <= 6 ? topics : topics.slice(Math.max(0, Math.min(at - 1, topics.length - 5)), Math.max(0, Math.min(at - 1, topics.length - 5)) + 5)
  return (
    <section className="drills" aria-label={title}>
      <h3 className="topic-title">{title} · {total}</h3>
      <div className="card drill-top">
        <div className="drill-now">
          <span className="muted small">{now ? (right ? 'You are at' : 'Start with') : 'All done'}</span>
          <b>{now?.topic ?? 'Every problem is right. Once more?'}</b>
          <Bar value={right} max={total} color="linear-gradient(90deg, var(--accent), var(--cyan))" />
          <span className="muted small">
            {right} of {total} right
          </span>
        </div>
        <Button variant="primary" icon={<Play size={18} />} onClick={() => go()}>
          {right && now ? 'Continue' : now ? 'Start' : 'Again'}
        </Button>
      </div>
      <ol className="drill-list">
        {shown.map((t) => (
          <li key={t.topic}>
            <button type="button" className={cx('drill-row', t === now && 'now')} onClick={() => go(t.topic)}>
              <span className="drill-n">{topics.indexOf(t) + 1}</span>
              <span className="drill-name">{t.topic}</span>
              {t.right === t.total ? <CheckCircle2 size={18} className="ok" aria-label="All right" /> : <span className="muted small">{`${t.right}/${t.total}`}</span>}
            </button>
          </li>
        ))}
      </ol>
      {topics.length > 6 && (
        <Button size="sm" variant="ghost" icon={<ChevronDown size={16} className={cx('family-chev', open && 'open')} />} onClick={() => setOpen(!open)}>
          {open ? 'Show fewer topics' : `All ${topics.length} topics`}
        </Button>
      )}
    </section>
  )
}
