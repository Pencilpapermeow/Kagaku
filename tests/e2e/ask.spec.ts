import { expect, test, type Page } from '@playwright/test'
import { fakeIssues, type FakeIssues } from '../../src/test/fakeIssues'
import family from '../../src/test/family.json' with { type: 'json' }

// "Ask Claude" against a stand-in for GitHub's issues; `gh.solve` plays the Claude chat.

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const q = (id: string, extra = {}) => ({
  id, chapter: 'math.quadratic', topic: 'Newton', format: 'single', stem: `${id}: value of $11P_{12}-11\\sqrt{2}P_{11}$?`,
  options: ['$10P_9$', '$11P_9$', '$12P_9$', '$13P_9$'].map((text, i) => ({ id: 'ABCD'[i], text })), answer: 'B', verified: 'official', tags: ['pyq'],
  source: { exam: 'JEE Main', year: 2024, paper: '9 Apr', label: 'JEE Main 2024 · 9 Apr' }, ...extra,
})
const PACK = { format: 'kagaku-pack', version: 1, id: 'e2e-ask', title: 'Ask pack', createdAt: '2026-12-23', questions: [q('Q-one', { image: PIXEL }), q('Q-two')] }

const NOTES = {
  format: 'kagaku-pack', version: 1, id: 'drill-math-quadratic', title: 'Synthetic notes', createdAt: '2026-12-25',
  questions: [{ id: 'd:quadratic:one', chapter: 'math.quadratic', topic: 'Family of numbers', format: 'integer', stem: 'How many $n\\leq 20$ are of the form $2^{a}5^{b}$?', answer: 8, solution: 'Count row by row.', tags: ['drill', 'lv:2', 'n:0001'], verified: 'checked', source: { label: 'Synthetic' } }],
}
const GRID = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="560" height="140" viewBox="0 0 400 100"><rect width="400" height="100" fill="#fff" stroke="#222"/><text x="20" y="50" font-size="15">grid</text></svg>').toString('base64')}`

const SOLUTION = {
  answer: 'B', agrees: true,
  uses: ["Newton's relation: $x^2=\\sqrt2x+\\sqrt3\\ \\Rightarrow\\ P_{n+2}=\\sqrt2P_{n+1}+\\sqrt3P_n$", '$P_n=\\alpha^n-\\beta^n$'],
  methods: [
    { name: 'Recurrence twice', time: '50 s', steps: ['$11P_{12}=11\\sqrt2P_{11}+11\\sqrt3P_{10}$', 'Expression $=(11\\sqrt3-10\\sqrt2)P_{10}+(11\\sqrt2+10)P_{11}-11\\sqrt2P_{11}-11\\sqrt3P_{10}=10P_{11}-10\\sqrt2P_{10}=10\\sqrt3P_9$', 'So [[B]]'], limits: 'the coefficients do not come from the equation itself.' },
    { name: 'Match the options', time: '30 s', steps: ['Every option is $kP_9$, so only the leftover $10$ matters'], new: 'If all options share a factor, compare only the rest.' },
  ],
  saved: 'The roots $\\alpha,\\beta$ are never found.',
  note: 'Aapka $x^{2}$ wala step sahi tha, bas $P_{10}$ alag nikalne mein time gaya.',
}

async function connect(page: Page, gh: FakeIssues, pack: { title: string } = PACK) {
  page.on('pageerror', (e) => {
    throw e
  })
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
  await page.getByPlaceholder(/kagaku-pack/).fill(JSON.stringify(pack))
  await page.getByRole('button', { name: 'Check pasted pack' }).click()
  await page.getByRole('button', { name: 'Add to Kagaku' }).click()
  await expect(page.getByRole('button', { name: `Remove ${pack.title}` })).toBeVisible()
  await page.reload() // the app starts with the token: tags arrive
}

async function noSideScroll(page: Page) {
  const { sw, w } = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }))
  expect(sw).toBeLessThanOrEqual(w + 1)
}

test('ask Claude: the question goes out, the solution comes back under it', async ({ page }, info) => {
  const gh = fakeIssues()
  gh.files['tags.json'] = { v: 1, tags: { JM67: ['Q-one', 'Q-two'] } }
  await connect(page, gh)
  await page.goto('#/pyq/jm/c/math.quadratic')
  await page.getByRole('button', { name: 'Practise these 2' }).click()
  await expect(page.locator('.pcard .tag-pill')).toHaveText('JM67-001')
  await expect(page.getByRole('button', { name: 'Ask Claude' })).toHaveCount(0) // only after his own attempt
  await page.locator('.choice').first().click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await page.getByLabel('Message to Claude').fill('I found the roots first')
  await page.getByRole('button', { name: 'Ask Claude' }).click()
  await expect(page.getByText('Claude is solving…')).toBeVisible()
  expect(gh.issues).toHaveLength(1)
  expect(gh.comments.map((c) => c.body.split(' ')[0])).toEqual(['kagaku-pic', '**JM67-001**'])
  expect(gh.comments[1].body).toContain('His note: I found the roots first')

  gh.solve(() => SOLUTION)
  const card = page.locator('.ask-solution')
  await expect(card).toContainText('Recurrence twice', { timeout: 15_000 })
  await expect(card).toContainText('So (B)')
  // His message is answered first, above the methods.
  await expect(card.locator('.ask-reply')).toContainText('Aapka')
  expect((await card.locator('.ask-reply').boundingBox())!.y).toBeLessThan((await card.locator('.ask-method').first().boundingBox())!.y)
  await expect(card.locator('.katex-error')).toHaveCount(0)
  await noSideScroll(page)
  if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/ask-${info.project.name}.png` })

  // Second question: still the same queue, and all wrong ones can go together at the end.
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.locator('.choice').first().click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await page.getByRole('button', { name: 'Finish' }).click()
  await page.getByRole('button', { name: 'Ask Claude for the 2 wrong' }).click()
  await expect(page.getByRole('button', { name: 'Sent to Claude' })).toBeVisible()
  await expect.poll(() => gh.comments.filter((c) => c.body.includes('kagaku-ask')).length).toBe(3)
  expect(gh.issues).toHaveLength(1)

  await page.goto('#/search')
  await page.getByLabel('Search').fill('jm67-1')
  await page.getByText('Open this question').click()
  await expect(page.locator('.stem-text')).toContainText('Q-one')
})

test('a question of his notes: his own solution goes to Chachu as a photo and stays under it', async ({ page }, info) => {
  const gh = fakeIssues()
  await connect(page, gh, NOTES)
  const open = async () => {
    await page.goto('#/c/math.quadratic?tab=remember')
    await page.getByRole('button', { name: /^(Start|Continue|Again)/ }).first().click()
    await page.getByPlaceholder('Enter an integer').fill('8')
    await page.getByRole('button', { name: 'Check', exact: true }).click()
  }
  await open()
  // A page as his camera makes it: more than one comment can hold.
  const photo = await page.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 2000
    c.height = 1500
    const g = c.getContext('2d')!
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `hsl(${(i * 47) % 360} 60% ${30 + ((i * 13) % 50)}%)`
      g.fillRect((i * 7919) % 2000, (i * 104729) % 1500, 22, 22)
    }
    return c.toDataURL('image/jpeg', 0.95).split(',')[1]
  })
  await page.locator('.ask-photos input[type=file]').setInputFiles({ name: 'page.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') })
  await expect(page.getByAltText('Your photo 1')).toBeVisible()
  await page.getByLabel('Message to Claude').fill('Keep my grid here')
  await noSideScroll(page)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/his-before-${info.project.name}.png`, fullPage: true })
  await page.getByRole('button', { name: 'Ask Claude' }).click()
  await expect.poll(() => gh.comments.filter((c) => c.body.includes('kagaku-ask')).length, { timeout: 15_000 }).toBe(1)
  const parts = gh.comments.filter((c) => c.body.startsWith('kagaku-pic'))
  expect(parts.length).toBeGreaterThan(1)
  expect(parts[0].body.split('\n')[0]).toMatch(new RegExp(`his1 jpg 1/${parts.length}$`))
  const jpeg = Buffer.from(parts.map((p) => p.body.split('\n')[1]).join(''), 'base64')
  expect([jpeg[0], jpeg[1], jpeg.at(-2), jpeg.at(-1)]).toEqual([0xff, 0xd8, 0xff, 0xd9])
  const asked = gh.comments.at(-1)!.body
  expect(asked).toContain('His own work on paper: picture his1')
  expect(asked).toContain('"cards":false')

  gh.solve(() => ({ answer: 8, agrees: true, uses: [], methods: [], his: { name: 'Grid of $2^{a}5^{b}$', steps: ['Top: powers of $2$', 'Left: powers of $5$'], figure: GRID, remark: 'Har number ka grid mein ek hi ghar hai.' } }))
  const his = page.getByRole('region', { name: 'Uttam bachwa ka solution' })
  await expect(his).toContainText('Chachu ki tippani', { timeout: 15_000 })
  await expect.poll(() => his.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  await expect(page.locator('.ask-solution')).toHaveCount(1) // no empty answer of Claude beside it
  await noSideScroll(page)
  // It is there the next time too.
  await open()
  await expect(his).toContainText('Top: powers of')
})

test('Chachu ki thaali: several questions, one message, one lesson', async ({ page }, info) => {
  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${info.project.name}.png` })
  }
  const gh = fakeIssues()
  gh.files['tags.json'] = { v: 1, tags: { JM67: ['Q-one', 'Q-two'] } }
  await connect(page, gh)
  await page.goto('#/pyq/jm/c/math.quadratic')
  await page.getByRole('button', { name: 'Practise these 2' }).click()
  for (const last of [false, true]) {
    await page.locator('.choice').first().click()
    await page.getByRole('button', { name: 'Check', exact: true }).click()
    await page.getByRole('button', { name: 'Thaali mein', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Thaali mein hai' })).toBeVisible()
    if (!last) await page.getByRole('button', { name: 'Next', exact: true }).click()
  }
  const bar = page.getByRole('region', { name: 'Chachu ki thaali' })
  await expect(bar.locator('.plate > b')).toHaveText(['JM67-001', 'JM67-002'])
  // The plates stand above the footer, nothing covers anything.
  const [b, f] = [(await bar.boundingBox())!, (await page.locator('.pfoot').boundingBox())!]
  expect(b.y + b.height).toBeLessThanOrEqual(f.y + 1.5)
  expect(f.y - b.y - b.height).toBeLessThan(3)
  await noSideScroll(page)
  await shot('thaali-bar')
  await bar.getByRole('button', { name: 'Take JM67-002 out of the thaali' }).click()
  await expect(bar.locator('.plate')).toHaveCount(1)
  await page.getByRole('button', { name: 'Thaali mein', exact: true }).click()

  await bar.getByRole('button', { name: 'Thaali · 2' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('button', { name: 'Send 2 to Chachu' })).toBeDisabled()
  await sheet.getByLabel('Message to Chachu for all of them').fill("Newton's formula se dono jhatpat kaise?")
  await shot('thaali-sheet')
  await sheet.getByRole('button', { name: 'Send 2 to Chachu' }).click()
  await expect(page.getByText('Chachu is at your thaali.')).toBeVisible()
  await expect(bar).toHaveCount(0)
  await expect.poll(() => gh.comments.filter((c) => c.body.includes('kagaku-ask')).length, { timeout: 15_000 }).toBe(2)
  expect(gh.issues).toHaveLength(1)

  gh.solve((a) => ({ ...SOLUTION, note: a.gn === 2 ? 'Yeh is parivaar ka nahi hai.' : undefined, thaali: a.g, place: a.gn, lesson: { title: "Newton's formula", text: 'Zero se: $\\alpha$ root hai.\n\n**Kahan nahi lagta**\n$x+\\sin x=0$ jaisi equation par nahi.', figure: GRID } }))
  await expect(page.locator('.ask-lesson')).toContainText('Kahan nahi lagta', { timeout: 15_000 })
  await expect(page.locator('.dish')).toHaveCount(2)
  await page.locator('.dish summary').nth(1).click()
  await expect(page.locator('.dish').nth(1)).toContainText('Yeh is parivaar ka nahi hai.')
  await expect(page.locator('.katex-error')).toHaveCount(0)
  await noSideScroll(page)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/thaali-page-${info.project.name}.png`, fullPage: true })

  // Under the question itself the lesson is folded; Notebooks leads back to the whole.
  await page.getByRole('button', { name: 'Solve these 2 again' }).click()
  await page.getByRole('button', { name: /Show answer/ }).click()
  await expect(page.locator('.ask-shared summary')).toContainText('Thaali ka saajha paath')
  await expect(page.locator('.ask-solution')).toContainText('Recurrence twice')
  await shot('thaali-question')
  await page.goto('#/notebooks')
  await page.getByRole('link', { name: /Chachu ki thaali/ }).click()
  await page.getByRole('link', { name: /Newton/ }).click()
  await expect(page.locator('.dish')).toHaveCount(2)

  // Ticked in the list, too.
  await page.goto('#/pyq/jm/c/math.quadratic')
  await page.getByRole('button', { name: 'Pick', exact: true }).click()
  await page.locator('.pyq-row').first().click()
  await page.getByRole('button', { name: 'Thaali mein: 1' }).click()
  await expect(bar.locator('.plate')).toHaveCount(1)
  await noSideScroll(page)
  await shot('thaali-list')
})

test('ask Claude says what the token is missing', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'one run is enough')
  const gh = fakeIssues()
  gh.denied = true
  await connect(page, gh)
  await page.goto('#/pyq/jm/c/math.quadratic')
  await page.getByRole('button', { name: 'Practise these 2' }).click()
  await page.getByRole('button', { name: /Show answer/ }).click()
  await page.getByRole('button', { name: 'Ask Claude' }).click()
  await expect(page.getByText(/Issues: Read and write/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open Settings' })).toBeVisible()
})

test('cards from a solved question: the Bhatthi, practice by level, then the parent and the JA one', async ({ page }, info) => {
  const shot = async (name: string) => {
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}-${info.project.name}.png`, fullPage: true })
  }
  const gh = fakeIssues()
  gh.files['tags.json'] = { v: 1, tags: { JM67: ['Q-one'], JA67: ['Q-two'] } }
  await connect(page, gh)
  await page.goto('#/pyq/jm/c/math.quadratic')
  await page.getByRole('button', { name: 'Practise these 2' }).click()
  await page.locator('.choice').first().click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await page.getByRole('button', { name: 'Ask Claude' }).click()
  await expect.poll(() => gh.comments.length).toBe(2)
  gh.solve(() => ({ ...SOLUTION, more: true }))
  await expect(page.getByText('Chachu is forging its questions')).toBeVisible({ timeout: 15_000 })
  gh.cards(() => ({ ...family, ja: { qid: 'Q-two', tag: 'JA67-001' } }))
  await expect(page.locator('.ask-solution')).not.toContainText('Newton\'s relation: powers of roots')
  await page.getByRole('link', { name: /In Chachu ki Bhatthi: 1 card and 6 problems/ }).click({ timeout: 20_000 })

  const fam = page.locator('.family')
  await expect(fam.locator('.tag-pill')).toHaveText('JM67-001')
  await expect(fam.getByText('Kyon?')).toHaveCount(0) // it asks first
  await shot('family-ask')
  await fam.getByRole('button', { name: /Open$/ }).first().click()
  await expect(fam.getByText('Kyon?')).toBeVisible()
  await expect.poll(() => fam.locator('.ccard-figure').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  await expect(page.locator('.katex-error')).toHaveCount(0)
  await noSideScroll(page)
  await shot('family-open')

  // To Remember stays free for the notes; Practice → Chachu ki Bhatthi starts with the easiest.
  await page.goto('#/c/math.quadratic?tab=remember')
  await expect(page.getByText('Nothing to remember here yet')).toBeVisible()
  await expect(page.locator('.family')).toHaveCount(0)
  await page.getByRole('tab', { name: /Practice/ }).or(page.getByRole('button', { name: /^Practice/ })).first().click()
  await expect(page.getByRole('button', { name: /From To Remember/ })).toBeDisabled()
  await expect(page.getByRole('button', { name: /Questions only/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Chachu ki Bhatthi/ })).toContainText('6 questions from 1 PYQ')
  await shot('practice-tab')
  await page.getByRole('button', { name: /Chachu ki Bhatthi/ }).click()
  await shot('bhatthi')
  await noSideScroll(page)
  // The toughness he chooses: only that, and it stays chosen.
  await page.getByRole('button', { name: /Boss/ }).click()
  await page.getByRole('button', { name: 'Solve 1', exact: true }).click()
  await expect(page.locator('.pcard')).toContainText('Lv 4 · Boss')
  await expect(page.locator('.phead .lv')).toHaveCount(0)
  await page.getByRole('button', { name: 'Close practice' }).click()
  await expect(page.getByRole('button', { name: /Boss/ })).toHaveAttribute('aria-pressed', 'true')
  await shot('bhatthi-boss')
  await page.getByRole('button', { name: /Automatic/ }).click()
  await page.getByRole('button', { name: 'Solve 6', exact: true }).click()
  await expect(page.locator('.pcard')).toContainText('from JM67-001 · Lv 1 · Warm-up')
  await page.locator('input').first().fill('5')
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(page.locator('.feedback.good')).toBeVisible()
  await shot('family-practice')
  await noSideScroll(page)

  // The parent, with the JA one behind it.
  await page.goto('#/bhatthi/math.quadratic')
  await expect(page.locator('.family-count')).toHaveText('1/6')
  await page.getByRole('button', { name: 'Open JM67-001' }).click()
  await expect(page.locator('.stem-text')).toContainText('Q-one')
  await page.getByRole('button', { name: /Next|Skip/ }).first().click()
  await expect(page.locator('.stem-text')).toContainText('Q-two')
})

test('the concept itself is asked: its questions come first, with their drawing, then the problems', async ({ page }, info) => {
  const svg = '<svg width="448" height="280" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect x="1" y="1" width="318" height="198" fill="#fff" stroke="#222"/><path d="M20 40 Q160 260 300 40" fill="none" stroke="#222" stroke-width="2"/><text x="150" y="30" font-size="14">y = f(x)</text></svg>'
  const concept = "Newton's relation for $\\alpha^{n}+\\beta^{n}$"
  const asks = [
    { format: 'truefalse', level: 1, topic: concept, stem: 'If $\\alpha,\\beta$ are the roots of $ax^{2}+bx+c=0$ and $U_{n}=\\alpha^{n}+\\beta^{n}$, then $aU_{n+2}+bU_{n+1}+cU_{n}=0$ holds only when $\\alpha$ and $\\beta$ are real.', image: `data:image/svg+xml;base64,${btoa(svg)}`, answer: false, solution: 'Proof mein "real" kahin lagta hi nahi.\n$a\\alpha^{2}+b\\alpha+c=0$ complex root ke liye bhi sach hai.' },
    { format: 'assertion', level: 3, topic: concept, stem: '', assertion: '$U_{0}=2$', reason: '$\\alpha^{0}=\\beta^{0}=1$ for non-zero roots', answer: 'both-explains', solution: '$1+1=2$' },
  ]
  const gh = fakeIssues()
  gh.files['tags.json'] = { v: 1, tags: { JM67: ['Q-one'], JA67: ['Q-two'] } }
  await connect(page, gh)
  await page.goto('#/pyq/jm/c/math.quadratic')
  await page.getByRole('button', { name: 'Practise these 2' }).click()
  await page.locator('.choice').first().click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await page.getByRole('button', { name: 'Ask Claude' }).click()
  await expect.poll(() => gh.comments.length).toBe(2)
  gh.solve(() => ({ ...SOLUTION, more: true }))
  await expect(page.getByText('Chachu is forging its questions')).toBeVisible({ timeout: 15_000 })
  gh.cards(() => ({ v: 2, cards: [], problems: [...asks, ...family.problems] }))
  await page.getByRole('link', { name: /In Chachu ki Bhatthi: 8 questions/ }).click({ timeout: 20_000 })

  const fam = page.locator('.family')
  await expect(fam.locator('.family-title')).toContainText("Newton's relation")
  await expect(fam.locator('.family-problems')).toHaveCount(2)
  await expect(fam.locator('.family-problems').first().locator('li')).toHaveCount(2)
  await noSideScroll(page)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/concepts-${info.project.name}.png`, fullPage: true })
  await fam.getByRole('button', { name: 'Solve these' }).click()
  await expect.poll(() => page.locator('.stem-img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(448)
  await page.locator('.choice', { hasText: 'False' }).click()
  await page.getByRole('button', { name: 'Check', exact: true }).click()
  await expect(page.locator('.feedback.good')).toBeVisible()
  await expect(page.getByText('kahin lagta hi nahi')).toBeVisible() // the Why is open: it is the lesson
  await expect(page.locator('.katex-error')).toHaveCount(0)
  await noSideScroll(page)
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/concept-ask-${info.project.name}.png`, fullPage: true })
})
