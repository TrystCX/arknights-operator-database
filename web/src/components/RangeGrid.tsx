import type { RangeCell } from '../api/types'

interface RangeGridProps {
  baseCells: RangeCell[]
  addedCells?: RangeCell[]
  rangeId?: string | null
  label?: string
  compact?: boolean
}

export function RangeGrid({ baseCells, addedCells = [], rangeId, label, compact = false }: RangeGridProps) {
  const all = [...baseCells, ...addedCells]
  if (all.length === 0) {
    return (
      <div className={`range-grid-wrap${compact ? ' is-compact' : ''}`}>
        <div className="range-grid-empty">无攻击范围</div>
      </div>
    )
  }

  let minRow = 0
  let maxRow = 0
  let minCol = 0
  let maxCol = 0
  for (const c of all) {
    if (c.row < minRow) minRow = c.row
    if (c.row > maxRow) maxRow = c.row
    if (c.col < minCol) minCol = c.col
    if (c.col > maxCol) maxCol = c.col
  }

  const baseSet = new Set(baseCells.map((c) => `${c.row},${c.col}`))
  const addedSet = new Set(addedCells.map((c) => `${c.row},${c.col}`))

  // 游戏中 row 正数向上，故从 maxRow 递减渲染到 minRow
  const rows: number[] = []
  for (let r = maxRow; r >= minRow; r--) rows.push(r)
  const cols: number[] = []
  for (let c = minCol; c <= maxCol; c++) cols.push(c)

  return (
    <div className={`range-grid-wrap${compact ? ' is-compact' : ''}`}>
      {(label || rangeId) && (
        <div className="range-grid-head">
          <span className="range-grid-label">{label ?? '攻击范围'}</span>
          {rangeId && <span className="range-grid-code mono">{rangeId.toUpperCase()}</span>}
        </div>
      )}
      <div
        className="range-grid-matrix"
        style={{ gridTemplateColumns: `repeat(${cols.length}, var(--rg-cell))` }}
        role="img"
        aria-label={`${label ?? '攻击范围'}${addedCells.length > 0 ? `，含扩展 ${addedCells.length} 格` : ''}`}
      >
        {rows.map((r) =>
          cols.map((c) => {
            const key = `${r},${c}`
            const isOrigin = r === 0 && c === 0
            const isAdded = addedSet.has(key) && !isOrigin
            const isBase = baseSet.has(key) && !isOrigin
            const cls = isOrigin
              ? 'rg-cell is-origin'
              : isAdded
                ? 'rg-cell is-added'
                : isBase
                  ? 'rg-cell is-active'
                  : 'rg-cell is-empty'
            return <span key={key} className={cls} />
          }),
        )}
      </div>
      {!compact && (
        <div className="range-grid-legend">
          <span className="rg-legend-item">
            <i className="rg-dot is-origin" />
            自身
          </span>
          <span className="rg-legend-item">
            <i className="rg-dot is-active" />
            覆盖格
          </span>
          {addedCells.length > 0 && (
            <span className="rg-legend-item is-added">
              <i className="rg-dot is-added" />
              扩展 +{addedCells.length}
            </span>
          )}
        </div>
      )}
    </div>
  )
}
