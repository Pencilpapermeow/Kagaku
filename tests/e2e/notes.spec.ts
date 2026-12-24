import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'

// JA notes: listed in the chapter, kept on the device, opened in a closed-off frame.

const PAGE = `<!DOCTYPE html><html><head><title>Kinematics notes</title><style>section{min-height:1200px}</style></head><body>
<nav class="toc"><a href="#s1">1. Speed</a><a href="#s2">2. Velocity</a></nav>
<section id="s1"><h2>1. Speed</h2><button id="b" onclick="this.textContent='pressed'">press</button></section>
<section id="s2"><h2>2. Velocity</h2><p id="spy"></p><a href="#s9">see 9</a></section>
<script>try{parent.document.title='broken in'}catch(e){document.getElementById('spy').textContent='closed off'}
fetch('https://example.com/').then(()=>document.getElementById('spy').textContent='online',()=>{})</script></body></html>`

// Chromium's phone emulation draws and clicks a frame of another process at the wrong scale (real devices don't).
test.use({ isMobile: false, deviceScaleFactor: 1 })

async function serve(page: Page) {
  const gz = gzipSync(PAGE)
  const gz2 = gzipSync('<html><head></head><body><section id="s8" style="height:1500px"><h2>8</h2></section><section id="s9" style="height:1500px"><h2>Nine</h2></section></body></html>')
  const index = {
    format: 'kagaku-notes', version: 1,
    docs: [{ id: 'kin', title: 'Kinematics notes', by: 'A sir', chapters: [{ id: 'phy.motion-1d' }, { id: 'phy.motion-2d', start: 's2' }], file: 'pages/kin.html.gz', bytes: gz.length, sha256: createHash('sha256').update(gz).digest('hex'), away: { s9: 'other' } },
      { id: 'other', title: 'Other notes', chapters: [{ id: 'phy.waves' }], file: 'pages/other.html.gz', bytes: gz2.length, sha256: createHash('sha256').update(gz2).digest('hex') }],
  }
  let online = true
  await page.route('https://api.github.com/**', async (route) => {
    if (!online) return route.abort()
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
    const url = new URL(route.request().url())
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers })
    if (url.searchParams.get('ref') !== 'notes') return route.fulfill({ status: 404, headers, body: '{}' })
    if (url.pathname.endsWith('/index.json')) return route.fulfill({ headers, contentType: 'application/json', body: JSON.stringify(index) })
    return route.fulfill({ headers, contentType: 'application/octet-stream', body: url.pathname.endsWith('other.html.gz') ? gz2 : gz })
  })
  return { offline: () => (online = false) }
}

test('JA notes open in their chapter, come back to the same place, and work offline', async ({ page }) => {
  const net = await serve(page)
  await page.goto('#/settings')
  await expect(async () => {
    await page.getByPlaceholder('github_pat_…').fill('github_pat_test')
    await page.getByRole('button', { name: 'Save token' }).click()
    await expect(page.getByLabel('Sync this device automatically')).toBeEnabled({ timeout: 1000 })
  }).toPass()
  await page.goto('#/c/phy.motion-1d?tab=notes')
  await page.getByRole('button', { name: /Keep all JA notes offline/ }).click()
  await expect(page.getByLabel('On this device')).toBeVisible()
  await expect(page.getByRole('button', { name: /Keep all|Downloading/ })).toHaveCount(0)
  // Notebooks → Notes: every subject's notes in one place.
  await page.goto('#/notebooks?tab=notes')
  const all = page.getByRole('region', { name: 'Physics notes' })
  await expect(all.getByRole('link', { name: /Kinematics notes/ })).toBeVisible()
  await expect(all.getByRole('link', { name: /Other notes/ })).toBeVisible()
  await expect(page.getByText('All · 2')).toBeVisible()
  await page.goto('#/c/phy.motion-1d?tab=notes')
  net.offline()

  await page.getByRole('link', { name: /Kinematics notes/ }).click()
  const inside = page.frameLocator('.note-frame')
  await inside.getByRole('button', { name: 'press' }).click()
  await expect(inside.getByRole('button', { name: 'pressed' })).toBeVisible()
  await expect(inside.locator('#spy')).toHaveText('closed off')
  await page.getByRole('button', { name: 'Contents' }).click()
  await page.getByRole('button', { name: '2. Velocity' }).click()
  await expect(inside.getByRole('heading', { name: '2. Velocity' })).toBeInViewport()
  await page.waitForTimeout(700)

  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByRole('link', { name: /Kinematics notes/ }).click()
  await expect(inside.getByRole('heading', { name: '2. Velocity' })).toBeInViewport()
  await inside.getByRole('link', { name: 'see 9' }).click()
  await expect(page.locator('.note-name')).toHaveText('Other notes')
  await expect(inside.getByRole('heading', { name: 'Nine' })).toBeInViewport()
  // The other chapter in the same notes starts at its own part.
  await page.goto('#/c/phy.motion-2d?tab=notes')
  await expect(page.getByRole('link', { name: /Kinematics notes/ })).toHaveAttribute('href', /at=s2/)
})
