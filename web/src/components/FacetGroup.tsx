import { useState } from 'react'
import type { ChipState } from '../state/filters'
import { TriStateChip } from './TriStateChip'

interface Option {
  value: string
  label?: string
  count: number
}

interface Props {
  title: string
  options: Option[]
  selected: Record<string, ChipState>
  onToggle: (value: string) => void
  defaultOpen?: boolean
  limit?: number
  multi?: boolean
  isAnd?: boolean
  onToggleAnd?: () => void
}

export function FacetGroup({
  title,
  options,
  selected,
  onToggle,
  defaultOpen = false,
  limit = 12,
  multi = false,
  isAnd = false,
  onToggleAnd,
}: Props) {
  const hasSelected = Object.keys(selected).length > 0
  const [open, setOpen] = useState(defaultOpen || hasSelected)
  const [showAll, setShowAll] = useState(false)

  const visible = showAll ? options : options.slice(0, limit)
  const hiddenCount = options.length - visible.length

  return (
    <div className="facet-group">
      <div className="facet-group-head">
        <button type="button" className="facet-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="facet-caret">{open ? '▾' : '▸'}</span>
          <span>{title}</span>
          {hasSelected && <span className="facet-active-dot" aria-label="已选条件" />}
        </button>
        {multi && onToggleAnd && (
          <button
            type="button"
            className={`logic-switch${isAnd ? ' is-and' : ''}`}
            title={isAnd ? '当前组内多选为「且」（需全部满足），点击切换为「或」' : '当前组内多选为「或」（满足任一），点击切换为「且」'}
            onClick={onToggleAnd}
          >
            {isAnd ? '且' : '或'}
          </button>
        )}
      </div>

      {open && (
        <>
          <div className="facet-chips">
            {visible.map((opt) => (
              <TriStateChip
                key={opt.value}
                label={opt.label ?? opt.value}
                count={opt.count}
                state={selected[opt.value]}
                onClick={() => onToggle(opt.value)}
              />
            ))}
          </div>
          {hiddenCount > 0 && (
            <button type="button" className="chip-more" onClick={() => setShowAll(true)}>
              展开其余 {hiddenCount} 项
            </button>
          )}
          {showAll && options.length > limit && (
            <button type="button" className="chip-more" onClick={() => setShowAll(false)}>
              收起部分选项
            </button>
          )}
        </>
      )}
    </div>
  )
}
