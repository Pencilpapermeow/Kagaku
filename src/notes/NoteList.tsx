// In a chapter's Notes tab: the JA notes of this chapter, and "keep all notes on this device".

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, CheckCircle2, Download } from 'lucide-react'
import { db } from '../db/db'
import { useLive } from '../db/live'
import { useSettings } from '../db/settings'
import { Button, toast } from '../ui/kit'
import { downloadAllNotes, refreshNotesList } from './store'

const mb = (bytes: number) => `${Math.max(0.1, bytes / 1e6).toFixed(1)} MB`

export function ChapterNotes({ chapter }: { chapter: string }) {
  const docs = useLive(`ja-notes:${chapter}`, async () => (await db.noteDocs.where('chapterIds').equals(chapter).toArray()).sort((a, b) => a.order - b.order))
  const { githubToken } = useSettings()
  useEffect(() => {
    if (githubToken) refreshNotesList().catch(() => {})
  }, [githubToken])
  if (!docs?.length) return null
  return (
    <section className="ja-notes">
      <h3 className="section-title small">JA notes</h3>
      {docs.map((d) => {
        const start = d.chapters.find((c) => c.id === chapter)?.start
        return (
          <Link key={d.id} className="card ja-note" to={`/note/${d.id}${start ? `?at=${encodeURIComponent(start)}` : ''}`} state={{ chapter }}>
            <BookOpen size={20} />
            <span>
              <b>{d.title}</b>
              {d.by && <span className="muted small">{d.by}</span>}
            </span>
            {d.have === d.sha256 ? <CheckCircle2 size={17} className="ok" aria-label="On this device" /> : <span className="muted small">{mb(d.bytes)}</span>}
          </Link>
        )
      })}
      <KeepAll />
    </section>
  )
}

/** One tap: every document on this device, for reading without internet. */
export function KeepAll() {
  const left = useLive('ja-notes-left', async () => (await db.noteDocs.toArray()).filter((d) => d.have !== d.sha256).map((d) => d.bytes))
  const [progress, setProgress] = useState<string>()
  if (!left?.length && !progress) return null
  const go = async () => {
    setProgress('Starting…')
    try {
      await downloadAllNotes((done, total) => setProgress(`${done} of ${total}`))
      toast('All JA notes are on this device')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setProgress(undefined)
    }
  }
  return (
    <Button size="sm" icon={<Download size={16} />} disabled={!!progress} onClick={go}>
      {progress ? `Downloading: ${progress}` : `Keep all JA notes offline (${mb((left ?? []).reduce((a, b) => a + b, 0))})`}
    </Button>
  )
}
