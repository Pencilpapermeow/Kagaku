// "Bachao bachao!": the open book of one question. It starts from zero (what every word means and
// why it exists), comes to this question, then goes through its options. What gives the answer away
// is folded, so he can go back and solve it himself.

import { LifeBuoy } from 'lucide-react'
import type { Question } from '../content/schema'
import { hasSolution, MediaImage, NoteHtml, Rich, SolutionBody } from './content'
import { Button, Sheet } from './kit'
import { ClockPill, useStopwatch } from './Stopwatch'

export const hasHelp = (q: Question) => !!q.help?.length

export function BachaoButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="bachao-btn" onClick={onClick}>
      <LifeBuoy size={17} /> Bachao bachao!
    </button>
  )
}

export function BachaoSheet({ q, open, onClose }: { q: Question; open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} wide title="Bachao bachao!">
      <Body q={q} onClose={onClose} />
    </Sheet>
  )
}

function Body({ q, onClose }: { q: Question; onClose: () => void }) {
  const watch = useStopwatch(true)
  return (
    <div className="bachao">
      <div className="bachao-top">
        <span className="muted small">Sawaal ki ghadi ruki hui hai. Aaraam se padhiye.</span>
        <ClockPill watch={watch} label="Padhne ka samay" />
      </div>
      {q.help!.map((h, i) => {
        const inside = (
          <>
            {h.text && <Rich text={h.text} />}
            <NoteHtml src={h.html} className="plain" />
            <MediaImage src={h.image} alt="Chitra" />
          </>
        )
        return h.fold ? (
          <details key={i} className="bachao-part fold">
            <summary>
              <Rich as="span" text={h.title} />
            </summary>
            {inside}
          </details>
        ) : (
          <section key={i} className="bachao-part">
            <h3>
              <Rich as="span" text={h.title} />
            </h3>
            {inside}
          </section>
        )
      })}
      {hasSolution(q) && (
        <details className="bachao-part fold">
          <summary>Poora hal (yahan jawab hai)</summary>
          <SolutionBody q={q} />
        </details>
      )}
      <Button variant="primary" size="lg" block onClick={onClose}>
        Samajh gaya, ab main karunga
      </Button>
    </div>
  )
}
