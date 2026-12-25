import { lazy, Suspense, useEffect, useState } from 'react'
import { NotePage } from './notes/NotePage'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Shell } from './ui/Shell'
import { HomePage } from './pages/Home'
import { SubjectPage } from './pages/Subject'
import { ChapterPage } from './pages/Chapter'
import { BhatthiPage } from './pages/Bhatthi'
import { FromRememberPage } from './pages/FromRemember'
import { PracticePage } from './pages/Practice'
import { TestsPage } from './pages/Tests'
import { TestBuilderPage } from './pages/TestBuilder'
import { CbtPage } from './pages/Cbt'
import { ResultPage } from './pages/Result'
import { NotebooksPage } from './pages/Notebooks'
import { UpdatePage } from './pages/Update'
import { SettingsPage } from './pages/Settings'
import { SearchPage } from './pages/Search'
import { ReviewPage } from './pages/Review'
import { PyqPage } from './pages/pyq/Bank'
import { PyqListPage } from './pages/pyq/List'
import { PyqSolvePage } from './pages/pyq/Solve'
import { ProofGharPage } from './pages/proofs/Ghar'
import { ProofListPage } from './pages/proofs/List'
import { ProofItemPage } from './pages/proofs/Item'
import { useSettings } from './db/settings'
import { startAsk } from './ask/engine'
import { ThaaliPage, ThaalisPage } from './ask/Thaali'
import { watchStorage } from './db/health'
import { Guard, StorageLost } from './ui/Guard'
import { Waiting } from './ui/kit'

// "Test from paper" loads only when used (pdf.js and OCR come with it, lazily).
const PaperNewPage = lazy(() => import('./pages/paper/PaperNew').then((m) => ({ default: m.PaperNewPage })))
const InkEditorPage = lazy(() => import('./pages/InkEditor').then((m) => ({ default: m.InkEditorPage })))
const PaperCheckPage = lazy(() => import('./pages/paper/PaperCheck').then((m) => ({ default: m.PaperCheckPage })))

/** Device sync in the background: on start, on coming back to the screen, after changes. */
function AutoSync() {
  useEffect(() => {
    let stop: (() => void) | undefined
    let gone = false
    void import('./sync/engine').then((m) => {
      if (!gone) stop = m.startAutoSync()
    })
    return () => {
      gone = true
      stop?.()
    }
  }, [])
  return null
}

/** "Ask Claude": sends questions still in the outbox and fetches solutions. */
function AskWatch() {
  useEffect(() => startAsk(), [])
  return null
}

/** Keeps the connection to the device's storage alive (db/health.ts). */
function StorageWatch() {
  useEffect(() => watchStorage(), [])
  return null
}

function ThemeSync() {
  const { theme } = useSettings()
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0e0e0f' : '#f7f7f9')
  }, [theme])
  return null
}

function ScrollTop() {
  const { pathname } = useLocation()
  // Braces matter: newer browsers make scrollTo return a Promise, and an effect must not return one.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

function Toasts() {
  const [msg, setMsg] = useState<string>()
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>
    const on = (e: Event) => {
      setMsg((e as CustomEvent<string>).detail)
      clearTimeout(t)
      t = setTimeout(() => setMsg(undefined), 2600)
    }
    window.addEventListener('kagaku:toast', on)
    return () => window.removeEventListener('kagaku:toast', on)
  }, [])
  return msg ? (
    <div className="toast" role="status">
      {msg}
    </div>
  ) : null
}

export function App() {
  return (
    <HashRouter>
      <ThemeSync />
      <AutoSync />
      <AskWatch />
      <StorageWatch />
      <StorageLost />
      <ScrollTop />
      <Toasts />
      <Guard>
      <Routes>
        {/* Full-screen moods: practice and the CBT test hide the navigation. */}
        <Route path="/practice" element={<PracticePage />} />
        <Route path="/test/:id" element={<CbtPage />} />
        <Route path="/note/:id" element={<NotePage />} />
        <Route path="/pyq/solve" element={<PyqSolvePage />} />
        <Route
          path="/ink/:id"
          element={
            <Suspense fallback={<Waiting />}>
              <InkEditorPage />
            </Suspense>
          }
        />
        <Route element={<Shell />}>
          <Route index element={<HomePage />} />
          <Route path="/s/:subject" element={<SubjectPage />} />
          <Route path="/c/:chapter" element={<ChapterPage />} />
          <Route path="/thaali" element={<ThaalisPage />} />
          <Route path="/thaali/:id" element={<ThaaliPage />} />
          <Route path="/bhatthi/:chapter" element={<BhatthiPage />} />
          <Route path="/from-remember/:chapter" element={<FromRememberPage />} />
          <Route path="/pyq/:bank" element={<PyqPage />} />
          <Route path="/pyq/:bank/c/:chapter" element={<PyqListPage />} />
          <Route path="/pyq/:bank/y/:year" element={<PyqListPage />} />
          <Route path="/proofs" element={<ProofGharPage />} />
          <Route path="/proofs/q/:id" element={<ProofItemPage />} />
          <Route path="/proofs/:shelf/:chapter" element={<ProofListPage />} />
          <Route path="/tests" element={<TestsPage />} />
          <Route path="/tests/new" element={<TestBuilderPage />} />
          <Route
            path="/tests/paper"
            element={
              <Suspense fallback={<Waiting />}>
                <PaperNewPage />
              </Suspense>
            }
          />
          <Route
            path="/tests/paper/:id"
            element={
              <Suspense fallback={<Waiting />}>
                <PaperCheckPage />
              </Suspense>
            }
          />
          <Route path="/test/:id/result" element={<ResultPage />} />
          <Route path="/notebooks" element={<NotebooksPage />} />
          <Route path="/update" element={<UpdatePage />} />
          <Route path="/review" element={<ReviewPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      </Guard>
    </HashRouter>
  )
}
