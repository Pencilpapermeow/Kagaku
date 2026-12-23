import { expect, test } from '@playwright/test'
import { strToU8, zipSync } from 'fflate'

// RA sir ke sawaal: his problems of a chapter live in To Remember, topic by topic, and go on where he left.

const q = (n: number, topic: string, over: object = {}) => ({
  id: `d:goc:synthetic:${n}`,
  chapter: 'chem.goc',
  topic,
  format: 'integer',
  stem: `Problem ${n}: how many dots?`,
  answer: n,
  askHtml: `html/ask${n}.html`,
  solutionHtml: `html/sol${n}.html`,
  tags: ['drill', 'lv:1', `n:000${n}`],
  verified: 'checked',
  source: { label: `Synthetic Q${n}` },
  ...over,
})

test('sir ke sawaal: in order, checked by the app, wrong ones come back', async ({ page }) => {
  const pack = { format: 'kagaku-pack', version: 1, id: 'drill-chem-goc', title: 'Synthetic problems', createdAt: '2026-12-23', questions: [q(2, 'Second topic'), q(1, 'First topic')] }
  const files: Record<string, Uint8Array> = { 'pack.json': strToU8(JSON.stringify(pack)) }
  for (const n of [1, 2]) {
    files[`html/ask${n}.html`] = strToU8(`<div class="row"><svg viewBox="0 0 40 20" width="40"><circle cx="9" cy="9" r="3"/></svg></div><script>document.title='ran'</script>`)
    files[`html/sol${n}.html`] = strToU8(`<div class="ans">${n}</div><p>Reason ${n}: <x-r>$\\ce{H2O}$</x-r></p>`)
  }
  await page.goto('#/update')
  await page.locator('input[type=file]').setInputFiles({ name: 'd.kagaku', mimeType: 'application/zip', buffer: Buffer.from(zipSync(files)) })
  await page.getByRole('button', { name: 'Add to Kagaku' }).click()
  await expect(page.getByRole('button', { name: 'Remove Synthetic problems' })).toBeVisible()

  await page.goto('#/c/chem.goc?tab=remember')
  const box = page.getByRole('region', { name: 'RA sir ke sawaal' })
  await expect(box.locator('.drill-name')).toHaveText(['First topic', 'Second topic'])
  await box.getByRole('button', { name: 'Start' }).click()

  await expect(page.getByText('Problem 1: how many dots?')).toBeVisible()
  await expect(page.locator('.nhtml.ask svg')).toBeVisible()
  await expect(page).not.toHaveTitle('ran')
  await page.getByPlaceholder('Enter an integer').fill('7')
  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.locator('.feedback.bad')).toBeVisible()
  await expect(page.getByText('Reason 1')).toBeVisible()
  await expect(page.locator('.solution .katex').first()).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByPlaceholder('Enter an integer').fill('2')
  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.locator('.feedback.good')).toBeVisible()
  await page.getByRole('button', { name: 'Next' }).click()

  // The missed one again.
  await expect(page.getByText('Problem 1: how many dots?')).toBeVisible()
  await page.goto('#/c/chem.goc?tab=remember')
  await expect(box.getByText('1 of 2 right')).toBeVisible()
  await expect(box.getByRole('button', { name: 'Continue' })).toBeVisible()
  await expect(box.locator('.drill-row.now')).toContainText('First topic')
})
