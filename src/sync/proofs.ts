// Proof Ghar in device sync: one small file per thing he wrote, one per photo.

import { canonicalJson, sha256Hex } from '../content/hash'
import { db } from '../db/db'
import type { ProofPhotoRow, ProofWorkRow } from '../engine/proofTypes'
import type { Kind, LocalItem } from './kinds'

const dec = new TextDecoder()
const fpOf = async (text: string) => (await sha256Hex(text)).slice(0, 32)

interface Row {
  id: string
  qid: string
  at: number
}

/** Ids hold a colon ("ans:ja1978p0-math-001"); a file name shouldn't. */
const fileOf = (id: string) => id.replace(/:/g, '~')
const idOf = (file: string) => file.replace(/~/g, ':')

function rows<T extends Row>(name: 'proofWork' | 'proofPhotos', dir: string, valid: (r: T) => boolean, short?: (r: T) => string): Kind {
  const table = () => db.table<T, string>(name)
  // A photo never changes: its id says everything, so its 200 KB needn't be hashed at every sync.
  const fp = async (r: T) => (short ? short(r) : fpOf(canonicalJson(r)))
  return {
    name,
    dir,
    ext: '.json',
    async list() {
      const out = new Map<string, LocalItem>()
      if (short) for (const id of await table().toCollection().primaryKeys()) out.set(fileOf(id), { fp: short({ id } as T) })
      else for (const r of await table().toArray()) out.set(fileOf(r.id), { fp: await fp(r) })
      return out
    },
    async fingerprint(file) {
      const r = await table().get(idOf(file))
      return r && fp(r)
    },
    async files(file) {
      const r = await table().get(idOf(file))
      return r ? [{ path: `${dir}/${file}.json`, data: canonicalJson(r) }] : []
    },
    async apply(file, main) {
      const r = JSON.parse(dec.decode(main)) as T
      if (r.id !== idOf(file) || typeof r.qid !== 'string' || !valid(r)) throw new Error('not from Proof Ghar')
      await table().put(r)
    },
    async remove(file) {
      await table().delete(idOf(file))
    },
    async resolve(file, main) {
      const here = await table().get(idOf(file))
      if (!here) return 'pull'
      if (canonicalJson(here) === dec.decode(main)) return 'same'
      return ((JSON.parse(dec.decode(main)) as T).at ?? 0) > here.at ? 'pull' : 'push'
    },
  }
}

export const proofWork = rows<ProofWorkRow>('proofWork', 'proofs', (r) => ['way', 'answer', 'done', 'item'].includes(r.kind))
export const proofPhotos = rows<ProofPhotoRow>('proofPhotos', 'proof-photos', (r) => /^data:image\/jpeg;base64,/.test(r.data), (r) => `photo:${r.id}`)
