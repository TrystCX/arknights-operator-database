import { Link } from 'react-router-dom'
import { avatarUrl } from '../api/client'
import type { OperatorLite } from '../api/types'
import { ClassIcon } from './ClassIcon'

export function OperatorCard({ op }: { op: OperatorLite }) {
  const src = avatarUrl(op.avatar_path)
  const rarityColor = `var(--rarity-${op.rarity_num})`

  return (
    <Link to={`/operator/${encodeURIComponent(op.char_id)}`} className="op-card">
      <div className="op-avatar-box">
        {src ? (
          <img
            className="op-avatar"
            src={src}
            alt={op.code_name}
            width={160}
            height={160}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="op-avatar-fallback">{op.code_name.slice(0, 2)}</div>
        )}
        <span className="op-class-badge" title={`${op.profession} / ${op.sub_profession}`}>
          <ClassIcon profession={op.profession} size={13} />
        </span>
        <span className="op-rarity-tag" style={{ color: rarityColor }}>
          ★{op.rarity_num}
        </span>
      </div>
      <div className="op-rarity-strip" style={{ background: rarityColor }} />
      <div className="op-card-body">
        <div className="op-name-row">
          <span className="op-name">{op.code_name}</span>
          <span className="num" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {op.max_pot_dp_cost}费
          </span>
        </div>
        <span className="op-sub">
          {op.profession} / {op.sub_profession}
        </span>
        <div className="op-badges">
          {op.main_story_appeared && <span className="mini-badge main-story">主线</span>}
          {op.is_limited && <span className="mini-badge limited">{op.is_collab ? '联动' : '限定'}</span>}
          {op.is_alter && <span className="mini-badge">异格</span>}
        </div>
      </div>
    </Link>
  )
}
