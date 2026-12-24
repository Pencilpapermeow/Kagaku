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

test('Bachao bachao, the clock, and To Remember questions by level', async ({ page }) => {
  const own = (n: number, lv: number, made: boolean) => ({
    ...q(n, 'Topic'),
    askHtml: undefined,
    solutionHtml: undefined,
    solution: `Because ${n}.`,
    tags: ['drill', `lv:${lv}`, `n:000${n}`, ...(made ? ['made'] : [])],
    help: [
      { title: 'From zero: what is $x$?', text: 'A **letter $x$ for** a number.' },
      { title: 'Every option', text: 'This gives it away.', fold: true },
    ],
  })
  const pack = { format: 'kagaku-pack', version: 1, id: 'drill-chem-goc', title: 'Synthetic problems', createdAt: '2026-12-24', questions: [own(1, 1, true), own(2, 2, false), own(3, 2, true)] }
  await page.goto('#/update')
  await page.locator('input[type=file]').setInputFiles({ name: 'd.kagaku', mimeType: 'application/zip', buffer: Buffer.from(zipSync({ 'pack.json': strToU8(JSON.stringify(pack)) })) })
  await page.getByRole('button', { name: 'Add to Kagaku' }).click()
  await expect(page.getByRole('button', { name: 'Remove Synthetic problems' })).toBeVisible()

  await page.goto('#/c/chem.goc?tab=practice')
  await page.getByRole('button', { name: /From To Remember/ }).click()
  await expect(page.locator('.tough-1')).toContainText('0/1')
  await page.locator('.tough-2').click()
  await expect(page.getByRole('button', { name: 'Solve 2' })).toBeVisible()
  await page.getByRole('button', { name: /Made by Claude/ }).click()
  await page.getByRole('button', { name: 'Solve 1' }).click()

  await expect(page.getByText('Problem 3: how many dots?')).toBeVisible()
  const clock = page.getByRole('timer', { name: 'Time on this question' })
  await expect(clock).toContainText('/ 1:30')
  await expect(clock).toContainText('0:01')
  await page.getByRole('button', { name: 'Bachao bachao!' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByText('From zero: what is')).toBeVisible()
  await expect(sheet.locator('strong .katex')).toBeVisible()
  await expect(sheet.getByText('This gives it away.')).toBeHidden()
  await sheet.getByText('Every option').click()
  await expect(sheet.getByText('This gives it away.')).toBeVisible()
  await expect(sheet.getByText('Because 3.')).toBeHidden()
  // The clock of the question stands still while he reads.
  const before = await clock.textContent()
  await page.waitForTimeout(2200)
  expect(await clock.textContent()).toBe(before)
  await sheet.getByRole('button', { name: /ab main karunga/ }).click()
  await page.getByPlaceholder('Enter an integer').fill('3')
  await page.getByRole('button', { name: 'Check' }).click()
  await expect(page.locator('.feedback.good')).toBeVisible()
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page.getByText('Per question')).toBeVisible()
})
