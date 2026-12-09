interface Props {
  min: number
  max: number
  valueMin: number
  valueMax: number
  unit?: string
  onChange: (nextMin: number, nextMax: number) => void
  onReset: () => void
}

/**
 * 双节点范围滑块：用于满潜部署费用等数值区间拖动筛选
 */
export function DualRangeSlider({ min, max, valueMin, valueMax, unit = '费', onChange, onReset }: Props) {
  const span = Math.max(1, max - min)
  const leftPct = ((valueMin - min) / span) * 100
  const rightPct = ((valueMax - min) / span) * 100
  const isFiltered = valueMin > min || valueMax < max

  return (
    <div className="dual-slider-wrap">
      <div className="dual-slider-head">
        <span className="dual-slider-readout num">
          {valueMin} – {valueMax} {unit}
        </span>
        {isFiltered && (
          <button type="button" className="sub-drawer-close" onClick={onReset}>
            重置
          </button>
        )}
      </div>

      <div className="dual-slider-track-box">
        <div className="dual-slider-track" />
        <div
          className="dual-slider-fill"
          style={{ left: `${leftPct}%`, width: `${Math.max(0, rightPct - leftPct)}%` }}
        />
        <input
          type="range"
          min={min}
          max={max}
          value={valueMin}
          aria-label="最低满潜部署费用"
          className="dual-slider-input"
          style={{ zIndex: valueMin > max - 4 ? 5 : 3 }}
          onChange={(e) => {
            const v = Math.min(Number(e.target.value), valueMax)
            onChange(v, valueMax)
          }}
        />
        <input
          type="range"
          min={min}
          max={max}
          value={valueMax}
          aria-label="最高满潜部署费用"
          className="dual-slider-input"
          style={{ zIndex: 4 }}
          onChange={(e) => {
            const v = Math.max(Number(e.target.value), valueMin)
            onChange(valueMin, v)
          }}
        />
      </div>

      <div className="dual-slider-ticks num">
        <span>{min}</span>
        <span>{Math.round((min + max) / 2)}</span>
        <span>{max}</span>
      </div>
    </div>
  )
}
