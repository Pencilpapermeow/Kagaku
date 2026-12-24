// The clock he sees while solving. It counts only time spent on the question: it stops when the
// answer is checked, while "Bachao bachao!" is open and while the app is in the background.

import { useEffect, useMemo, useState } from 'react'
import { Timer } from 'lucide-react'
import type { Question } from '../content/schema'
import { levelOf } from '../engine/generate'
import { cx } from './kit'

export class Stopwatch {
  private sum = 0
  private at?: number
  start() {
    this.at ??= Date.now()
  }
  stop() {
    if (this.at !== undefined) this.sum += Date.now() - this.at
    this.at = undefined
  }
  reset() {
    this.sum = 0
    if (this.at !== undefined) this.at = Date.now()
  }
  get ms() {
    return this.sum + (this.at === undefined ? 0 : Date.now() - this.at)
  }
}

/** Runs while `on` is true and the app is visible. */
export function useStopwatch(on: boolean): Stopwatch {
  const watch = useMemo(() => new Stopwatch(), [])
  useEffect(() => {
    const set = () => (on && !document.hidden ? watch.start() : watch.stop())
    set()
    document.addEventListener('visibilitychange', set)
    return () => {
      document.removeEventListener('visibilitychange', set)
      watch.stop()
    }
  }, [on, watch])
  return watch
}

export function clock(ms: number): string {
  const s = Math.floor(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const BY_LEVEL = [60, 90, 150, 210]
/** The time its maker gave this question; else what the exam allows: JEE Main 180 min for 75 questions, JEE Advanced 180 min for about 50; else by level. */
export function targetMs(q: Pick<Question, 'tags' | 'source' | 'seconds'>): number {
  if (q.seconds) return q.seconds * 1000
  const exam = q.source?.year ? q.source.exam : undefined
  if (exam === 'JEE Main' || exam === 'AIEEE') return 144_000
  if (exam === 'JEE Advanced' || exam === 'IIT-JEE') return 210_000
  const lv = levelOf(q as Question)
  return (lv ? BY_LEVEL[lv - 1] : 120) * 1000
}

/** The time so far, ticking by itself so the page around it is not drawn every second. */
export function ClockPill({ watch, target, label = 'Time on this question' }: { watch: Stopwatch; target?: number; label?: string }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 500)
    return () => clearInterval(t)
  }, [])
  const ms = watch.ms
  return (
    <div className={cx('clock', !!target && ms > target && 'late')} role="timer" aria-label={label} title={target ? `${label}. Aim: ${clock(target)}` : label}>
      <Timer size={16} />
      <b>{clock(ms)}</b>
      {!!target && <span>/ {clock(target)}</span>}
    </div>
  )
}
