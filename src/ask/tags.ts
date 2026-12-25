// Every stored question has a permanent tag: JM35-042 = JEE Main, his chapter 35, question 42.
// JA = JEE Advanced/IIT-JEE, KG = Kagaku drills, PF = Proof Ghar (olympiads, theorems). The list (tags.json) lives in the content repo,
// where numbers are only ever added, so a tag always means the same question. "~id" = a retired tag: the question
// moved to its right chapter and got a new tag there; the old one still finds it.

import { useEffect, useState } from 'react'
import { db } from '../db/db'
import { getRaw } from '../content/sync'
import { getSettings } from '../db/settings'

interface TagFile {
  v: 1
  tags: Record<string, string[]>
}

let book: Map<string, string> | undefined
let loading: Promise<Map<string, string>> | undefined
const listeners = new Set<() => void>()

function read(file: TagFile | undefined): Map<string, string> {
  const m = new Map<string, string>()
  for (const [key, ids] of Object.entries(file?.tags ?? {})) ids.forEach((id, i) => m.set(id, `${key}-${String(i + 1).padStart(3, '0')}`))
  return m
}

async function load(): Promise<Map<string, string>> {
  if (book) return book
  loading ??= db.kv.get('tags').then((row) => (book = read(row?.value as TagFile | undefined)))
  return loading
}

export async function tagOf(qid: string): Promise<string | undefined> {
  return (await load()).get(qid)
}

export function useTag(qid: string | undefined): string | undefined {
  const [, redraw] = useState(0)
  useEffect(() => {
    const l = () => redraw((n) => n + 1)
    listeners.add(l)
    void load().then(l)
    return () => void listeners.delete(l)
  }, [])
  return qid ? book?.get(qid) : undefined
}

/** "jm35-42", "JM 35 042" → the question's id. */
export async function findByTag(text: string): Promise<string | undefined> {
  const m = text.trim().match(/^(jm|ja|kg|pf)\s*-?\s*(\d{1,3})\s*[-\s.]\s*(\d{1,4})$/i)
  if (!m) return undefined
  const tag = `${m[1].toUpperCase()}${m[2].replace(/^0+/, '').padStart(2, '0')}-${m[3].replace(/^0+/, '').padStart(3, '0')}`
  for (const [id, t] of await load()) if (t === tag) return id.replace(/^~/, '')
  return undefined
}

const DAY = 86_400_000

/** Downloads the list when it is missing or a day old. Quiet: tags are a convenience. */
export async function refreshTags(force = false): Promise<void> {
  const { githubRepo, githubToken } = await getSettings()
  if (!githubToken) return
  const row = await db.kv.get('tags')
  if (!force && row && Date.now() - row.at < DAY) return
  const file = (await (await getRaw(githubRepo, githubToken, 'tags.json')).json()) as TagFile
  if (file?.v !== 1 || typeof file.tags !== 'object') return
  await db.kv.put({ key: 'tags', value: file, at: Date.now() })
  book = read(file)
  loading = undefined
  listeners.forEach((l) => l())
}
