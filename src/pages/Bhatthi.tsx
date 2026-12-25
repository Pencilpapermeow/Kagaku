// Chachu ki Bhatthi: everything the solver ("Chachu") makes from his solved PYQs of one chapter.
// Raw PYQ in, tools out. There is no end to these questions, so he chooses how tough they come.

import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Anvil, Play } from 'lucide-react'
import { useChapter } from '../db/queries'
import { useLive } from '../db/live'
import { setSetting, useSettings } from '../db/settings'
import { Families, useFamilies } from '../ask/Family'
import { loadAnswers } from '../engine/answers'
import { chapterParts } from '../engine/digest'
import { clampLevel, LEVELS, type Level } from '../engine/generate'
import { levelKey } from '../engine/adaptive'
import { Bar, Button, Chip, Empty, TopBar, Waiting } from '../ui/kit'
import { Tough } from '../ui/Tough'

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
          Under a PYQ (or in your thaali) write to Chachu what to forge: "iski Bhatthi banaiye", with your wishes. He asks its concepts from zero, with Bachao, then problems up to Boss level.
        </Empty>
      </div>
    )

  const kind = settings.bhatthiKind
  const ofKind = all.filter((q) => !kind || q.concept === (kind === 'concept'))
  const levels = LEVELS.filter((l) => settings.bhatthiLevels.includes(l))
  const chosen = ofKind.filter((q) => !levels.length || levels.includes(q.level))
  const right = chosen.filter((q) => q.right).length
  const now = clampLevel(settings.practiceLevels?.[`b:${levelKey([cid])}`] ?? 1)
  const start = () => nav(`/practice?m=bhatthi&c=${cid}${levels.length ? `&lv=${levels.join(',')}` : ''}${kind ? `&k=${kind}` : ''}`)
  return (
    <div>
      {bar}
      <section className="card bhatthi" aria-label="Choose the toughness">
        <h3>How tough?</h3>
        <Tough list={ofKind} chosen={levels} onChange={(l) => setSetting('bhatthiLevels', l)} now={now} about={ABOUT} />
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
