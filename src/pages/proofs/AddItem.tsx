// He adds a problem, a formula or a theorem himself.

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ImagePlus, X } from 'lucide-react'
import { SUBJECTS, type SubjectId } from '../../content/syllabus'
import { SHELVES, type Shelf } from '../../content/schema'
import { useVisibleChapters } from '../../db/queries'
import { saveItem, SHELF } from '../../engine/proofs'
import { Rich } from '../../ui/content'
import { Button, Chip, Field, Sheet, toast } from '../../ui/kit'

export function AddItem({ open, onClose, shelf: at, chapter: from }: { open: boolean; onClose: () => void; shelf: Shelf; chapter?: string }) {
  const nav = useNavigate()
  const chapters = useVisibleChapters()
  const [shelf, setShelf] = useState<Shelf>(at)
  const [subject, setSubject] = useState<SubjectId>('math')
  const [chapter, setChapter] = useState('')
  const [title, setTitle] = useState('')
  const [stem, setStem] = useState('')
  const [answer, setAnswer] = useState('')
  const [label, setLabel] = useState('')
  const [picture, setPicture] = useState<File>()
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open) return
    setShelf(at)
    if (from) {
      setSubject(from.split('.')[0] as SubjectId)
      setChapter(from)
    }
  }, [open, at, from])
  const list = chapters.filter((c) => c.subject === subject)
  const save = async () => {
    setBusy(true)
    try {
      const id = await saveItem({ shelf, chapter, title, stem, answer, label, picture })
      setTitle('')
      setStem('')
      setAnswer('')
      setLabel('')
      setPicture(undefined)
      onClose()
      nav(`/proofs/q/${id}`)
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const theorem = shelf === 'theorem'
  return (
    <Sheet open={open} onClose={onClose} title={theorem ? 'Add a formula or theorem' : 'Add a problem'}>
      <div className="ghar-form">
        <div className="chip-row wrap" aria-label="Shelf">
          {SHELVES.map((x) => (
            <Chip key={x} active={shelf === x} onClick={() => setShelf(x)}>
              {SHELF[x].short}
            </Chip>
          ))}
        </div>
        <div className="chip-row wrap" aria-label="Subject">
          {SUBJECTS.map((x) => (
            <Chip
              key={x.id}
              active={subject === x.id}
              onClick={() => {
                setSubject(x.id)
                setChapter('')
              }}
            >
              {x.name}
            </Chip>
          ))}
        </div>
        <Field label="Chapter">
          <select value={chapter} onChange={(e) => setChapter(e.target.value)}>
            <option value="">Choose a chapter</option>
            {list.map((c) => (
              <option key={c.id} value={c.id}>
                {c.no ? `${c.no}. ` : ''}
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label={theorem ? 'Name' : 'Name (optional)'}>
          <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder={theorem ? 'Lens maker’s formula' : ''} />
        </Field>
        <Field label={theorem ? 'What it says' : 'The problem'} hint="Maths between dollar signs: $\frac{1}{f}$">
          <textarea rows={4} value={stem} onChange={(e) => setStem(e.target.value)} />
        </Field>
        {stem.includes('$') && <Rich text={stem} className="ghar-preview" />}
        {!theorem && (
          <>
            <Field label="Answer (optional)">
              <input value={answer} onChange={(e) => setAnswer(e.target.value)} />
            </Field>
            <Field label="From (optional)">
              <input value={label} maxLength={200} onChange={(e) => setLabel(e.target.value)} placeholder="RMO 2024, Problem 3" />
            </Field>
          </>
        )}
        <div className="row gap wrap">
          <label className="link-btn">
            <ImagePlus size={16} /> {picture ? 'Another picture' : 'Add its picture'}
            <input type="file" accept="image/*" hidden onChange={(e) => setPicture(e.target.files?.[0] ?? undefined)} />
          </label>
          {picture && (
            <button type="button" className="link-btn" onClick={() => setPicture(undefined)}>
              <X size={15} /> {picture.name}
            </button>
          )}
        </div>
        <Button variant="primary" block disabled={busy || !chapter || !stem.trim() || (theorem && !title.trim())} onClick={save}>
          Save
        </Button>
      </div>
    </Sheet>
  )
}
