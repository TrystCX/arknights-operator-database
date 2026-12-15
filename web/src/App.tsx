import { Suspense, lazy, useEffect, useState } from 'react'
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation, type Location } from 'react-router-dom'
import { getMetaCached } from './api/cache'
import type { Meta } from './api/types'
import { SearchPage } from './pages/SearchPage'
import { loadLastSearch } from './state/filters'

const OperatorPage = lazy(() => import('./pages/OperatorPage').then((m) => ({ default: m.OperatorPage })))
const VoiceSearchPage = lazy(() => import('./pages/VoiceSearchPage').then((m) => ({ default: m.VoiceSearchPage })))
const StorySearchPage = lazy(() => import('./pages/StorySearchPage').then((m) => ({ default: m.StorySearchPage })))
const StoryReaderPage = lazy(() => import('./pages/StoryReaderPage').then((m) => ({ default: m.StoryReaderPage })))
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })))

function Topbar({ meta }: { meta: Meta | null }) {
  const location = useLocation()
  // 从详情页或语音页返回检索台时保留原筛选条件；已在检索台时不误清当前查询串
  const searchHomeTo = location.pathname === '/' ? `/${location.search}` : `/${loadLastSearch()}`

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link to={searchHomeTo} className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-title">明日方舟干员资料库</span>
        </Link>

        <nav className="topbar-nav" aria-label="主导航">
          <NavLink to={searchHomeTo} end className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
            干员检索台
          </NavLink>
          <NavLink to="/voices" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
            语音全文检索
          </NavLink>
          <NavLink to="/stories" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
            剧情全文检索
          </NavLink>
        </nav>
      </div>

      {meta && (
        <div className="topbar-meta">
          <span>
            收录 <strong className="num">{meta.unique_operators}</strong> 名干员
          </span>
          <span>
            语音 <strong className="num">{meta.voice_lines.toLocaleString('zh-CN')}</strong> 条
          </span>
          {meta.stories && (
            <span>
              剧情 <strong className="num">{meta.stories.total_stories.toLocaleString('zh-CN')}</strong> 场
            </span>
          )}
          <span>
            最新实装 <strong className="num">{meta.latest_release}</strong>
          </span>
        </div>
      )}
    </header>
  )
}

function AppRoutes() {
  const location = useLocation()
  const backgroundLocation = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation

  return (
    <Suspense fallback={<div className="route-loading">正在载入页面…</div>}>
      <Routes location={backgroundLocation || location}>
        <Route path="/" element={<SearchPage />} />
        <Route path="/operator/:charId" element={<OperatorPage />} />
        <Route path="/voices" element={<VoiceSearchPage />} />
        <Route path="/stories" element={<StorySearchPage />} />
        <Route path="/story/*" element={<StoryReaderPage />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      {backgroundLocation && (
        <Routes>
          <Route path="/operator/:charId" element={<OperatorPage isModal />} />
        </Routes>
      )}
    </Suspense>
  )
}

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null)

  useEffect(() => {
    getMetaCached().then(setMeta).catch(() => {})
  }, [])

  return (
    <BrowserRouter>
      <div className="app-shell">
        <Topbar meta={meta} />
        <AppRoutes />
      </div>
    </BrowserRouter>
  )
}
