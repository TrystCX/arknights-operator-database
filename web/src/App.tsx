import { useEffect, useState } from 'react'
import { BrowserRouter, Link, NavLink, Route, Routes } from 'react-router-dom'
import { api } from './api/client'
import type { Meta } from './api/types'
import { NotFound } from './pages/NotFound'
import { OperatorPage } from './pages/OperatorPage'
import { SearchPage } from './pages/SearchPage'
import { VoiceSearchPage } from './pages/VoiceSearchPage'

export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null)

  useEffect(() => {
    api.meta().then(setMeta).catch(() => {})
  }, [])

  return (
    <BrowserRouter>
      <div className="app-shell">
        <header className="topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 28, height: '100%' }}>
            <Link to="/" className="brand">
              <span className="brand-mark" aria-hidden="true" />
              <span className="brand-title">明日方舟干员资料库</span>
            </Link>

            <nav className="topbar-nav" aria-label="主导航">
              <NavLink to="/" end className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
                干员检索台
              </NavLink>
              <NavLink to="/voices" className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}>
                语音全文检索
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
              <span>
                最新实装 <strong className="num">{meta.latest_release}</strong>
              </span>
            </div>
          )}
        </header>

        <Routes>
          <Route path="/" element={<SearchPage />} />
          <Route path="/operator/:charId" element={<OperatorPage />} />
          <Route path="/voices" element={<VoiceSearchPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>
    </BrowserRouter>
  )
}
