import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, type Location } from 'react-router-dom'
import { getMetaCached } from './api/cache'
import type { Meta } from './api/types'
import { RhineBackdrop } from './components/RhineBackdrop'
import { RhineEmblem } from './components/RhineEmblem'
import { ThemeSwitcher } from './components/ThemeSwitcher'
import { useSlidingIndicator } from './hooks/useSlidingIndicator'
import { SearchPage } from './pages/SearchPage'
import { loadLastSearch } from './state/filters'

const OperatorPage = lazy(() => import('./pages/OperatorPage').then((m) => ({ default: m.OperatorPage })))
const VoiceSearchPage = lazy(() => import('./pages/VoiceSearchPage').then((m) => ({ default: m.VoiceSearchPage })))
const StorySearchPage = lazy(() => import('./pages/StorySearchPage').then((m) => ({ default: m.StorySearchPage })))
const StoryReaderPage = lazy(() => import('./pages/StoryReaderPage').then((m) => ({ default: m.StoryReaderPage })))
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })))

function Topbar({ meta, metaError }: { meta: Meta | null; metaError: boolean }) {
  const location = useLocation()
  const navRef = useRef<HTMLElement | null>(null)
  // 从详情页或语音页返回检索台时保留原筛选条件；已在检索台时不误清当前查询串
  const searchHomeTo = location.pathname === '/' ? `/${location.search}` : `/${loadLastSearch()}`
  const sysState = metaError ? 'fault' : meta ? 'nominal' : 'standby'
  const sysLabel = metaError ? 'FAULT' : meta ? 'NOMINAL' : 'STANDBY'
  const navIndicatorStyle = useSlidingIndicator(navRef, location.pathname, { insetX: 10 })

  return (
    <header className="topbar">
      <div className="topbar-container">
        <div className="topbar-inner">
          <Link to={searchHomeTo} className="brand">
            <RhineEmblem width={32} className="brand-emblem" />
            <span className="brand-lockup">
              <span className="brand-title">明日方舟干员资料库</span>
              <span className="brand-sub mono">RHINE LAB // HR ARCHIVE</span>
            </span>
          </Link>

          <nav ref={navRef} className="topbar-nav" aria-label="主导航">
            <NavLink to={searchHomeTo} end className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
              <span>干员检索台</span>
            </NavLink>
            <NavLink to="/voices" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
              <span>语音全文检索</span>
            </NavLink>
            <NavLink to="/stories" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
              <span>剧情全文检索</span>
            </NavLink>
            <span className="nav-active-bar" style={navIndicatorStyle} aria-hidden="true" />
          </nav>
        </div>

        <div className="topbar-right">
          {meta && (
            <div className="topbar-meta">
              <span>
                档案 <strong className="num">{meta.unique_operators}</strong>
              </span>
              <span>
                REV <strong className="mono">{meta.latest_release}</strong>
              </span>
            </div>
          )}

          <span className="rl-status-pill" data-state={sysState} title={`终端遥测状态：${sysLabel}`}>
            <i className="rl-dot" aria-hidden="true" />
            <span className="mono rl-status-text">SYS: {sysLabel}</span>
          </span>

          <ThemeSwitcher />
        </div>
      </div>
    </header>
  )
}

function AppRoutes() {
  const location = useLocation()
  const backgroundLocation = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation

  return (
    <Suspense fallback={<div className="route-loading">[SYS_STANDBY] 正在装载终端模块…</div>}>
      <Routes location={backgroundLocation || location}>
        <Route path="/" element={<SearchPage />} />
        <Route path="/operator/:charId" element={<OperatorPage />} />
        <Route path="/voices" element={<VoiceSearchPage />} />
        <Route path="/stories" element={<StorySearchPage />} />
        <Route path="/story/*" element={<StoryReaderPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      {backgroundLocation && (
        <Routes location={location} key={location.pathname}>
          <Route path="/operator/:charId" element={<OperatorPage isModal />} />
        </Routes>
      )}
    </Suspense>
  )
}

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null)
  const [metaError, setMetaError] = useState(false)

  useEffect(() => {
    getMetaCached()
      .then((m) => {
        setMeta(m)
        setMetaError(false)
      })
      .catch(() => {
        setMetaError(true)
      })
  }, [])

  return (
    <BrowserRouter>
      <RhineBackdrop />
      <div className="app-shell">
        <Topbar meta={meta} metaError={metaError} />
        <AppRoutes />
      </div>
    </BrowserRouter>
  )
}
