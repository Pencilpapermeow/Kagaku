// "Ask Claude": he sends a question, a Claude chat in his Kagaku project solves it, and the
// solution appears under the question on every device. docs/ASK_CLAUDE.md tells the whole way.

export interface SolutionMethod {
  name: string
  /** How long it takes him, e.g. "60 s". */
  time?: string
  steps: string[]
  /** A concept or formula beyond the usual route. */
  new?: string
  /** When this method fails. */
  limits?: string
}

/** A solution that he found himself, written up by the solver, with a short remark on it. */
export interface HisSolution {
  name: string
  steps: string[]
  /** An SVG drawing as a data URL (his grid, graph, figure). */
  figure?: string
  remark?: string
}

/** Something taught from zero because he asked for it; for a thaali the part that all its questions share. */
export interface Lesson {
  title: string
  text: string
  figure?: string
}

/** The thaali a question was sent in: several questions, one message. */
export interface ThaaliRef {
  id: string
  /** Its place, from 1. */
  n: number
  of: number
}

export interface ClaudeSolution {
  id: string
  qid: string
  tag?: string
  at: number
  /** Same shape as the question's `answer` (original option ids). */
  answer: unknown
  /** false: Claude's answer differs from the printed key. */
  agrees?: boolean
  uses: string[]
  methods: SolutionMethod[]
  saved?: string
  note?: string
  lesson?: Lesson
  /** Id of the thaali it came in. */
  thaali?: string
  /** Its place there, from 1. */
  place?: number
  /** His own way, kept under the question as "Uttam bachwa ka solution". */
  his?: HisSolution
  /** He asked for more questions: they will come although this one has its family. */
  more?: boolean
}

export interface AskPicture {
  name: string
  ext: string
  data: string
}

/** A concept card made from a solved question: it asks first, the rest opens on a tap. */
export interface FamilyCard {
  title: string
  ask: string
  say: string
  /** The story of why it is true, in Roman Hindi. */
  why: string
  more?: string
  limits?: string
  trap?: string
  /** An SVG drawing (source text). */
  figure?: string
}

/** Everything made from one solved question (the parent): its cards and problems. */
export interface FamilyRow {
  /** The ask this came from. */
  id: string
  /** The parent question. */
  qid: string
  tag?: string
  chapter: string
  at: number
  cards: FamilyCard[]
  /** Its first concept, for the list. */
  title?: string
  /** Per problem, in the order of `problems`: format, level, on a concept or not (`briefOf`). */
  brief?: number[]
  /** Ids of its problems, easiest first; the problems themselves (tag "lv:1" to "lv:4") are in db.questions. */
  problems: string[]
  /** The JEE Advanced PYQ on the same idea, for after the parent. */
  ja?: { qid: string; tag: string }
}

/** One question on its way (or answered). Kept on this device until the answer arrives. */
export interface AskRow {
  id: string
  qid: string
  at: number
  status: 'sending' | 'waiting' | 'done'
  /** Comments still to be posted, in order (pictures first, the question last). */
  outbox: string[]
  thaali?: string
  sentAt?: number
  /** How many times a new chat was called for it. */
  rings: number
  rangAt?: number
  error?: string
  /** Since when its cards are expected; cleared when they arrive. */
  cardsAt?: number
}
