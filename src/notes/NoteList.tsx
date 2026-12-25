// His JA notes: those of one chapter (its Notes tab), and all of them by subject (Notebooks → Notes).

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { BookOpen, CheckCircle2, ChevronDown, Download } from 'lucide-react'
import { db } from '../db/db'
import { useLive } from '../db/live'
import { useChapters } from '../db/queries'
import { setSetting, useSettings } from '../db/settings'
import { SUBJECTS } from '../content/syllabus'
import { Button, Chip, Empty, toast, Waiting } from '../ui/kit'
import { downloadAllNotes, refreshNotesList, type NoteDocRow } from './store'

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
      {docs.map((d) => (
        <NoteCard key={d.id} d={d} chapter={chapter} />
      ))}
      <KeepAll />
    </section>
  )
}

function NoteCard({ d, chapter, back }: { d: NoteDocRow; chapter: string; back?: string }) {
  const start = d.chapters.find((c) => c.id === chapter)?.start
  return (
    <Link className="card ja-note" to={`/note/${d.id}${start ? `?at=${encodeURIComponent(start)}` : ''}`} state={{ chapter, back }}>
      <BookOpen size={20} />
      <span>
        <b>{d.title}</b>
        {d.by && <span className="muted small">{d.by}</span>}
      </span>
      {d.have === d.sha256 ? <CheckCircle2 size={17} className="ok" aria-label="On this device" /> : <span className="muted small">{mb(d.bytes)}</span>}
    </Link>
  )
}

const HERE = '/notebooks?tab=notes'

/** All his notes: subject by subject, chapters in the order of the syllabus. */
export function NotesLibrary() {
  const docs = useLive('ja-notes:all', () => db.noteDocs.orderBy('order').toArray())
  const chapters = useChapters()
  const { githubToken, notesSubject } = useSettings()
  const [failed, setFailed] = useState('')
  useEffect(() => {
    if (githubToken) refreshNotesList(true).then(() => setFailed(''), (e: Error) => setFailed(e.message))
  }, [githubToken])
  const subjects = useMemo(() => {
    const by = new Map<string, NoteDocRow[]>()
    // Notes that cover several chapters stand once, under the first of them.
    for (const d of docs ?? []) by.set(d.chapterIds[0], [...(by.get(d.chapterIds[0]) ?? []), d])
    return SUBJECTS.map((s) => {
      const list = chapters.filter((c) => c.subject === s.id && by.has(c.id)).map((c) => ({ id: c.id, name: c.name, docs: by.get(c.id)! }))
      // Chapters, not pages: GOC alone has a page for every lecture.
      return { ...s, list, count: list.length }
    }).filter((s) => s.count)
  }, [docs, chapters])
  if (!docs) return <Waiting />
  if (!docs.length)
    return githubToken && !failed ? (
      <Waiting />
    ) : (
      <Empty icon={<BookOpen />} title={githubToken ? 'Your JA notes could not be fetched' : 'Your JA notes are waiting'}>
        {githubToken ? failed : 'Add your GitHub token in Settings: they come by themselves, subject by subject.'}
      </Empty>
    )
  const chosen = subjects.some((s) => s.id === notesSubject) ? notesSubject : ''
  return (
    <section className="ja-notes library" aria-label="JA notes">
      <div className="chip-row wrap">
        <Chip active={!chosen} onClick={() => setSetting('notesSubject', '')}>
          All · {subjects.reduce((n, s) => n + s.count, 0)}
        </Chip>
        {subjects.map((s) => (
          <Chip key={s.id} active={chosen === s.id} onClick={() => setSetting('notesSubject', s.id)}>
            {s.name} · {s.count}
          </Chip>
        ))}
      </div>
      {subjects
        .filter((s) => !chosen || s.id === chosen)
        .map((s) => (
          <section key={s.id} aria-label={`${s.name} notes`}>
            <h3 className="section-title small">{s.name}</h3>
            {s.list.map((c) =>
              c.docs.length === 1 ? (
                <NoteCard key={c.id} d={c.docs[0]} chapter={c.id} back={HERE} />
              ) : (
                <details key={c.id} className="note-group">
                  <summary className="card ja-note">
                    <BookOpen size={20} />
                    <span>
                      <b>{c.name}</b>
                      <span className="muted small">{c.docs.length} parts</span>
                    </span>
                    <ChevronDown size={18} className="chev" />
                  </summary>
                  {c.docs.map((d) => (
                    <NoteCard key={d.id} d={d} chapter={c.id} back={HERE} />
                  ))}
                </details>
              ),
            )}
          </section>
        ))}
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
