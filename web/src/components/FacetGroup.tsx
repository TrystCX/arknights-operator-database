import { useState } from 'react'
import type { ChipState } from '../state/filters'
import { RhineCollapse } from './RhineMotion'
import { TriStateChip } from './TriStateChip'

interface Option {
  value: string
  label?: string
  count: number
}

interface Props {
  title: string
  hint?: string
  options: Option[]
  selected: Record<string, ChipState>
  onInclude: (value: string) => void
  onExclude: (value: string) => void
  defaultOpen?: boolean
  compactFold?: boolean
  multi?: boolean
  isAnd?: boolean
  onToggleAnd?: () => void
}

export function FacetGroup({
  title,
  hint,
  options,
  selected,
  onInclude,
  onExclude,
  defaultOpen = true,
  compactFold = false,
  multi = false,
  isAnd = false,
  onToggleAnd,
}: Props) {
  const selectedKeys = Object.keys(selected)
  const hasSelected = selectedKeys.length > 0
  const [open, setOpen] = useState(defaultOpen || hasSelected)

  return (
    <div className={`facet-group${compactFold ? ' is-collapsed-card' : ''}`}>
      <div className="facet-group-head">
        <button type="button" className="facet-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="facet-caret">{open ? '▾' : '▸'}</span>
          <span>{title}</span>
          {hint && <span className="facet-hint">{hint}</span>}
          {hasSelected && <span className="facet-active-dot" aria-label="已选条件" />}
          {!open && (
            <span className="facet-summary-count num">
              {hasSelected ? `已选 ${selectedKeys.length} 项` : `${options.length} 项`}
            </span>
          )}
        </button>
        {open && multi && onToggleAnd && (
          <button
            type="button"
            className={`logic-switch${isAnd ? ' is-and' : ''}`}
            title={isAnd ? '当前组内多选为「且」（需全部满足），点击切换为「或」' : '当前组内多选为「或」（满足任一），点击切换为「且」'}
            onClick={onToggleAnd}
          >
            {isAnd ? '组内：且' : '组内：或'}
          </button>
        )}
      </div>

      <RhineCollapse open={open}>
        <div className="facet-group-body">
          <div className="facet-chips">
            {options.map((opt) => (
              <TriStateChip
                key={opt.value}
                label={opt.label ?? opt.value}
                count={opt.count}
                state={selected[opt.value]}
                onInclude={() => onInclude(opt.value)}
                onExclude={() => onExclude(opt.value)}
              />
            ))}
          </div>
        </div>
      </RhineCollapse>
    </div>
  )
}
