import type { ChipState } from '../state/filters'

interface Props {
  label: string
  count?: number
  state?: ChipState
  onClick: () => void
}

/**
 * 三态芯片：未选 -> 包含 -> 排除
 * 使用 aria-pressed（false / true / mixed）向辅助技术暴露三态
 */
export function TriStateChip({ label, count, state, onClick }: Props) {
  const pressed = state === 'include' ? true : state === 'exclude' ? 'mixed' : false
  const cls = [
    'chip',
    state === 'include' && 'is-include',
    state === 'exclude' && 'is-exclude',
    count === 0 && !state && 'is-zero',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <button
      type="button"
      className={cls}
      aria-pressed={pressed}
      title={
        state === 'include'
          ? `已包含「${label}」，再次点击切换为排除`
          : state === 'exclude'
            ? `已排除「${label}」，再次点击取消`
            : `点击包含「${label}」`
      }
      onClick={onClick}
    >
      <span>{label}</span>
      {count !== undefined && <span className="chip-count">{count}</span>}
    </button>
  )
}
