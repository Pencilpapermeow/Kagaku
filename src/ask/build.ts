// Turns a question into the text (and pictures) Claude gets. Always the stored question with its
// original option ids, because practice shuffles options; the solution refers to them as [[A]].

import { db } from '../db/db'
import type { Option, ProofQuestion, Question } from '../content/schema'
import { FORMAT_LABEL } from '../content/schema'
import { BASE_CHAPTERS } from '../content/syllabus'
import { ASSERTION_TEXT, effectiveAnswer, type Response } from '../engine/marking'
import { withFix } from '../engine/session'
import { isLettersOnly, labelAt, NOTA_ID, NOTA_TEXT } from '../engine/variants'
import { mediaBlob } from '../ui/content'
import { tagOf } from './tags'
import type { AskPicture, ClaudeSolution, ThaaliRef } from './types'

/** GitHub allows 65,536 characters per comment; base64 of 45 KB fits. */
const MAX_BYTES = 45_000
/** Photos of his handwriting need more, so they travel in parts. */
export const PHOTO_BYTES = 4 * MAX_BYTES
export const MAX_PHOTOS = 3

export interface AskExtras {
  response?: Response
  timeMs?: number
  /** His own method, or what exactly he is unsure about. */
  note?: string
  /** Photos of his own work on paper. */
  photos?: Blob[]
  thaali?: ThaaliRef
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
  if (q.format === 'proof' && q.title) out.push(`**${q.title}**`)
  if (q.stem) out.push(q.stem)
  if (q.image) out.push('(picture stem)')
  if (q.askHtml) out.push('(with the drawing from his notes)') // the solver's script takes it from the pack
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

/** A drawing (SVG) can't become a bitmap directly in every browser; an <img> can always show it. */
async function pixels(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (!/svg/.test(blob.type)) return createImageBitmap(blob)
  const img = new Image()
  const url = URL.createObjectURL(blob)
  try {
    img.src = url
    await img.decode()
  } finally {
    URL.revokeObjectURL(url)
  }
  return img
}

export async function shrink(blob: Blob, max = MAX_BYTES): Promise<Blob> {
  const bmp = await pixels(blob)
  for (const [side, quality] of [[1600, 0.8], [1400, 0.75], [1100, 0.7], [900, 0.6], [700, 0.5]] as const) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.max(1, Math.round(bmp.width * k))
    c.height = Math.max(1, Math.round(bmp.height * k))
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, c.width, c.height)
    g.drawImage(bmp, 0, 0, c.width, c.height)
    const out = await new Promise<Blob | null>((done) => c.toBlob(done, 'image/jpeg', quality))
    if (out && out.size <= max) return out
  }
  throw new Error('The picture is too big to send.')
}

export function base64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

async function picture(name: string, ref: string): Promise<AskPicture | undefined> {
  let blob = await mediaBlob(ref)
  if (!blob) return undefined
  if (blob.size > MAX_BYTES || /svg/.test(blob.type)) blob = await shrink(blob)
  const ext = /png/.test(blob.type) ? 'png' : /jpe?g/.test(blob.type) ? 'jpg' : /gif/.test(blob.type) ? 'gif' : 'webp'
  return { name, ext, data: base64(new Uint8Array(await blob.arrayBuffer())) }
}

/** His photo, small enough to send and large enough to read. */
async function photo(blob: Blob, i: number): Promise<AskPicture> {
  const small = await shrink(blob, PHOTO_BYTES)
  return { name: `his${i + 1}`, ext: 'jpg', data: base64(new Uint8Array(await small.arrayBuffer())) }
}

const PART = 60_000
/** One comment per picture; a big one goes in numbered parts ("2/3"). */
function pictureComments(id: string, p: AskPicture): string[] {
  const n = Math.ceil(p.data.length / PART)
  return Array.from({ length: n }, (_, i) => `kagaku-pic ${id} ${p.name} ${p.ext}${n > 1 ? ` ${i + 1}/${n}` : ''}\n${p.data.slice(i * PART, (i + 1) * PART)}`)
}

/** What Chachu told him about this question the last time, so that he goes on from there. */
function lastAnswer(s: ClaudeSolution): string {
  const own = [s.lesson && `(lesson) ${s.lesson.title}: ${s.lesson.text}`, s.note, ...s.methods.map((m) => `${m.name}: ${m.steps.join(' / ')}`)]
  return own.filter(Boolean).join('\n').replace(/<!--/g, '').slice(0, 2500)
}

/** Names of the proofs that stand under it already: a new one should take another road. */
async function proofsThere(q: ProofQuestion): Promise<string[]> {
  const [ways, sols] = await Promise.all([db.proofWork.where('qid').equals(q.id).toArray(), db.solutions.where('qid').equals(q.id).toArray()])
  return [...new Set([...(q.proofs ?? []).map((p) => p.name), ...ways.filter((w) => w.kind === 'way').map((w) => `${w.name || 'unnamed'} (his own)`), ...sols.flatMap((s) => s.methods.map((m) => m.name))])].slice(0, 30)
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
  const photos = await Promise.all((extras.photos ?? []).slice(0, MAX_PHOTOS).map(photo))
  pics.push(...photos)

  const chapter = BASE_CHAPTERS.find((c) => c.id === q.chapter) ?? (await db.chapters.get(q.chapter))
  const tag = await tagOf(q.id)
  const answered = hisAnswer(q, shown, extras.response)
  const before = (await db.solutions.where('qid').equals(q.id).sortBy('at')).at(-1)
  const said = before && lastAnswer(before)
  const proofs = q.format === 'proof' ? await proofsThere(q) : []
  const { thaali } = extras
  const lines = [
    thaali && `THAALI ${thaali.id}: question ${thaali.n} of ${thaali.of}. ${thaali.n === 1 ? 'His message and photos here are for all of them.' : 'His message stands with question 1.'}`,
    [tag && `**${tag}**`, q.source?.label, chapter?.name ?? q.chapter, FORMAT_LABEL[q.format]].filter(Boolean).join(' · '),
    '',
    askText(q, passage),
    '',
    q.format === 'proof' && (q.answer ? `Printed answer (check it, it can be wrong): ${q.answer}` : 'No answer is printed for this one.'),
    proofs.length > 0 && `Proofs he already has here: ${proofs.join('; ')}`,
    answered && `He answered: ${answered}`,
    extras.timeMs && extras.timeMs > 3000 && `His time: ${Math.round(extras.timeMs / 1000)} s`,
    photos.length > 0 && `His own work on paper: picture ${photos.map((p) => p.name).join(', ')}`,
    said && `You answered him before on this question:\n${said}\n(end of your earlier answer)`,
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
    cards: false, // only when his message asks for them
    ...(thaali && { g: thaali.id, gn: thaali.n, go: thaali.of }),
    ...(q.bonus || q.format === 'proof' ? {} : { k: hide(effectiveAnswer(q)) }),
    ...(q.format === 'single' && q.accept ? { k2: hide(q.accept) } : {}),
    ...(q.format === 'numerical' && q.tolerance ? { tol: q.tolerance } : {}),
  }
  return [...pics.flatMap((p) => pictureComments(id, p)), `${lines.join('\n')}\n\n<!-- kagaku-ask ${JSON.stringify(marker)} -->`]
}

/** [[A]] in a solution → the letter that option has on his screen now. */
export function withShownLetters(text: string, shown: Question): string {
  return text.replace(/\[\[([^\]]+)\]\]/g, (_, id: string) => {
    if (!('options' in shown) || isLettersOnly(shown)) return `(${id})`
    const i = shown.options.findIndex((o) => o.id === id)
    return i >= 0 ? `(${labelAt(i)})` : `(${id}, not shown now)`
  })
}
