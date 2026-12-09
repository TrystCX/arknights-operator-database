import type { OperatorDetail } from '../api/types'

const SCORE: Record<string, number> = {
  缺陷: 1,
  普通: 2,
  标准: 3,
  优良: 4,
  卓越: 5,
}

export function ExamBars({ op }: { op: OperatorDetail }) {
  const rows = [
    ['物理强度', op.exam_physical_strength],
    ['战场机动', op.exam_mobility],
    ['生理耐受', op.exam_physical_resilience],
    ['战术规划', op.exam_tactical_acumen],
    ['战斗技巧', op.exam_combat_skill],
    ['源石技艺适应性', op.exam_originium_arts_assimilation],
  ] as const

  const hasEncrypted = rows.some(([, v]) => v.includes('■') || v.includes('□'))

  return (
    <div>
      <div className="exam-list">
        {rows.map(([label, val]) => {
          const encrypted = val.includes('■') || val.includes('□')
          const score = SCORE[val] ?? 0
          return (
            <div className="exam-row" key={label}>
              <span className="exam-label">{label}</span>
              <div className="exam-segs" aria-hidden="true">
                {[1, 2, 3, 4, 5].map((i) => (
                  <span
                    key={i}
                    className={`exam-seg${encrypted ? ' encrypted' : i <= score ? ' filled' : ''}`}
                  />
                ))}
              </div>
              <span className={`exam-val${encrypted ? ' is-encrypted' : ''}`}>{val}</span>
            </div>
          )
        })}
      </div>
      {hasEncrypted && op.arts_special_type && op.arts_special_type !== '常规评级' && (
        <div className="exam-note">
          源石技艺特殊评级语义：<strong>{op.arts_special_type}</strong>
        </div>
      )}
    </div>
  )
}
