// "How tough?": one list of the four levels, for the Bhatthi and for the questions of To Remember.

import { Check, TrendingUp } from 'lucide-react'
import { LEVEL_NAME, LEVELS, type Level } from '../engine/generate'
import { cx } from './kit'

export interface ToughItem {
  level: Level
  right: boolean
}

export function Tough({ list, chosen, onChange, now, about }: { list: ToughItem[]; chosen: Level[]; onChange: (l: Level[]) => void; now: Level; about: Record<Level, string> }) {
  const toggle = (l: Level) => onChange(chosen.includes(l) ? chosen.filter((x) => x !== l) : [...chosen, l])
  return (
    <div className="tough-list">
      <button type="button" className={cx('tough', !chosen.length && 'on')} aria-pressed={!chosen.length} onClick={() => onChange([])}>
        <span className="tough-mark">{!chosen.length ? <Check size={16} /> : <TrendingUp size={16} />}</span>
        <span className="tough-name">
          <b>Automatic</b>
          <span className="muted small">Two right in a row: harder. Two wrong: easier. You are at {LEVEL_NAME[now]}.</span>
        </span>
      </button>
      {LEVELS.map((l) => {
        const here = list.filter((q) => q.level === l)
        const right = here.filter((q) => q.right).length
        const on = chosen.includes(l)
        return (
          <button key={l} type="button" className={cx('tough', `tough-${l}`, on && 'on')} aria-pressed={on} disabled={!here.length && !on} onClick={() => toggle(l)}>
            <span className="tough-mark">{on ? <Check size={16} /> : l}</span>
            <span className="tough-name">
              <b>{LEVEL_NAME[l]}</b>
              <span className="muted small">{about[l]}</span>
            </span>
            <span className="tough-count" aria-label={`${right} of ${here.length} right`}>
              {right}/{here.length}
            </span>
          </button>
        )
      })}
    </div>
  )
}
