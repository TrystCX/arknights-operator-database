import { useCallback, useEffect, useState } from 'react'

export type RhineTheme = 'corporate' | 'lone-trail' | 'dorothy'
export type RhineMode = 'light' | 'dark'

const THEME_KEY = 'rl_theme'
const MODE_KEY = 'rl_mode'

function readInitialTheme(): RhineTheme {
  const fromDom = document.documentElement.dataset.rhineTheme
  if (fromDom === 'corporate' || fromDom === 'lone-trail' || fromDom === 'dorothy') return fromDom
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'corporate' || saved === 'lone-trail' || saved === 'dorothy') return saved
  } catch {
    /* ignore storage errors */
  }
  return 'corporate'
}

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
  const [theme, setThemeState] = useState<RhineTheme>(readInitialTheme)
  const [mode, setModeState] = useState<RhineMode>(readInitialMode)

  useEffect(() => {
    document.documentElement.dataset.rhineTheme = theme
    try {
      localStorage.setItem(THEME_KEY, theme)
    } catch {
      /* ignore */
    }
  }, [theme])

  useEffect(() => {
    document.documentElement.dataset.rhineMode = mode
    try {
      localStorage.setItem(MODE_KEY, mode)
    } catch {
      /* ignore */
    }
  }, [mode])

  const setTheme = useCallback((next: RhineTheme) => setThemeState(next), [])
  const setMode = useCallback((next: RhineMode) => setModeState(next), [])
  const toggleMode = useCallback(() => setModeState((m) => (m === 'light' ? 'dark' : 'light')), [])

  return { theme, mode, setTheme, setMode, toggleMode }
}
