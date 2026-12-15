import { useLongPressExclude } from '../hooks/useLongPressExclude'
import type { ChipState } from '../state/filters'

interface Props {
  label: string
  count?: number
  state?: ChipState
  disabled?: boolean
  onInclude: () => void
  onExclude: () => void
}

/**
 * 左右键 / 触屏长按互斥筛选芯片：
 * - 桌面左键 / 触屏点按：包含 / 取消（已排除时点按直接取消）
 * - 桌面右键 / 触屏长按 450ms：排除 / 取消（屏蔽浏览器菜单）
 */
export function TriStateChip({ label, count, state, disabled = false, onInclude, onExclude }: Props) {
  const pressed = state === 'include' ? true : state === 'exclude' ? 'mixed' : false
  const cls = [
    'chip',
    state === 'include' && 'is-include',
    state === 'exclude' && 'is-exclude',
    count === 0 && !state && 'is-zero',
    disabled && 'is-disabled',
  ]
    .filter(Boolean)
    .join(' ')

  const longPressHandlers = useLongPressExclude({ disabled, onInclude, onExclude })

  return (
    <button
      type="button"
      className={cls}
      disabled={disabled}
      aria-pressed={pressed}
      title={
        disabled
          ? '所属主职业已禁止'
          : state === 'include'
            ? `已包含「${label}」：左键/点按取消，右键/长按切换排除`
            : state === 'exclude'
              ? `已排除「${label}」：左键/右键/点按均可取消`
              : `左键/点按包含「${label}」，右键/长按排除`
      }
      {...longPressHandlers}
    >
      <span>{label}</span>
      {count !== undefined && <span className="chip-count">{count}</span>}
    </button>
  )
}
