// Practice → From To Remember: the questions of all topics mixed, at the toughness he chooses, from
// the notes themselves or made from them. (Topic by topic, in order, is the To Remember tab.)

import { useNavigate, useParams } from 'react-router-dom'
import { Play, Sparkles } from 'lucide-react'
import { useChapter } from '../db/queries'
import { useLive } from '../db/live'
import { setSetting, useSettings, type Settings } from '../db/settings'
import { loadAnswers } from '../engine/answers'
import { chapterParts, isDrillPack } from '../engine/digest'
import { clampLevel, LEVEL_NAME, LEVELS, type Level } from '../engine/generate'
import { levelKey } from '../engine/adaptive'
import { Bar, Button, Chip, Empty, TopBar, Waiting } from '../ui/kit'
import { Tough } from '../ui/Tough'

const ABOUT: Record<Level, string> = {
  1: 'The bare idea, one step',
  2: 'The formula in use, or a small trap',
  3: 'Several steps, as in the exam',
  4: 'Several ideas together',
}

export function FromRememberPage() {
  const { chapter: cid = '' } = useParams()
  const nav = useNavigate()
  const ch = useChapter(cid)
  const settings = useSettings()
  const data = useLive(`from-remember:${cid}`, async () => {
    const [parts, { solved }] = await Promise.all([chapterParts(cid), loadAnswers()])
    return {
      list: parts.filter((p) => isDrillPack(p.pack)).flatMap(({ d }) => d.ids.map((id, i) => ({ level: clampLevel(d.level?.[i] ?? 1), made: !!d.concept?.[i], right: solved.has(id) }))),
      facts: parts.reduce((n, p) => n + p.d.facts, 0),
    }
  })
  if (!ch) return <TopBar title="Chapter not found" />
  const bar = <TopBar title="From To Remember" sub={ch.name} back={`/c/${cid}?tab=practice`} />
  if (!data)
    return (
      <div>
        {bar}
        <Waiting />
      </div>
    )
  const factLevel = clampLevel(settings.practiceLevels?.[levelKey([cid])] ?? 1)
  const facts = data.facts > 0 && (
    <button type="button" className="card big-action" onClick={() => nav(`/practice?m=facts&c=${cid}`)}>
      <div className="tile tone-accent">
        <Sparkles size={24} />
      </div>
      <div>
        <b>Quick facts</b>
        <p className="muted small">{data.facts} from the formula cards and tables · Lv {factLevel} {LEVEL_NAME[factLevel]}</p>
      </div>
    </button>
  )
  if (!data.list.length)
    return (
      <div>
        {bar}
        {facts || <Empty title="Nothing here yet">Questions from the notes of this chapter come with its pack.</Empty>}
      </div>
    )

  const notes = data.list.filter((q) => !q.made).length
  const kinds: [Settings['rememberKind'], string][] = [
    ['', `Everything · ${data.list.length}`],
    ['notes', `From the notes · ${notes}`],
    ['made', `Made by Claude · ${data.list.length - notes}`],
  ]
  const kind = notes && notes < data.list.length ? settings.rememberKind : ''
  const ofKind = data.list.filter((q) => !kind || q.made === (kind === 'made'))
  const levels = LEVELS.filter((l) => settings.rememberLevels.includes(l))
  const chosen = ofKind.filter((q) => !levels.length || levels.includes(q.level))
  const right = chosen.filter((q) => q.right).length
  const now = clampLevel(settings.practiceLevels?.[`r:${levelKey([cid])}`] ?? 1)
  return (
    <div>
      {bar}
      <section className="card bhatthi" aria-label="Choose the toughness">
        <h3>How tough?</h3>
        <Tough list={ofKind} chosen={levels} onChange={(l) => setSetting('rememberLevels', l)} now={now} about={ABOUT} />
        {notes > 0 && notes < data.list.length && (
          <div className="chip-row wrap">
            {kinds.map(([id, label]) => (
              <Chip key={id} active={kind === id} onClick={() => setSetting('rememberKind', id)}>
                {label}
              </Chip>
            ))}
          </div>
        )}
        <div className="bhatthi-go">
          <div>
            <Bar value={right} max={chosen.length} color="linear-gradient(90deg, var(--accent), var(--cyan))" />
            <span className="muted small">
              {right} of {chosen.length} right · all topics mixed
            </span>
          </div>
          <Button
            variant="primary"
            size="lg"
            icon={<Play size={18} />}
            disabled={!chosen.length}
            onClick={() => nav(`/practice?m=remember&c=${cid}${levels.length ? `&lv=${levels.join(',')}` : ''}${kind ? `&k=${kind}` : ''}`)}
          >
            Solve {Math.min(settings.practiceSize, chosen.length)}
          </Button>
        </div>
      </section>
      {facts}
    </div>
  )
}
