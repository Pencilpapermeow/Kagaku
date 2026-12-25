// Rows of Proof Ghar (engine/proofs.ts), apart so that the database file needs no screen code.

import type { ProofQuestion } from '../content/schema'

export interface ProofWorkRow {
  id: string
  qid: string
  kind: 'way' | 'answer' | 'done' | 'item'
  at: number
  name?: string
  text?: string
  /** Ids in `proofPhotos`. */
  photos?: string[]
  /** kind 'item' */
  q?: ProofQuestion
}

/** A photo never changes once it is saved; as text, so it travels in backups as it is. */
export interface ProofPhotoRow {
  id: string
  qid: string
  at: number
  data: string
}
