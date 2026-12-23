// Turns a question into the text (and pictures) Claude gets. Always the stored question with its
// original option ids, because practice shuffles options; the solution refers to them as [[A]].

import { db } from '../db/db'
import type { Option, Question } from '../content/schema'
import { FORMAT_LABEL } from '../content/schema'
import { BASE_CHAPTERS } from '../content/syllabus'
import { ASSERTION_TEXT, effectiveAnswer, type Response } from '../engine/marking'
import { withFix } from '../engine/session'
import { isLettersOnly, labelAt, NOTA_ID, NOTA_TEXT } from '../engine/variants'
import { mediaBlob } from '../ui/content'
import { wantsCards } from './family'
import { tagOf } from './tags'
import type { AskPicture } from './types'

/** GitHub allows 65,536 characters per comment; base64 of 45 KB fits. */
const MAX_BYTES = 45_000

export interface AskExtras {
  response?: Response
  timeMs?: number
  /** His own method, or what exactly he is unsure about. */
  note?: string
}

/** The stored question behind what he sees; generated and paper questions only exist as shown. */
export async function originalOf(shown: Question): Promise<Question> {
  const stored = await db.questions.get(shown.id)
  return stored ? (withFix(stored, await db.qmeta.get(shown.id)) as Question) : shown
}

function optionLine(o: Option): string {
  return `[[${o.id}]] ${o.text ?? ''}${o.image ? ` (picture opt${o.id})` : ''}`.trim()
}

export function askText(q: Question, passage?: { text: string; image?: string }): string {
  const out: string[] = []
  if (passage) out.push(`Passage: ${passage.text}${passage.image ? ' (picture passage)' : ''}`, '')
  if (q.stem) out.push(q.stem)
  if (q.image) out.push('(picture stem)')
  switch (q.format) {
    case 'single':
    case 'multiple':
      out.push('', ...(isLettersOnly(q) ? [`Options are in the picture; their ids: ${q.options.map((o) => o.id).join(', ')}`] : q.options.map(optionLine)))
      break
    case 'assertion':
      out.push(`Assertion: ${q.assertion}`, `Reason: ${q.reason}`, '', 'ANSWER is one of these codes:', ...Object.entries(ASSERTION_TEXT).map(([code, text]) => `${code}: ${text}`))
      break
    case 'match':
      out.push('', 'Left:', ...q.left.map(optionLine), 'Right:', ...q.right.map(optionLine))
      break
    case 'ordering':
      out.push('', 'Put in order:', ...q.items.map(optionLine))
  }
  return out.join('\n')
}

/** His answer in the original question's terms. */
export function hisAnswer(q: Question, shown: Question, r: Response | undefined): string | undefined {
  if (!r) return undefined
  if (r.kind === 'number' || r.kind === 'bool') return String(r.value)
  if (r.kind === 'order') return r.ids.join(', ')
  if (r.kind === 'match') return Object.entries(r.pairs).map(([l, rr]) => `${l}-${rr.join('+')}`).join(', ')
  const ids = new Set('options' in q ? q.options.map((o) => o.id) : [])
  const names = r.ids.map((id) => {
    if (ids.has(id)) return `[[${id}]]`
    if (id === NOTA_ID) return `"${NOTA_TEXT}"`
    return ('options' in shown && shown.options.find((o) => o.id === id)?.text) || id
  })
  return names.length ? names.join(', ') : undefined
}

async function shrink(blob: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(blob)
  for (const [side, quality] of [[1400, 0.8], [1100, 0.7], [900, 0.6], [700, 0.5]] as const) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bmp.width * k))
    c.height = Math.max(1, Math.round(bmp.height * k))
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(bmp, 0, 0, c.width, c.height)
    const out = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', quality))
    if (out && out.size <= MAX_BYTES) return out
  }
  throw new Error('The picture is too big to send.')
}

function base64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

async function picture(name: string, ref: string): Promise<AskPicture | undefined> {
  let blob = await mediaBlob(ref)
  if (!blob) return undefined
  if (blob.size > MAX_BYTES) blob = await shrink(blob)
  const ext = /png/.test(blob.type) ? 'png' : /jpe?g/.test(blob.type) ? 'jpg' : /gif/.test(blob.type) ? 'gif' : 'webp'
  return { name, ext, data: base64(new Uint8Array(await blob.arrayBuffer())) }
}

/** Text inside base64, so the solver doesn't see the key before solving. */
const hide = (v: unknown) => base64(new TextEncoder().encode(JSON.stringify(v)))

/** The comments to post for one question: pictures first, the question last. */
export async function buildAsk(id: string, shown: Question, extras: AskExtras = {}): Promise<string[]> {
  const q = await originalOf(shown)
  const passage = q.passage ? await db.passages.get(q.passage) : undefined
  const refs: [string, string | undefined][] = [['passage', passage?.image], ['stem', q.image]]
  const lists = 'options' in q ? [q.options] : q.format === 'match' ? [q.left, q.right] : q.format === 'ordering' ? [q.items] : []
  for (const o of lists.flat()) refs.push([`opt${o.id}`, o.image])
  const pics = (await Promise.all(refs.filter((r): r is [string, string] => !!r[1]).map(([n, r]) => picture(n, r)))).filter((p) => !!p)

  const chapter = BASE_CHAPTERS.find((c) => c.id === q.chapter) ?? (await db.chapters.get(q.chapter))
  const tag = await tagOf(q.id)
  const answered = hisAnswer(q, shown, extras.response)
  const lines = [
    [tag && `**${tag}**`, q.source?.label, chapter?.name ?? q.chapter, FORMAT_LABEL[q.format]].filter(Boolean).join(' · '),
    '',
    askText(q, passage),
    '',
    answered && `He answered: ${answered}`,
    extras.timeMs && extras.timeMs > 3000 && `His time: ${Math.round(extras.timeMs / 1000)} s`,
    extras.note?.trim() && `His note: ${extras.note.trim().slice(0, 2000).replace(/<!--/g, '')}`,
  ].filter((l) => l !== undefined && l !== false && l !== 0)
  const marker = {
    v: 1,
    id,
    qid: q.id,
    tag,
    format: q.format,
    pics: pics.length,
    ch: q.chapter,
    ...((await wantsCards(q.id)) ? {} : { cards: false }),
    ...(q.bonus ? {} : { k: hide(effectiveAnswer(q)) }),
    ...(q.format === 'single' && q.accept ? { k2: hide(q.accept) } : {}),
    ...(q.format === 'numerical' && q.tolerance ? { tol: q.tolerance } : {}),
  }
  return [...pics.map((p) => `kagaku-pic ${id} ${p.name} ${p.ext}\n${p.data}`), `${lines.join('\n')}\n\n<!-- kagaku-ask ${JSON.stringify(marker)} -->`]
}

/** [[A]] in a solution → the letter that option has on his screen now. */
export function withShownLetters(text: string, shown: Question): string {
  return text.replace(/\[\[([^\]]+)\]\]/g, (_, id: string) => {
    if (!('options' in shown) || isLettersOnly(shown)) return `(${id})`
    const i = shown.options.findIndex((o) => o.id === id)
    return i >= 0 ? `(${labelAt(i)})` : `(${id}, not shown now)`
  })
}
