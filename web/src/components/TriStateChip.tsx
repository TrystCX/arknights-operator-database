import type { MouseEvent } from 'react'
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
 * 左右键互斥筛选芯片：
 * - 左键：包含 / 取消（已排除时左键也直接取消）
 * - 右键：排除 / 取消（屏蔽浏览器菜单）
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

  const handleContextMenu = (e: MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    if (!disabled) onExclude()
  }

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
            ? `已包含「${label}」：左键取消，右键切换排除`
            : state === 'exclude'
              ? `已排除「${label}」：左键或右键均可取消`
              : `左键包含「${label}」，右键排除`
      }
      onClick={() => {
        if (!disabled) onInclude()
      }}
      onContextMenu={handleContextMenu}
    >
      <span>{label}</span>
      {count !== undefined && <span className="chip-count">{count}</span>}
    </button>
  )
}
