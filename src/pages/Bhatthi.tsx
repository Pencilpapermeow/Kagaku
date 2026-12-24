// Chachu ki Bhatthi: everything the solver ("Chachu") makes from his solved PYQs of one chapter.
// Raw PYQ in, tools out. There is no end to these questions, so he chooses how tough they come.

import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Anvil, Check, Play, TrendingUp } from 'lucide-react'
import { useChapter } from '../db/queries'
import { useLive } from '../db/live'
import { setSetting, useSettings } from '../db/settings'
import { Families, useFamilies } from '../ask/Family'
import { loadAnswers } from '../engine/answers'
import { chapterParts } from '../engine/digest'
import { clampLevel, LEVEL_NAME, LEVELS, type Level } from '../engine/generate'
import { levelKey } from '../engine/adaptive'
import { Bar, Button, Chip, Empty, TopBar, Waiting, cx } from '../ui/kit'

const ABOUT: Record<Level, string> = {
  1: 'The bare idea, one step',
  2: 'A trap, or the idea turned round',
  3: 'Real JEE Advanced, several steps',
  4: 'Harder than the PYQ itself',
}
const KINDS = [
  ['', 'Everything'],
  ['concept', 'Concepts'],
  ['problem', 'Problems'],
] as const

export function BhatthiPage() {
  const { chapter: cid = '' } = useParams()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const ch = useChapter(cid)
  const settings = useSettings()
  const families = useFamilies(cid)
  const all = useLive(`bhatthi:${cid}`, async () => {
    const [parts, { solved }] = await Promise.all([chapterParts(cid), loadAnswers()])
    const d = parts.find((p) => p.pack === 'family')?.d
    return d ? d.ids.map((id, i) => ({ level: clampLevel(d.level?.[i] ?? 1), concept: !!d.concept?.[i], right: solved.has(id) })) : []
  })
  if (!ch) return <TopBar title="Chapter not found" />
  const bar = <TopBar title="Chachu ki Bhatthi" sub={ch.name} back={`/c/${cid}?tab=practice`} />
  if (!all || !families)
    return (
      <div>
        {bar}
        <Waiting />
      </div>
    )
  if (!all.length && !families.rows.length)
    return (
      <div>
        {bar}
        <Empty icon={<Anvil />} title="The forge is cold">
          Solve a PYQ of this chapter and tap "Ask Claude". Chachu solves it, then forges questions from it: first on the concepts it stands on, then problems up to Boss level.
        </Empty>
      </div>
    )

  const kind = settings.bhatthiKind
  const ofKind = all.filter((q) => !kind || q.concept === (kind === 'concept'))
  const levels = LEVELS.filter((l) => settings.bhatthiLevels.includes(l))
  const toggle = (l: Level) => setSetting('bhatthiLevels', levels.includes(l) ? levels.filter((x) => x !== l) : [...levels, l])
  const chosen = ofKind.filter((q) => !levels.length || levels.includes(q.level))
  const right = chosen.filter((q) => q.right).length
  const now = clampLevel(settings.practiceLevels?.[`b:${levelKey([cid])}`] ?? 1)
  const start = () => nav(`/practice?m=bhatthi&c=${cid}${levels.length ? `&lv=${levels.join(',')}` : ''}${kind ? `&k=${kind}` : ''}`)
  return (
    <div>
      {bar}
      <section className="card bhatthi" aria-label="Choose the toughness">
        <h3>How tough?</h3>
        <div className="tough-list">
          <button type="button" className={cx('tough', !levels.length && 'on')} aria-pressed={!levels.length} onClick={() => setSetting('bhatthiLevels', [])}>
            <span className="tough-mark">{!levels.length ? <Check size={16} /> : <TrendingUp size={16} />}</span>
            <span className="tough-name">
              <b>Automatic</b>
              <span className="muted small">Two right in a row: harder. Two wrong: easier. You are at {LEVEL_NAME[now]}.</span>
            </span>
          </button>
          {LEVELS.map((l) => {
            const list = ofKind.filter((q) => q.level === l)
            const on = levels.includes(l)
            return (
              <button key={l} type="button" className={cx('tough', `tough-${l}`, on && 'on')} aria-pressed={on} disabled={!list.length && !on} onClick={() => toggle(l)}>
                <span className="tough-mark">{on ? <Check size={16} /> : l}</span>
                <span className="tough-name">
                  <b>{LEVEL_NAME[l]}</b>
                  <span className="muted small">{ABOUT[l]}</span>
                </span>
                <span className="tough-count" aria-label={`${list.filter((q) => q.right).length} of ${list.length} right`}>
                  {list.filter((q) => q.right).length}/{list.length}
                </span>
              </button>
            )
          })}
        </div>
        <div className="chip-row wrap">
          {KINDS.map(([id, label]) => (
            <Chip key={id} active={kind === id} onClick={() => setSetting('bhatthiKind', id)}>
              {label}
            </Chip>
          ))}
        </div>
        <div className="bhatthi-go">
          <div>
            <Bar value={right} max={chosen.length} color="linear-gradient(90deg, var(--accent), var(--cyan))" />
            <span className="muted small">
              {right} of {chosen.length} right
            </span>
          </div>
          <Button variant="primary" size="lg" icon={<Play size={18} />} disabled={!chosen.length} onClick={start}>
            Solve {Math.min(settings.practiceSize, chosen.length)}
          </Button>
        </div>
      </section>
      {families.rows.length > 0 && <Families data={families} open={params.get('f') ?? undefined} />}
    </div>
  )
}
