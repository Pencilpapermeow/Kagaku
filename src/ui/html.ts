// Pieces of his notes shown inside the app: drawings under a question, worked solutions.
// They come from content packs, so everything that could run or load something is removed first.

import { renderRich } from './rich'

const DROP = 'script,style,link,meta,base,iframe,object,embed,form,input,button,textarea,select,audio,video,foreignObject,animate,set'
const URL_ATTRS = new Set(['href', 'xlink:href', 'src', 'srcset', 'action', 'formaction', 'poster', 'background'])

/** Letters in a drawing are never shown smaller than this (px). */
const READABLE = 9.5

export function cleanHtml(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  doc.querySelectorAll(DROP).forEach((e) => e.remove())
  for (const e of doc.body.querySelectorAll('*')) {
    for (const a of [...e.attributes]) {
      const name = a.name.toLowerCase()
      const inside = URL_ATTRS.has(name) && /^(#|data:image\/(png|jpeg|webp|gif);)/i.test(a.value.trim())
      if (name.startsWith('on') || (URL_ATTRS.has(name) && !inside) || (name === 'style' && /url\s*\(|expression|@import/i.test(a.value))) e.removeAttribute(a.name)
    }
  }
  // A wide drawing shrunk to a phone would have unreadable letters: it keeps a size at which its
  // smallest letters can be read, and scrolls sideways.
  doc.body.querySelectorAll('svg[viewBox]').forEach((e) => {
    if (e.closest('.katex')) return
    const width = Number(e.getAttribute('viewBox')!.split(/[\s,]+/)[2])
    const sizes = [...e.querySelectorAll('text')].filter((t) => (t.textContent ?? '').trim().length > 4).map((t) => parseFloat(t.getAttribute('font-size') ?? '')).filter((n) => n > 0)
    if (!width || !sizes.length) return
    const least = Math.round(Math.min(width, (width * READABLE) / Math.min(...sizes)))
    if (least > 300) (e as SVGElement).style.minWidth = `${least}px`
  })
  // <x-r> holds the app's own rich text (LaTeX, chemistry).
  doc.body.querySelectorAll('x-r').forEach((e) => {
    const s = doc.createElement('span')
    s.innerHTML = renderRich(e.textContent ?? '')
    e.replaceWith(s)
  })
  return doc.body.innerHTML
}
