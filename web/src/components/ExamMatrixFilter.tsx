import { useState } from 'react'
import { useLongPressExclude } from '../hooks/useLongPressExclude'
import { toggleExclude, toggleInclude, type ChipState, type FilterState } from '../state/filters'

const EXAM_ROWS = [
  { key: 'strength', label: '物理强度' },
  { key: 'mobility', label: '战场机动' },
  { key: 'resilience', label: '生理耐受' },
  { key: 'tactics', label: '战术规划' },
  { key: 'combat', label: '战斗技巧' },
  { key: 'arts', label: '源石技艺' },
] as const

const GRADES = ['卓越', '优良', '标准', '普通', '缺陷', '■■', '未检测'] as const

const SHORT_GRADE: Record<string, string> = {
  未检测: '未检',
}

function ExamCellButton({
  rowLabel,
  grade,
  count,
  state,
  onInclude,
  onExclude,
}: {
  rowLabel: string
  grade: string
  count: number
  state?: ChipState
  onInclude: () => void
  onExclude: () => void
}) {
  const longPressHandlers = useLongPressExclude({ onInclude, onExclude })
  const cls = [
    'exam-cell-btn',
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
      aria-pressed={state === 'include' ? true : state === 'exclude' ? 'mixed' : false}
      title={`${rowLabel} · ${grade}（当前匹配 ${count} 条）｜左键/点按包含，右键/长按排除`}
      {...longPressHandlers}
    >
      {SHORT_GRADE[grade] ?? grade}
    </button>
  )
}
interface Props {
  filter: FilterState
  onChange: (next: FilterState) => void
  countsByDim: Record<string, Map<string, number>>
}

/**
 * 综合体检 6 项指标合并矩阵框：
 * - 将 物理强度/战场机动/生理耐受/战术规划/战斗技巧/源石技艺 合并在同一个框内
 * - 6 行紧凑评级表一眼全看见，支持左键包含/取消、右键排除/取消
 */
export function ExamMatrixFilter({ filter, onChange, countsByDim }: Props) {
  const activeExamCount = EXAM_ROWS.reduce(
    (sum, r) => sum + Object.keys(filter.chips[r.key] ?? {}).length,
    0,
  )
  const [open, setOpen] = useState(true)

  const clearAllExam = () => {
    const nextChips = { ...filter.chips }
    for (const r of EXAM_ROWS) delete nextChips[r.key]
    onChange({ ...filter, chips: nextChips })
  }

  return (
    <div className="facet-group exam-matrix-box">
      <div className="facet-group-head">
        <button type="button" className="facet-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          <span className="facet-caret">{open ? '▾' : '▸'}</span>
          <span>综合体检（6 项指标）</span>
          {activeExamCount > 0 && <span className="facet-active-dot" aria-label="已选体检条件" />}
          {!open && activeExamCount > 0 && (
            <span className="facet-summary-count num">已选 {activeExamCount} 项</span>
          )}
        </button>
        {activeExamCount > 0 && (
          <button type="button" className="sub-drawer-close" onClick={clearAllExam}>
            清空体检
          </button>
        )}
      </div>

      {open && (
        <div className="exam-matrix-table" role="group" aria-label="综合体检六项指标筛选">
          {EXAM_ROWS.map((row) => {
            const selected = filter.chips[row.key] ?? {}
            const counts = countsByDim[row.key] ?? new Map<string, number>()
            return (
              <div className="exam-matrix-row" key={row.key}>
                <span className="exam-matrix-label">{row.label}</span>
                <div className="exam-matrix-cells">
                  {GRADES.map((grade) => (
                    <ExamCellButton
                      key={grade}
                      rowLabel={row.label}
                      grade={grade}
                      count={counts.get(grade) ?? 0}
                      state={selected[grade]}
                      onInclude={() => onChange(toggleInclude(filter, row.key, grade))}
                      onExclude={() => onChange(toggleExclude(filter, row.key, grade))}
                    />
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
