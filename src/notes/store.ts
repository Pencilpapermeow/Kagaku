// His JA notes, kept on the device so they open without internet. They live on the branch `notes` of
// the private repo: index.json and one gzipped HTML page per document (kagaku-content/tools/notes).

import { gunzipSync } from 'fflate'
import { z } from 'zod'
import { db } from '../db/db'
import { getSettings } from '../db/settings'
import { getRaw } from '../content/sync'

export const NOTES_BRANCH = 'notes'

const zNotesIndex = z.object({
  format: z.literal('kagaku-notes'),
  version: z.literal(1),
  docs: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      by: z.string().optional(),
      /** `start`: where this chapter begins in a document that holds several. */
      chapters: z.array(z.object({ id: z.string(), start: z.string().optional() })),
      file: z.string(),
      bytes: z.number(),
      sha256: z.string(),
      /** Links to a part that is in another document: part → document. */
      away: z.record(z.string(), z.string()).optional(),
    }),
  ),
})

export interface NoteDocRow {
  id: string
  title: string
  by?: string
  chapters: { id: string; start?: string }[]
  chapterIds: string[]
  file: string
  bytes: number
  sha256: string
  order: number
  away?: Record<string, string>
  /** The version on this device (sha256); missing: not downloaded yet. */
  have?: string
}

async function access() {
  const { githubRepo, githubToken } = await getSettings()
  if (!githubToken) throw new Error('Add your GitHub token in Settings first.')
  return { githubRepo, githubToken }
}

const HOUR = 3_600_000

/** Fetches the list of documents (small). Quiet callers ask at most every few hours. */
export async function refreshNotesList(force = false): Promise<void> {
  const seen = await db.kv.get('notes-list')
  if (!force && seen && Date.now() - seen.at < 6 * HOUR) return
  const { githubRepo, githubToken } = await access()
  const { docs } = zNotesIndex.parse(await (await getRaw(githubRepo, githubToken, 'index.json', NOTES_BRANCH)).json())
  await db.transaction('rw', [db.noteDocs, db.noteFiles, db.kv], async () => {
    const have = new Map((await db.noteDocs.toArray()).map((d) => [d.id, d.have]))
    const gone = [...have.keys()].filter((id) => !docs.some((d) => d.id === id))
    await db.noteDocs.bulkDelete(gone)
    await db.noteFiles.bulkDelete(gone)
    await db.noteDocs.bulkPut(docs.map((d, order) => ({ ...d, order, chapterIds: d.chapters.map((c) => c.id), have: have.get(d.id) })))
    await db.kv.put({ key: 'notes-list', value: docs.length, at: Date.now() })
  })
}

export async function downloadNote(id: string): Promise<void> {
  const doc = await db.noteDocs.get(id)
  if (!doc || doc.have === doc.sha256) return
  const { githubRepo, githubToken } = await access()
  const gz = new Uint8Array(await (await getRaw(githubRepo, githubToken, doc.file, NOTES_BRANCH)).arrayBuffer())
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', gz))].map((b) => b.toString(16).padStart(2, '0')).join('')
  if (hash !== doc.sha256) {
    // The list on this device is older than the file: take the new list, then try once more.
    await refreshNotesList(true)
    if ((await db.noteDocs.get(id))?.sha256 !== hash) throw new Error('The download was damaged. Try again.')
  }
  await db.transaction('rw', [db.noteDocs, db.noteFiles], async () => {
    await db.noteFiles.put({ id, gz })
    await db.noteDocs.update(id, { have: hash })
  })
}

/** Downloads what is missing or outdated, one after the other. */
export async function downloadAllNotes(onProgress: (done: number, total: number) => void): Promise<void> {
  await refreshNotesList(true)
  const todo = (await db.noteDocs.orderBy('order').toArray()).filter((d) => d.have !== d.sha256)
  for (const [i, d] of todo.entries()) {
    onProgress(i, todo.length)
    await downloadNote(d.id)
  }
  onProgress(todo.length, todo.length)
}

/** The page, ready to show: from the device, downloaded first if needed. */
export async function openNote(id: string): Promise<Uint8Array> {
  if (!(await db.noteDocs.get(id))) await refreshNotesList(true)
  if (!(await db.noteFiles.get(id))) await downloadNote(id)
  const row = await db.noteFiles.get(id)
  if (!row) throw new Error('These notes are not in the list.')
  return unzip(row.gz)
}

/** The browser's own unzipping runs beside the app (and is far faster); older ones use fflate. */
async function unzip(gz: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'function')
    try {
      return new Uint8Array(await new Response(new Blob([gz as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
    } catch {
      // Below.
    }
  return gunzipSync(gz)
}

export interface NotePlace {
  /** The section he was in, and how far down the page. */
  at?: string
  y: number
}

export const placeKey = (id: string) => `note-place:${id}`
