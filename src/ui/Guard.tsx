// If a screen breaks, it must never leave a white page: it is tried once more by itself, and if that
// doesn't help, he gets a card with a way out. Other screens keep working.

import { Component, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { RefreshCw, TriangleAlert } from 'lucide-react'
import { noteTrouble, onStorageLost, revive, storageLost } from '../db/health'
import { Button, Empty } from './kit'

/** A part of the app that isn't there any more (a new version replaced it): only a reload helps. */
const isOldPart = (e: Error) => /dynamically imported module|importing a module script|module script failed|load chunk/i.test(e.message)

export function reloadOnce(): boolean {
  try {
    const last = Number(sessionStorage.getItem('kagaku:reload') ?? 0)
    if (Date.now() - last < 30_000) return false
    sessionStorage.setItem('kagaku:reload', String(Date.now()))
  } catch {
    return false
  }
  location.reload()
  return true
}

class Catch extends Component<{ place: string; onHome: () => void; children: ReactNode }, { error?: Error; place: string }> {
  state: { error?: Error; place: string } = { place: this.props.place }
  private lastAt = 0

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  // Another page: start clean.
  static getDerivedStateFromProps(props: { place: string }, state: { error?: Error; place: string }) {
    return props.place === state.place ? null : { error: undefined, place: props.place }
  }

  componentDidCatch(error: Error) {
    noteTrouble(`screen ${this.props.place}`, error)
    if (isOldPart(error) && reloadOnce()) return
    const again = Date.now() - this.lastAt > 10_000
    this.lastAt = Date.now()
    if (again) setTimeout(() => this.setState({ error: undefined }), 250)
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <div className="page guard">
        <Empty icon={<TriangleAlert />} title="This screen stopped">
          <p>Your answers and notes are safe.</p>
          <div className="row center">
            <Button variant="primary" icon={<RefreshCw size={16} />} onClick={() => location.reload()}>
              Load again
            </Button>
            <Button
              onClick={() => {
                this.props.onHome()
                this.setState({ error: undefined })
              }}
            >
              Home
            </Button>
          </div>
          <p className="muted small">{error.message.slice(0, 160)}</p>
        </Empty>
      </div>
    )
  }
}

export function Guard({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const nav = useNavigate()
  return (
    <Catch place={pathname} onHome={() => nav('/')}>
      {children}
    </Catch>
  )
}

/** The iPad's storage doesn't answer any more, also not on a new connection. */
export function StorageLost() {
  const lost = useSyncExternalStore(onStorageLost, storageLost)
  const { pathname } = useLocation()
  const [busy, setBusy] = useState(false)
  // Nothing half done on these screens: load the app again without asking.
  const free = !/^\/(practice|test\/|pyq\/solve|ink\/)/.test(pathname)
  useEffect(() => {
    if (lost && free) reloadOnce()
  }, [lost, free])
  if (!lost) return null
  return (
    <div className="lost" role="alert">
      <TriangleAlert size={18} />
      <span>The storage of this device stopped answering.</span>
      <Button
        size="sm"
        variant="primary"
        disabled={busy}
        onClick={async () => {
          setBusy(true)
          if (!(await revive())) location.reload()
          setBusy(false)
        }}
      >
        {busy ? 'Trying…' : 'Connect again'}
      </Button>
    </div>
  )
}
