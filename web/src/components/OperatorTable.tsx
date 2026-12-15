import { Link, useLocation } from 'react-router-dom'
import { avatarUrl } from '../api/client'
import type { OperatorLite } from '../api/types'
import { ClassIcon } from './ClassIcon'

export function OperatorTable({ ops }: { ops: OperatorLite[] }) {
  const location = useLocation()
  return (
    <div className="table-wrap">
      <table className="op-table">
        <thead>
          <tr>
            <th>干员</th>
            <th>星级</th>
            <th>职业 / 分支</th>
            <th>阵营</th>
            <th>种族</th>
            <th>满潜费</th>
            <th>阻挡</th>
            <th>满级生命</th>
            <th>满级攻击</th>
            <th>满级防御</th>
            <th>源石技艺</th>
            <th>主线</th>
            <th>实装日期</th>
          </tr>
        </thead>
        <tbody>
          {ops.map((op) => {
            const src = avatarUrl(op.avatar_path)
            return (
              <tr key={op.char_id}>
                <td>
                  <div className="table-op-cell">
                    {src && (
                      <img
                        className="table-avatar"
                        src={src}
                        alt=""
                        width={36}
                        height={36}
                        loading="lazy"
                      />
                    )}
                    <div>
                      <Link
                        to={`/operator/${encodeURIComponent(op.char_id)}`}
                        state={{ backgroundLocation: location }}
                        className="table-op-link"
                      >
                        {op.code_name}
                      </Link>
                      {op.appellation && <span className="table-en">{op.appellation}</span>}
                    </div>
                  </div>
                </td>
                <td className="num" style={{ color: `var(--rarity-${op.rarity_num})`, fontWeight: 700 }}>
                  ★{op.rarity_num}
                </td>
                <td>
                  <span className="table-prof-cell">
                    <ClassIcon profession={op.profession} size={16} />
                    <span>
                      {op.profession} / {op.sub_profession}
                    </span>
                  </span>
                </td>
                <td>{op.faction}</td>
                <td>{op.race}</td>
                <td className="num">{op.max_pot_dp_cost}</td>
                <td className="num">{op.max_pot_block}</td>
                <td className="num">{op.max_hp}</td>
                <td className="num">{op.max_atk}</td>
                <td className="num">{op.max_def}</td>
                <td
                  style={{
                    color: op.exam_originium_arts_assimilation.includes('■') ? 'var(--warn)' : undefined,
                  }}
                >
                  {op.exam_originium_arts_assimilation}
                </td>
                <td style={{ color: op.main_story_appeared ? 'var(--accent)' : 'var(--text-muted)' }}>
                  {op.main_story_appeared ? '登场' : '—'}
                </td>
                <td className="num" style={{ color: 'var(--text-secondary)' }}>
                  {op.cn_release_date ?? '—'}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
