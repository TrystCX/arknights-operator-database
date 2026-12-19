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

export function useRhineTheme() {
  const [mode, setModeState] = useState<RhineMode>(readInitialMode)
  const theme: RhineTheme = 'corporate'

  useEffect(() => {
    document.documentElement.dataset.rhineMode = mode
    document.documentElement.dataset.rhineTheme = theme
    try {
      localStorage.setItem(MODE_KEY, mode)
      localStorage.removeItem(LEGACY_THEME_KEY)
    } catch {
      /* ignore */
    }
  }, [mode, theme])

  const setMode = useCallback((next: RhineMode) => setModeState(next), [])
  const toggleMode = useCallback(() => setModeState((m) => (m === 'light' ? 'dark' : 'light')), [])

  return { mode, theme, setMode, toggleMode }
}
