import { useRhineTheme } from '../hooks/useRhineTheme'

export function ThemeSwitcher() {
  const { mode, toggleMode } = useRhineTheme()
  const isDark = mode === 'dark'

  return (
    <div className="rl-switch-group" role="group" aria-label="明暗主题切换">
      <button
        type="button"
        className={`rl-toggle-switch rl-mode-btn${isDark ? ' is-dark' : ''}`}
        aria-pressed={isDark}
        aria-label={isDark ? '切换为亮色模式（实验室冷白）' : '切换为暗色模式（哑光冷石墨）'}
        title={isDark ? '当前：暗色（哑光冷石墨）· 点击切换亮色（实验室冷白）' : '当前：亮色（实验室冷白）· 点击切换暗色（哑光冷石墨）'}
        onClick={toggleMode}
      >
        <span className="rl-mode-dot" aria-hidden="true" />
        <span>{isDark ? 'DARK' : 'LIGHT'}</span>
      </button>
    </div>
  )
}
