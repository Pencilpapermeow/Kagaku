// An in-memory stand-in for GitHub's issues API, as "Ask Claude" uses it. `solve` plays the
// scheduled task: it answers every waiting question of the open queues.

export interface FakeIssue {
  number: number
  title: string
  body: string
  state: 'open' | 'closed'
  created_at: string
}
export interface FakeComment {
  issue: number
  body: string
  at: string
}

type Ask = { id: string; qid: string; tag?: string; format: string; ch?: string; cards?: false; g?: string; gn?: number; go?: number }
export interface FakeIssues {
  issues: FakeIssue[]
  comments: FakeComment[]
  /** The token has no "Issues" permission. */
  denied: boolean
  files: Record<string, unknown>
  solve(make: (ask: Ask) => Record<string, unknown>): void
  /** The chat's second step: new questions for every solution that says "more". */
  cards(make: (ask: Ask) => Record<string, unknown>): void
  fetch: typeof fetch
}

export function fakeIssues(repo = 'Pencilpapermeow/kagaku-content'): FakeIssues {
  let clock = 0
  const stamp = () => new Date(Date.now() + clock++).toISOString()
  const f: FakeIssues = {
    issues: [],
    comments: [],
    denied: false,
    files: {},
    solve(make) {
      const done = new Set(f.comments.filter((c) => c.body.includes('kagaku-solution')).map((c) => c.body.match(/"id": ?"(a\w+)"/)?.[1]))
      for (const c of [...f.comments]) {
        const m = c.body.match(/<!-- kagaku-ask (\{.*?\}) -->/)
        if (!m) continue
        const ask = JSON.parse(m[1])
        if (done.has(ask.id)) continue
        f.comments.push({ issue: c.issue, at: stamp(), body: '<!-- kagaku-solution -->\n```json\n' + JSON.stringify({ v: 1, id: ask.id, qid: ask.qid, tag: ask.tag, ...make(ask) }) + '\n```\n\n---\n_footer_' })
      }
    },
    cards(make) {
      for (const c of [...f.comments]) {
        const m = c.body.match(/<!-- kagaku-ask (\{.*?\}) -->/)
        const ask: Ask | undefined = m ? JSON.parse(m[1]) : undefined
        const wanted = f.comments.some((x) => x.body.includes('kagaku-solution') && x.body.includes(`"${ask?.id}"`) && x.body.includes('"more":true'))
        if (!ask || !wanted || f.comments.some((x) => x.body.includes('kagaku-cards') && x.body.includes(`"${ask.id}"`))) continue
        f.comments.push({ issue: c.issue, at: stamp(), body: '<!-- kagaku-cards -->\n```json\n' + JSON.stringify({ v: 1, id: ask.id, qid: ask.qid, tag: ask.tag, ch: ask.ch, ...make(ask) }) + '\n```\n\n---\n_footer_' })
      }
    },
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      const method = (init?.method ?? 'GET').toUpperCase()
      const path = url.pathname.replace(`/repos/${repo}`, '')
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      if (path.startsWith('/contents/')) {
        const file = f.files[path.slice('/contents/'.length)]
        return file ? json(200, file) : json(404, {})
      }
      if (!path.startsWith('/issues')) return json(404, {})
      if (f.denied) return json(403, { message: 'Resource not accessible by personal access token' })
      const row = (i: FakeIssue) => ({ ...i, comments: f.comments.filter((c) => c.issue === i.number).length, user: { login: 'Pencilpapermeow' } })
      let m: RegExpMatchArray | null
      if (method === 'GET' && path === '/issues') return json(200, f.issues.filter((i) => i.state === 'open').reverse().map(row))
      if (method === 'POST' && path === '/issues') {
        const i: FakeIssue = { number: f.issues.length + 1, title: body.title, body: body.body, state: 'open', created_at: stamp() }
        f.issues.push(i)
        return json(201, row(i))
      }
      if (method === 'GET' && path === '/issues/comments') {
        const since = url.searchParams.get('since') ?? ''
        const list = f.comments.filter((c) => c.at >= since)
        const page = Number(url.searchParams.get('page') ?? 1)
        return json(200, list.slice((page - 1) * 100, page * 100).map((c) => ({ body: c.body, created_at: c.at, updated_at: c.at, issue_url: `https://api.github.com/repos/${repo}/issues/${c.issue}` })))
      }
      if (method === 'GET' && (m = path.match(/^\/issues\/(\d+)\/comments$/))) {
        const since = url.searchParams.get('since') ?? ''
        const page = Number(url.searchParams.get('page') ?? 1)
        return json(200, f.comments.filter((c) => c.issue === Number(m![1]) && c.at >= since).slice((page - 1) * 100, page * 100).map((c) => ({ body: c.body, created_at: c.at, updated_at: c.at })))
      }
      if (method === 'GET' && (m = path.match(/^\/issues\/(\d+)$/))) return json(200, row(f.issues[Number(m[1]) - 1]))
      if (method === 'POST' && (m = path.match(/^\/issues\/(\d+)\/comments$/))) {
        if (body.body.length > 65_536) return json(422, { message: 'too long' })
        f.comments.push({ issue: Number(m[1]), body: body.body, at: stamp() })
        return json(201, {})
      }
      return json(404, { message: `fake: ${method} ${path}` })
    }) as typeof fetch,
  }
  return f
}
