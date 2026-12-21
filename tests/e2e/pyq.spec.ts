import { expect, test, type Page } from '@playwright/test'

const options = ['$1$', '$2$', '$3$', '$4$'].map((text, i) => ({ id: 'ABCD'[i], text }))
const q = (id: string, chapter: string, year: number, paper: string, topic: string, extra = {}) => ({
  id, chapter, topic, format: 'single', stem: `${id}: what is $1+1$?`, options, answer: 'B', verified: 'official', tags: ['pyq'],
  source: { exam: 'JEE Advanced', year, paper, label: `JEE Advanced ${year} · ${paper}` }, ...extra,
})
const PACK = {
  format: 'kagaku-pack', version: 1, id: 'e2e-pyq', title: 'PYQ pack', createdAt: '2026-12-22',
  questions: [
    q('Q-one', 'phy.fluids', 2024, 'Paper 1', 'Buoyancy', { solution: 'Add them: $1+1=2$.' }),
    q('Q-two', 'phy.fluids', 2023, 'Paper 2', 'Viscosity'),
    q('Q-three', 'phy.fluids', 2020, 'Paper 1', 'Buoyancy'),
    q('Q-four', 'chem.amines', 2024, 'Paper 2', 'Basicity'),
  ],
}

async function load(page: Page) {
  await page.goto('#/update')
  await page.getByPlaceholder(/kagaku-pack/).fill(JSON.stringify(PACK))
  await page.getByRole('button', { name: 'Check pasted pack' }).click()
  await page.getByRole('button', { name: 'Add to Kagaku' }).click()
  await expect(page.getByRole('button', { name: 'Remove PYQ pack' })).toBeVisible()
}
async function noSideScroll(page: Page) {
  const { sw, w } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }))
  expect(sw).toBeLessThanOrEqual(w + 1)
}
test.beforeEach(async ({ page }) => {
  page.on('pageerror', (e) => {
    throw e
  })
})

test('PYQ Bank chapter-wise: list, solve in paper order, solution, progress', async ({ page }) => {
  await load(page)
  await page.goto('')
  await page.getByText('JEE Advanced PYQs').click()
  await page.locator('.chapter-row', { hasText: '2024: 1 Qs' }).click()
  await expect(page.locator('.pyq-row')).toHaveCount(3)
  await expect(page.locator('.pyq-row').first()).toContainText('Q-one')
  await noSideScroll(page)

  await page.getByRole('button', { name: 'Practise these 3' }).click()
  await expect(page.locator('.choice').nth(1)).toContainText('2') // printed order, not shuffled
  await noSideScroll(page)
  await page.locator('.choice').nth(1).click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(page.locator('.feedback.good')).toContainText('Add them')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.locator('.stem-text')).toContainText('Q-two')
  await page.getByRole('button', { name: 'Next question' }).click() // left unattempted
  await expect(page.locator('.stem-text')).toContainText('Q-three')
  await page.locator('.choice').first().click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(page.locator('.feedback.bad .right-answer')).toContainText('B.')
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page.locator('.summary')).toContainText('1/2')
  await page.getByRole('button', { name: 'Back to the list' }).click()

  await expect(page.getByText('2 done')).toBeVisible()
  await page.getByRole('button', { name: 'Not attempted' }).click()
  await expect(page.locator('.pyq-row')).toHaveCount(1)
  await expect(page.locator('.pyq-row')).toContainText('Q-two')
})

test('PYQ Bank year-wise, groups, filters and own pick', async ({ page }) => {
  await load(page)
  await page.goto('#/pyq/ja')
  await page.getByRole('button', { name: 'Year-wise' }).click()
  await page.getByText('JEE Advanced 2024').click()
  await expect(page.locator('.pyq-row')).toHaveCount(2)
  await page.getByRole('tab', { name: 'Paper-wise' }).click()
  await page.locator('.chapter-row', { hasText: 'Paper 2' }).click()
  await expect(page.locator('.pyq-row')).toHaveCount(1)
  await expect(page.locator('.pyq-row')).toContainText('Q-four')

  await page.goto('#/pyq/ja/c/phy.fluids')
  await page.getByRole('tab', { name: 'Topic-wise' }).click()
  await page.locator('.chapter-row', { hasText: 'Buoyancy' }).click()
  await expect(page.locator('.pyq-row')).toHaveCount(2)
  await page.getByRole('button', { name: 'Buoyancy' }).click()
  await page.getByRole('button', { name: 'Filters' }).click()
  await page.getByRole('button', { name: '2020', exact: true }).click()
  await page.getByRole('button', { name: 'Show 1 question' }).click()
  await expect(page.locator('.pyq-row')).toHaveCount(1)

  await page.goto('#/pyq/ja/c/phy.fluids')
  await page.getByRole('button', { name: 'Pick' }).click()
  await page.locator('.pyq-row').nth(0).click()
  await page.locator('.pyq-row').nth(2).click()
  await page.getByRole('button', { name: 'Practise 2 picked' }).click()
  await expect(page.getByRole('button', { name: 'All questions of this set' })).toContainText('1/2')
  await page.getByRole('button', { name: 'Show answer without attempting' }).click()
  await expect(page.locator('.feedback.peek')).toContainText('not counted')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.locator('.stem-text')).toContainText('Q-three')
})

test('Home comes back complete at once, also after a restart; no token outside the database', async ({ page }) => {
  await page.goto('#/settings')
  await page.evaluate(
    () =>
      new Promise<void>((ok) => {
        const r = indexedDB.open('kagaku')
        r.onsuccess = () => {
          const t = r.result.transaction('settings', 'readwrite')
          t.objectStore('settings').put({ key: 'githubToken', value: 'SECRET-TOKEN' })
          t.oncomplete = () => {
            r.result.close()
            ok()
          }
        }
      }),
  )
  await load(page)
  await page.goto('')
  await expect(page.getByText('2020–2024 · 0/4 Qs')).toBeVisible()
  await page.getByText('JEE Advanced PYQs').click()
  await expect(page.locator('.chapter-row').first()).toBeVisible()
  // The very first Home paint after going back must already have its numbers.
  const first = await page.evaluate(
    () =>
      new Promise<string>((ok) => {
        location.hash = '#/'
        const look = () => {
          const h = document.querySelector<HTMLElement>('.home')
          if (h) ok(h.innerText)
          else requestAnimationFrame(look)
        }
        look()
      }),
  )
  expect(first).toContain('PYQ Bank')
  expect(first).toContain('0/4 Qs')
  await page.reload()
  await expect(page.getByText('2020–2024 · 0/4 Qs')).toBeVisible()
  const stored = await page.evaluate(() => JSON.stringify(localStorage))
  expect(stored).toContain('kagaku:last:pyq-totals')
  expect(stored).not.toContain('SECRET-TOKEN')
})

test('search finds questions and says when there is nothing', async ({ page }) => {
  await load(page)
  await page.goto('#/search')
  await page.getByLabel('Search').fill('q-three')
  await expect(page.locator('.result')).toHaveCount(1)
  await page.getByLabel('Search').fill('zzzz')
  await expect(page.getByText('No matches')).toBeVisible()
})
