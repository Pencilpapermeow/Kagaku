// Live data for the PYQ Bank screens.

import { db } from '../../db/db'
import { NOT_YET, useLive } from '../../db/live'
import { loadAnswers } from '../../engine/answers'
import { loadContent } from '../../engine/digest'
import { BANK_IDS, pyqRefs, type BankId, type PyqRef, type PyqStatus } from '../../engine/pyq'

export function usePyqRefs(bank: BankId): PyqRef[] | undefined {
  return useLive(`pyq-refs:${bank}`, () => pyqRefs(bank))
}

export function usePyqStatus(): Map<string, PyqStatus> | undefined {
  return useLive('pyq-status', async () => (await loadAnswers()).status)
}

export function useSaved(): Set<string> | undefined {
  return useLive('saved', async () => new Set((await db.bookmarks.toCollection().primaryKeys()) as string[]))
}

export interface PyqTotal {
  total: number
  done: number
  from: number
  to: number
}

export function usePyqTotals(): Record<BankId, PyqTotal> | undefined {
  return useLive(
    'pyq-totals',
    async () => {
      const [{ status }, { complete }] = await Promise.all([loadAnswers(), loadContent()])
      if (!complete) return NOT_YET
      const out = {} as Record<BankId, PyqTotal>
      for (const b of BANK_IDS) {
        const refs = await pyqRefs(b)
        const years = refs.map((r) => r.year)
        out[b] = { total: refs.length, done: refs.filter((r) => status.has(r.id)).length, from: years.reduce((a, y) => Math.min(a, y), Infinity), to: years.reduce((a, y) => Math.max(a, y), -Infinity) }
      }
      return out
    },
    { persist: true },
  )
}
