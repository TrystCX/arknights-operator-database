import { useCallback, useEffect, useState } from 'react'

export type RhineTheme = 'corporate'
export type RhineMode = 'light' | 'dark'

const MODE_KEY = 'rl_mode'
const LEGACY_THEME_KEY = 'rl_theme'

function readInitialMode(): RhineMode {
  const fromDom = document.documentElement.dataset.rhineMode
  if (fromDom === 'light' || fromDom === 'dark') return fromDom
  try {
    const saved = localStorage.getItem(MODE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    /* ignore storage errors */
  }
  return 'light'
}

function applyModeToDom(next: RhineMode) {
  document.documentElement.dataset.rhineMode = next
  document.documentElement.dataset.rhineTheme = 'corporate'
  try {
    localStorage.setItem(MODE_KEY, next)
    localStorage.removeItem(LEGACY_THEME_KEY)
  } catch {
    /* ignore */
  }
}

export function useRhineTheme() {
  const [mode, setModeState] = useState<RhineMode>(readInitialMode)
  const theme: RhineTheme = 'corporate'

  useEffect(() => {
    applyModeToDom(mode)
  }, [mode])

  const setMode = useCallback((next: RhineMode) => setModeState(next), [])

  // 直接切换 data-rhine-mode，避免大 DOM + zoom 下全屏 View Transition 截屏造成数百毫秒阻塞
  const toggleMode = useCallback(() => {
    const next: RhineMode = document.documentElement.dataset.rhineMode === 'dark' ? 'light' : 'dark'
    applyModeToDom(next)
    setModeState(next)
  }, [])

  return { mode, theme, setMode, toggleMode }
}
