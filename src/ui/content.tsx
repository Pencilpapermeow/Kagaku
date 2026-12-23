// Rendering of content: rich text, images from IndexedDB, question stems.

import { memo, useEffect, useState } from 'react'
import { cleanHtml } from './html'
import { db } from '../db/db'
import { renderMath, renderRich } from './rich'
import { cx } from './kit'
import type { Passage, Question } from '../content/schema'

export const Rich = memo(function Rich({ text, className, as: Tag = 'div' }: { text?: string; className?: string; as?: 'div' | 'span' }) {
  return <Tag className={cx('rich', className)} dangerouslySetInnerHTML={{ __html: renderRich(text) }} />
})

export const MathBlock = memo(function MathBlock({ tex, className }: { tex: string; className?: string }) {
  return <div className={cx('math-block', className)} dangerouslySetInnerHTML={{ __html: renderMath(tex, true) }} />
})

const urlCache = new Map<string, string>()

export async function mediaBlob(ref: string): Promise<Blob | undefined> {
  if (ref.startsWith('media:')) return (await db.media.get(ref.slice(6)))?.blob
  if (ref.startsWith('data:')) return (await fetch(ref)).blob()
  return undefined
}

export function useMediaUrl(ref: string | undefined): string | undefined {
  const [url, setUrl] = useState<string | undefined>(() => (ref ? (ref.startsWith('data:') ? ref : urlCache.get(ref)) : undefined))
  useEffect(() => {
    let alive = true
    if (!ref) return setUrl(undefined)
    if (ref.startsWith('data:')) return setUrl(ref)
    const hit = urlCache.get(ref)
    if (hit) return setUrl(hit)
    mediaBlob(ref).then((b) => {
      if (!b || !alive) return
      const u = URL.createObjectURL(b)
      urlCache.set(ref, u)
      setUrl(u)
    })
    return () => {
      alive = false
    }
  }, [ref])
  return url
}

export function MediaImage({ src, alt = '', className, scale }: { src?: string; alt?: string; className?: string; scale?: number }) {
  const url = useMediaUrl(src)
  if (!src) return null
  return url ? (
    <img
      className={cx('media', className)}
      src={url}
      alt={alt}
      loading="lazy"
      // Crops of his own papers: shown about as big as print (pinch to zoom), never stretched.
      onLoad={scale ? (e) => (e.currentTarget.style.width = `${Math.round(e.currentTarget.naturalWidth * scale)}px`) : undefined}
    />
  ) : (
    <div className={cx('media media-loading', className)} />
  )
}

const htmlCache = new Map<string, string>()

/** A piece of his notes (drawings, a worked solution) from the media store. */
export function NoteHtml({ src, className }: { src?: string; className?: string }) {
  const [html, setHtml] = useState<string | undefined>(() => (src ? htmlCache.get(src) : undefined))
  useEffect(() => {
    let alive = true
    const hit = src ? htmlCache.get(src) : undefined
    setHtml(hit)
    if (!src || hit !== undefined) return
    mediaBlob(src).then(async (b) => {
      if (!b) return
      const clean = cleanHtml(await b.text())
      if (htmlCache.size > 60) htmlCache.clear()
      htmlCache.set(src, clean)
      if (alive) setHtml(clean)
    })
    return () => {
      alive = false
    }
  }, [src])
  if (!src) return null
  return html === undefined ? <div className={cx('nhtml media-loading', className)} /> : <div className={cx('nhtml', className)} dangerouslySetInnerHTML={{ __html: html }} />
}

export const hasSolution = (q: Question) => !!(q.solution || q.solutionImage || q.solutionHtml)

/** The solution that came with the question: text, picture, or a page of his notes. */
export function SolutionBody({ q }: { q: Question }) {
  return (
    <>
      {q.solution && <Rich text={q.solution} />}
      <NoteHtml src={q.solutionHtml} />
      <MediaImage src={q.solutionImage} alt="Solution" />
    </>
  )
}

export function PassageView({ passage }: { passage: Passage }) {
  return (
    <div className="passage">
      <div className="passage-label">{passage.title ?? 'Passage'}</div>
      <Rich text={passage.text} />
      <MediaImage src={passage.image} alt="Passage figure" />
    </div>
  )
}

export function usePassage(id: string | undefined): Passage | undefined {
  const [p, setP] = useState<Passage>()
  useEffect(() => {
    if (!id) return setP(undefined)
    db.passages.get(id).then(setP)
  }, [id])
  return p
}

/** Question text, diagram, assertion/reason. Answer inputs are separate (see answer.tsx). */
export function QuestionStem({ q }: { q: Question }) {
  const passage = usePassage(q.passage)
  return (
    <div className="stem">
      {passage && <PassageView passage={passage} />}
      {q.stem && <Rich text={q.stem} className="stem-text" />}
      {q.format === 'assertion' && (
        <div className="ar">
          <div>
            <b>Assertion (A):</b> <Rich as="span" text={q.assertion} />
          </div>
          <div>
            <b>Reason (R):</b> <Rich as="span" text={q.reason} />
          </div>
        </div>
      )}
      <NoteHtml src={q.askHtml} className="ask" />
      {q.image && (q.tags.includes('paper') ? <MediaImage src={q.image} alt="Question from your paper" className="stem-img stem-paper" scale={0.6} /> : <MediaImage src={q.image} alt="Diagram" className="stem-img" />)}
    </div>
  )
}
