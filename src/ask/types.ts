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
}

export interface AskPicture {
  name: string
  ext: string
  data: string
}

/** One question on its way (or answered). Kept on this device until the answer arrives. */
export interface AskRow {
  id: string
  qid: string
  at: number
  status: 'sending' | 'waiting' | 'done'
  /** Comments still to be posted, in order (pictures first, the question last). */
  outbox: string[]
  sentAt?: number
  /** How many times a new chat was called for it. */
  rings: number
  rangAt?: number
  error?: string
}
