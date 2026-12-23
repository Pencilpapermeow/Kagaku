// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { cleanHtml } from './html'

describe('pieces of notes', () => {
  it('drops everything that runs or loads something', () => {
    const out = cleanHtml(
      '<p onclick="x()">a</p><script>alert(1)</script><iframe src="https://e.com"></iframe><img src="https://e.com/a.png"><a href="javascript:x()">b</a><p style="background:url(https://e.com/x)">c</p><svg viewBox="0 0 9 9"><foreignObject>d</foreignObject><use href="#g"/></svg>',
    )
    expect(out).not.toMatch(/onclick|script|iframe|e\.com|foreignobject/i)
    expect(out).toContain('href="#g"')
    expect(out).toContain('>a</p>')
  })
  it('writes maths and chemistry inside x-r properly', () => {
    const out = cleanHtml('<b><x-r>$\\ce{H2O}$ &amp; $x^{2}$</x-r></b>')
    expect(out).toContain('class="katex"')
    expect(out).not.toContain('katex-error')
    expect(out).not.toContain('x-r')
  })
  it('keeps the words of a wide drawing readable', () => {
    const wide = (size: number) => `<svg viewBox="0 0 900 100"><text font-size="${size}">all products</text><text font-size="4">2</text></svg>`
    expect(cleanHtml(wide(12))).toContain('min-width: 713px')
    expect(cleanHtml(wide(40))).not.toContain('min-width')
  })
})
