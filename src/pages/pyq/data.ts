// Live data for the PYQ Bank screens.

import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db/db'
import { BANK_IDS, pyqRefs, statusFrom, type BankId, type PyqRef, type PyqStatus } from '../../engine/pyq'

export function usePyqRefs(bank: BankId): PyqRef[] | undefined {
  return useLiveQuery(() => pyqRefs(bank), [bank])
}

export function usePyqStatus(): Map<string, PyqStatus> | undefined {
  return useLiveQuery(async () => statusFrom(await db.attempts.toArray()), [])
}

export function useSaved(): Set<string> | undefined {
  return useLiveQuery(async () => new Set((await db.bookmarks.toCollection().primaryKeys()) as string[]), [])
}

export interface PyqTotal {
  total: number
  done: number
  from: number
  to: number
}

export function usePyqTotals(): Record<BankId, PyqTotal> | undefined {
  const status = usePyqStatus()
  const refs = useLiveQuery(async () => Promise.all(BANK_IDS.map(pyqRefs)), [])
  if (!refs || !status) return undefined
  const out = {} as Record<BankId, PyqTotal>
  BANK_IDS.forEach((b, i) => {
    const t: PyqTotal = { total: 0, done: 0, from: Infinity, to: 0 }
    for (const r of refs[i]) {
      t.total++
      if (status.has(r.id)) t.done++
      if (r.year < t.from) t.from = r.year
      if (r.year > t.to) t.to = r.year
    }
    out[b] = t
  })
  return out
}
