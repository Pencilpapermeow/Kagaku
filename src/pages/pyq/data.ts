// Live data for the PYQ Bank screens.

import { db } from '../../db/db'
import { keep, useLive } from '../../db/live'
import { BANK_IDS, pyqRefs, pyqSummary, statusFrom, type BankId, type PyqRef, type PyqStatus } from '../../engine/pyq'

export function usePyqRefs(bank: BankId): PyqRef[] | undefined {
  return useLive(`pyq-refs:${bank}`, () => pyqRefs(bank))
}

export function usePyqStatus(): Map<string, PyqStatus> | undefined {
  return useLive('pyq-status', async () => statusFrom(await db.attempts.toArray()))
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
      const [status, ...banks] = await Promise.all([db.attempts.toArray().then(statusFrom), ...BANK_IDS.map(pyqSummary)])
      const out = {} as Record<BankId, PyqTotal>
      BANK_IDS.forEach((b, i) => {
        const { ids, from, to } = banks[i]
        out[b] = { total: ids.length, done: status.size ? ids.filter((id) => status.has(id)).length : 0, from, to }
      })
      return out
    },
    { persist: true },
  )
}

let warmed = false
/** Home calls this once it is on screen, so the first tap on a bank opens at once. */
export async function warmPyqBanks() {
  if (warmed) return
  warmed = true
  for (const b of BANK_IDS) keep(`pyq-refs:${b}`, await pyqRefs(b))
  keep('pyq-status', statusFrom(await db.attempts.toArray()))
}
