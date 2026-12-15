import { useRhineTheme, type RhineTheme } from '../hooks/useRhineTheme'

const VARIANTS: { id: RhineTheme; short: string; label: string }[] = [
  { id: 'corporate', short: 'CORP', label: '莱茵公司本体' },
  { id: 'lone-trail', short: 'LONE', label: '孤星宇航' },
  { id: 'dorothy', short: 'DRTH', label: '绿野幻梦' },
]

export function ThemeSwitcher() {
  const { theme, mode, setTheme, toggleMode } = useRhineTheme()

  return (
    <div className="rl-switch-group" role="group" aria-label="莱茵终端主题与昼夜模式切换">
      {VARIANTS.map((v) => {
        const active = theme === v.id
        return (
          <button
            key={v.id}
            type="button"
            className={`rl-toggle-switch${active ? ' is-active' : ''}`}
            aria-pressed={active}
            title={`切换主题：${v.label}`}
            onClick={() => setTheme(v.id)}
          >
            {v.short}
          </button>
        )
      })}
      <button
        type="button"
        className={`rl-toggle-switch rl-mode-btn${mode === 'dark' ? ' is-dark' : ''}`}
        aria-pressed={mode === 'dark'}
        title={mode === 'light' ? '切换为夜间行动态（Dark）' : '切换为日间档案态（Light）'}
        onClick={toggleMode}
      >
        <span className="rl-mode-dot" aria-hidden="true" />
        <span>{mode === 'light' ? 'LIGHT' : 'DARK'}</span>
      </button>
    </div>
  )
}
