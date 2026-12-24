// On an iPad the browser sometimes cuts the app off from its storage. The screen must come back by itself.
import { expect, test, type Page } from '@playwright/test'

const options = ['$1$', '$2$', '$3$', '$4$'].map((text, i) => ({ id: 'ABCD'[i], text }))
const PACK = {
  format: 'kagaku-pack', version: 1, id: 'e2e-storage', title: 'Storage pack', createdAt: '2026-12-24',
  questions: ['one', 'two', 'three'].map((n, i) => ({
    id: `S-${n}`, chapter: 'phy.fluids', format: 'single', stem: `S-${n}: what is $1+1$?`, options, answer: 'B', verified: 'official', tags: ['pyq'],
    source: { exam: 'JEE Main', year: 2020 + i, paper: '1 Feb 2020 Shift 1' },
  })),
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    type Conn = IDBDatabase & { gen?: number }
    const w = window as unknown as { cut: (how: 'throw' | 'silent') => void }
    let gen = 1
    let how: 'throw' | 'silent' = 'throw'
    const dead = (d: Conn) => (d.gen ??= gen) < gen
    w.cut = (h) => {
      how = h
      gen++
    }
    const open = IDBFactory.prototype.open
    IDBFactory.prototype.open = function (...a) {
      const r = open.apply(this, a)
      r.addEventListener('success', () => ((r.result as Conn).gen = gen))
      return r
    }
    const tx = IDBDatabase.prototype.transaction
    IDBDatabase.prototype.transaction = function (this: Conn, ...a) {
      if (dead(this) && how === 'throw') throw new DOMException('Connection to Indexed Database server lost. Please refresh the page', 'UnknownError')
      return tx.apply(this, a)
    }
    for (const C of [IDBObjectStore, IDBIndex])
      for (const m of ['get', 'getAll', 'getAllKeys', 'count', 'openCursor', 'openKeyCursor', 'put', 'add'] as const) {
        const proto = C.prototype as unknown as Record<string, (...a: unknown[]) => unknown>
        const f = proto[m]
        if (f)
          proto[m] = function (this: IDBObjectStore | IDBIndex, ...a: unknown[]) {
            const store = 'objectStore' in this ? this.objectStore : this
            return dead(store.transaction.db) && how === 'silent' ? {} : f.apply(this, a)
          }
      }
  })
  await page.goto('#/update')
  await page.getByPlaceholder(/kagaku-pack/).fill(JSON.stringify(PACK))
  await page.getByRole('button', { name: 'Check pasted pack' }).click()
  await page.getByRole('button', { name: 'Add to Kagaku' }).click()
  await expect(page.getByRole('button', { name: 'Remove Storage pack' })).toBeVisible()
})

const cut = (page: Page, how: 'throw' | 'silent') => page.evaluate((h) => (window as unknown as { cut: (x: string) => void }).cut(h), how)
const goto = (page: Page, hash: string) => page.evaluate((h) => void (location.hash = h), hash)

test('a cut connection: the next screen, a question and its answer still work', async ({ page }) => {
  await cut(page, 'throw')
  await goto(page, '/pyq/jm')
  await page.locator('.chapter-row').click()
  await expect(page.locator('.pyq-row')).toHaveCount(3)
  await page.locator('.pyq-row').first().click()
  await cut(page, 'throw')
  await page.locator('.choice').nth(1).click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(page.locator('.feedback.good')).toBeVisible()
  await page.getByRole('button', { name: 'Close PYQ practice' }).click()
  await expect(page.getByText('1 done')).toBeVisible({ timeout: 12_000 })
})

test('a cut connection while a practice session starts', async ({ page }) => {
  await cut(page, 'throw')
  await goto(page, '/practice?m=mixed&c=phy.fluids')
  await expect(page.locator('.stem-text')).toContainText('what is', { timeout: 12_000 })
})

test('a storage that never answers: found when the app comes back, and connected again', async ({ page }) => {
  await cut(page, 'silent')
  await goto(page, '/pyq/jm')
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(page.locator('.chapter-row')).toHaveCount(1, { timeout: 15_000 })
  await goto(page, '/settings')
  await expect(page.locator('#troubles')).toContainText('did not answer')
})

test('opened right on a question: Close goes Home instead of nowhere', async ({ context }) => {
  const p = await context.newPage()
  await p.goto('#/practice?m=mixed&c=phy.fluids')
  await p.getByRole('button', { name: 'Close practice' }).click()
  await expect(p.locator('.subject-card').first()).toBeVisible()
})
