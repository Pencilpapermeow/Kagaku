// The reader: one document of his JA notes, full screen, opening where he left it.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useLiveQuery } from '../db/live'
import { ChevronLeft, List } from 'lucide-react'
import { db } from '../db/db'
import { withStorage } from '../db/health'
import { Button, Empty, Sheet, cx } from '../ui/kit'
import { framePage } from './frame'
import { openNote, placeKey, type NotePlace } from './store'

interface Link {
  id: string
  title: string
}

export function NotePage() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const nav = useNavigate()
  const state = useLocation().state as { chapter?: string; back?: string } | null
  const from = state?.chapter
  const frame = useRef<HTMLIFrameElement>(null)
  const [url, setUrl] = useState<string>()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string>()
  const [links, setLinks] = useState<Link[]>([])
  const [at, setAt] = useState<string>()
  const [list, setList] = useState(false)
  const doc = useLiveQuery(() => db.noteDocs.get(id), [id])
  const start = params.get('at')
  // Not "one step back": links tapped inside the notes are steps of their own.
  const chapter = from ?? doc?.chapterIds[0]
  const back = state?.back ?? (chapter ? `/c/${chapter}?tab=notes` : '/')

  const load = useCallback(() => {
    setError(undefined)
    setUrl(undefined)
    setReady(false)
    setLinks([])
    let made: string | undefined
    let alive = true
    withStorage(() => openNote(id)).then(
      (html) => {
        if (!alive) return
        made = URL.createObjectURL(new Blob(framePage(html), { type: 'text/html;charset=utf-8' }))
        setUrl(made)
      },
      (e: Error) => alive && setError(navigator.onLine ? e.message : 'These notes are not on this device yet. Open them once with internet.'),
    )
    return () => {
      alive = false
      if (made) URL.revokeObjectURL(made)
    }
  }, [id])
  useEffect(load, [load])

  const go = (to: { id?: string; y?: number }) => frame.current?.contentWindow?.postMessage({ kagakuGo: 1, ...to }, '*')

  useEffect(() => {
    const onMessage = async (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.kagakuNote !== 1) return
      if (e.data.type === 'ready') {
        setReady(true)
        setLinks((e.data.links as Link[]).map((l) => ({ id: String(l.id), title: String(l.title) })))
        const place = (await db.kv.get(placeKey(id)))?.value as NotePlace | undefined
        if (start) go({ id: start })
        else if (place) go({ id: place.at, y: place.y })
      } else if (e.data.type === 'away') {
        const part = String(e.data.id)
        const other = (await db.noteDocs.get(id))?.away?.[part]
        if (other) nav(`/note/${other}?at=${encodeURIComponent(part)}`)
      } else if (e.data.type === 'place') {
        const now: NotePlace = { at: typeof e.data.at === 'string' ? e.data.at : undefined, y: Number(e.data.y) || 0 }
        setAt(now.at)
        await db.kv.put({ key: placeKey(id), value: now, at: Date.now() })
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [id, start, nav])

  return (
    <div className="note-reader">
      <header className="note-bar">
        <button type="button" className="icon-btn" aria-label="Back" onClick={() => nav(back, { replace: true })}>
          <ChevronLeft size={22} />
        </button>
        <b className="note-name">{doc?.title ?? 'Notes'}</b>
        <Button size="sm" icon={<List size={17} />} disabled={!links.length} onClick={() => setList(true)}>
          Contents
        </Button>
      </header>
      {error ? (
        <Empty title="Can’t open these notes">
          <p>{error}</p>
          <Button variant="primary" onClick={load}>
            Try again
          </Button>
        </Empty>
      ) : (
        <>
          {!ready && <p className="note-wait muted">{doc && !doc.have ? `Downloading once (${(doc.bytes / 1e6).toFixed(1)} MB). After that it opens without internet.` : 'Opening…'}</p>}
          {url && <iframe ref={frame} className="note-frame" title={doc?.title ?? 'Notes'} src={url} sandbox="allow-scripts" onLoad={() => setReady(true)} />}
        </>
      )}
      <Sheet open={list} onClose={() => setList(false)} title={doc?.title ?? 'Contents'}>
        <ul className="note-links">
          {links.map((l) => (
            <li key={l.id}>
              <button
                type="button"
                className={cx(l.id === at && 'on')}
                onClick={() => {
                  setList(false)
                  setAt(l.id)
                  go({ id: l.id })
                }}
              >
                {l.title}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  )
}
