// The notes run in a sandboxed frame: their own scripts work (buttons, sliders, 3-D pictures), but
// they can't reach the app, its data or the internet. A small script inside talks to the reader:
// contents list out, "go to" in, and the place he has read up to.

const POLICY = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data:">`

function bridge() {
  const send = (m: object) => parent.postMessage({ kagakuNote: 1, ...m }, '*')
  const text = (e: Element) => (e.querySelector('.katex-html') ? [...e.childNodes].map((n) => (n as Element).querySelector?.('annotation')?.textContent ?? n.textContent).join('') : (e.textContent ?? '')).replace(/\s+/g, ' ').trim()
  const start = () => {
    let links = [...document.querySelectorAll<HTMLAnchorElement>('nav a[href^="#"]')].map((a) => ({ id: a.getAttribute('href')!.slice(1), title: text(a) }))
    if (links.length < 2)
      links = [...document.querySelectorAll(document.querySelectorAll('h2').length > 1 ? 'h2' : 'h2, h3')].map((h, i) => {
        h.id ||= `kagaku-${i}`
        return { id: h.id, title: text(h) }
      })
    const seen = new Set<string>()
    links = links.filter((l) => l.title && !seen.has(l.id) && seen.add(l.id) && document.getElementById(l.id))
    const spots = links.map((l) => document.getElementById(l.id)!)
    const here = () => {
      let at: string | undefined
      for (const s of spots) if (s.offsetParent !== null || s.getClientRects().length) if (s.getBoundingClientRect().top < innerHeight * 0.35) at = s.id
      return at
    }
    let t = 0
    addEventListener(
      'scroll',
      () => {
        clearTimeout(t)
        t = setTimeout(() => send({ type: 'place', at: here(), y: Math.round(scrollY) }), 300) as unknown as number
      },
      { passive: true },
    )
    addEventListener('click', (e) => {
      const id = (e.target as Element).closest?.('a[href^="#"]')?.getAttribute('href')?.slice(1)
      if (!id || document.getElementById(id)) return
      e.preventDefault()
      send({ type: 'away', id })
    })
    addEventListener('message', (e) => {
      if (e.source !== parent || !e.data || e.data.kagakuGo !== 1) return
      const { id, y } = e.data as { id?: string; y?: number }
      if (id && document.getElementById(id)) {
        location.replace(`#${id}`) // no extra step for the back gesture
        // Notes with tabs open the section themselves and leave it below their sticky bar.
        setTimeout(() => {
          const top = document.getElementById(id)!.getBoundingClientRect().top
          if (y !== undefined) scrollTo(0, y)
          else if (top < 0 || top > innerHeight / 2) document.getElementById(id)!.scrollIntoView()
        }, 60)
      } else if (y !== undefined) scrollTo(0, y)
    })
    send({ type: 'ready', links })
  }
  if (document.readyState === 'complete') start()
  else addEventListener('load', start)
}

/** The page as pieces for a Blob: several MB, so it is never turned into text and back. */
export function framePage(page: Uint8Array): BlobPart[] {
  const script = `<script>(${bridge.toString()})()</script>`
  const latin = new TextDecoder('latin1')
  const head = /<head[^>]*>/i.exec(latin.decode(page.subarray(0, 4096)))
  const at = head ? head.index + head[0].length : 0
  const tailFrom = Math.max(at, page.length - 200_000)
  const body = latin.decode(page.subarray(tailFrom)).lastIndexOf('</body>')
  const end = body >= 0 ? tailFrom + body : page.length
  const part = (from: number, to: number) => page.subarray(from, to) as BlobPart
  return [part(0, at), POLICY, part(at, end), script, part(end, page.length)]
}
