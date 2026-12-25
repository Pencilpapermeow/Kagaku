import { expect, test, type Page } from '@playwright/test'
import { fakeIssues } from '../../src/test/fakeIssues'

// Proof Ghar: nothing is checked, "Nil" waits for him or Chachu, and proofs gather under each entry.

const entry = (id: string, year: number, x = {}) => ({ id, chapter: 'math.complex-1', topic: 'Modulus', format: 'proof', shelf: 'ja', stem: `${id}: prove that $\\left|\\frac{1-z_{1}\\overline{z_{2}}}{z_{1}-z_{2}}\\right|<1$ whenever $|z_{1}|<1<|z_{2}|$.`, verified: 'checked', tags: ['pyq', 'written'], source: { exam: 'IIT-JEE', year, label: `IIT-JEE ${year}` }, ...x })
const PACK = {
  format: 'kagaku-pack', version: 1, id: 'proof-ja-e2e', title: 'Written pack', createdAt: '2026-12-26',
  questions: [entry('W-one', 2003), entry('W-two', 1996, { answer: '$z=i,\\ \\pm\\frac{\\sqrt{3}}{2}-\\frac{i}{2}$' })],
}

async function noSideScroll(page: Page) {
  const { sw, w } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }))
  expect(sw).toBeLessThanOrEqual(w + 1)
}

test('a written question: never blocked, his proof with a photo, then Chachu’s', async ({ page }, info) => {
  test.slow()
  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/proof-${name}-${info.project.name}.png`, fullPage: true })
  }
  const gh = fakeIssues()
  gh.files['tags.json'] = { v: 1, tags: { JA92: ['W-one', 'W-two'] } }
  page.on('pageerror', (e) => {
    throw e
  })
  page.on('dialog', (d) => void d.accept())
  await page.route('https://api.github.com/**', async (route) => {
    const req = route.request()
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PATCH' }
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    const res = await gh.fetch(req.url(), { method: req.method(), body: req.postData() ?? undefined })
    await route.fulfill({ status: res.status, headers: { ...cors, 'content-type': 'application/json' }, body: await res.text() })
  })
  await page.goto('#/settings')
  await expect(async () => {
    await page.getByPlaceholder('github_pat_…').fill('github_pat_test')
    await page.getByRole('button', { name: 'Save token' }).click()
    await expect(page.getByLabel('Sync this device automatically')).toBeEnabled({ timeout: 1000 })
  }).toPass()
  await page.goto('#/update')
  await page.getByPlaceholder(/kagaku-pack/).fill(JSON.stringify(PACK))
  await page.getByRole('button', { name: 'Check pasted pack' }).click()
  await page.getByRole('button', { name: 'Add to Kagaku' }).click()
  await expect(page.getByRole('button', { name: 'Remove Written pack' })).toBeVisible()
  await page.reload()

  await page.goto('#/')
  await page.getByRole('link', { name: /Proof Ghar/ }).click()
  await expect(page.getByText('0/2').first()).toBeVisible()
  await shot('ghar')
  await noSideScroll(page)
  await page.getByRole('link', { name: /Complex/ }).click()
  await expect(page.locator('.pyq-row')).toHaveCount(2)
  await shot('list')
  await page.getByRole('button', { name: 'Answer: Nil' }).click()
  await expect(page.locator('.pyq-row')).toHaveCount(1)
  await page.locator('.pyq-row').click()

  // No answer and no proof yet: everything is open at once.
  await expect(page.locator('.ghar-nil')).toHaveText('Nil')
  await expect(page.locator('.tag-pill')).toHaveText('JA92-001')
  await shot('nil')

  await page.getByRole('button', { name: 'Add my own proof' }).click()
  await page.getByLabel('Its idea in a few words').fill('Square both sides')
  await page.getByLabel('Or type it').fill('$|1-z_{1}\\overline{z_{2}}|^{2}-|z_{1}-z_{2}|^{2}=(1-|z_{1}|^{2})(1-|z_{2}|^{2})<0$')
  const photo = await page.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 900
    c.height = 600
    const g = c.getContext('2d')!
    g.fillStyle = '#fff'
    g.fillRect(0, 0, 900, 600)
    g.fillStyle = '#234'
    g.font = '40px serif'
    g.fillText('my page', 80, 120)
    return c.toDataURL('image/jpeg').split(',')[1]
  })
  await page.getByLabel('Photo of my page').setInputFiles({ name: 'page.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') })
  await shot('write')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.ghar-mine')).toContainText('Square both sides')
  await expect(page.getByAltText('Page 1 of my proof')).toBeVisible()

  await page.getByRole('button', { name: 'Ask Chachu to check it' }).click()
  await expect(page.getByText('Claude is solving…')).toBeVisible()
  const sent = gh.comments.map((c) => c.body)
  expect(sent[0]).toContain('kagaku-pic')
  expect(sent.at(-1)).toContain('Yeh mera apna proof hai')
  expect(sent.at(-1)).toContain('No answer is printed')
  gh.solve(() => ({ answer: 'proved', uses: [], methods: [{ name: 'On the unit circle', steps: ['Let $|z_{1}|<1$.', 'Then the map sends the disc outside, so the modulus is $<1$.'] }], note: 'Aapka proof poora hai: dono factor ka sign aapne dekha.' }))
  await expect(page.locator('.ask-solution')).toContainText('On the unit circle', { timeout: 15_000 })
  await expect(page.locator('.ghar-nil')).toBeVisible() // "proved" is no final result

  // Another proof: the first one of Chachu stays too.
  await page.getByRole('button', { name: /Ask for another proof/ }).click()
  await page.getByLabel('Message to Claude').fill('Ek aur proof, vectors se')
  await page.getByRole('button', { name: 'Ask Claude' }).click()
  await expect.poll(() => gh.comments.at(-1)!.body).toContain('Proofs he already has here: Square both sides (his own); On the unit circle')
  gh.solve(() => ({ answer: '$<1$', uses: [], methods: [{ name: 'By vectors', steps: ['Dot products of $z_{1},z_{2}$.'] }], note: 'Yeh raha doosra raasta, vectors se.' }))
  await expect(page.locator('.ask-solution').last()).toContainText('By vectors', { timeout: 15_000 })
  await expect(page.locator('.ghar-older')).toContainText('On the unit circle')
  await expect(page.locator('.ghar-answer')).toContainText('From Chachu')
  await page.getByRole('button', { name: 'Tick when you can do it' }).click()
  await shot('full')
  await expect(page.locator('.katex-error')).toHaveCount(0)
  await noSideScroll(page)

  // The next one has a printed answer: it waits behind the button.
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.locator('.stem-text')).toContainText('W-two')
  await expect(page.locator('.ghar-answer')).toHaveCount(0)
  await page.getByRole('button', { name: 'Show the answer' }).click()
  await expect(page.locator('.ghar-answer')).toContainText('From the book')
  await page.getByRole('button', { name: 'Change' }).click()
  await page.getByLabel('The final result').fill('$z=i$ and two more')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.locator('.ghar-answer')).toContainText('Written by you')

  // Kept after a restart; the PYQ Bank knows nothing of them; a tag finds the entry.
  await page.goto('#/proofs')
  await page.reload()
  await expect(page.getByText('1/2').first()).toBeVisible()
  await page.goto('#/search')
  await page.getByLabel('Search').fill('ja92-1')
  await page.getByText('Open this question').click()
  await page.getByRole('button', { name: /^Show the answer and 3 proofs/ }).click()
  await expect(page.locator('.ghar-mine')).toContainText('Square both sides')
})

test('an empty shelf waits for his theorem', async ({ page }, info) => {
  page.on('dialog', (d) => void d.accept())
  await page.goto('#/proofs?shelf=theorem')
  await expect(page.getByText('Theorems: nothing here yet')).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/proof-empty-${info.project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Add a formula or theorem' }).click()
  await page.getByRole('button', { name: 'Physics' }).last().click()
  await page.getByLabel('Chapter').selectOption({ index: 3 })
  await page.getByLabel('Name', { exact: true }).fill('Lens maker’s formula')
  await page.getByLabel(/What it says/).fill('$\\frac{1}{f}=(\\mu-1)\\left(\\frac{1}{R_{1}}-\\frac{1}{R_{2}}\\right)$')
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/proof-add-${info.project.name}.png` })
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Lens maker’s formula' })).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.locator('.pyq-row')).toHaveCount(1)
  await page.locator('.pyq-row').click()
  await page.getByRole('button', { name: 'Delete this entry' }).click()
  await expect(page.getByText('Nothing here yet')).toBeVisible()
})
