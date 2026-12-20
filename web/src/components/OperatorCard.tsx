import { memo, type MouseEvent } from 'react'
import { Link } from 'react-router-dom'
import { avatarUrl } from '../api/client'
import type { OperatorLite } from '../api/types'
import { ClassIcon } from './ClassIcon'

function isPlainLeftClick(e: MouseEvent<HTMLAnchorElement>): boolean {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
}

/** 标准干员档案卡片（字号饱满、展示职业/分支/满潜费/阻挡/主线/限定/赠送标识） */
export const OperatorCard = memo(function OperatorCard({
  op,
  onOpenModal,
}: {
  op: OperatorLite
  onOpenModal?: (charId: string) => void
}) {
  const src = avatarUrl(op.avatar_path)
  const rarityColor = `var(--rarity-${op.rarity_num})`
  const rarityOnDark = `var(--rarity-on-dark-${op.rarity_num})`
  const isFreeOnly = op.acq_tier1 === '赠送（非抽取）'
  const to = `/operator/${encodeURIComponent(op.char_id)}`

  return (
    <Link
      to={to}
      className="op-card"
      onClick={(e) => {
        if (onOpenModal && isPlainLeftClick(e)) {
          e.preventDefault()
          onOpenModal(op.char_id)
        }
      }}
    >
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
          <ClassIcon profession={op.profession} size={14} />
          <span>{op.profession}</span>
        </span>
        <span className="op-rarity-tag" style={{ color: rarityOnDark }}>
          ★{op.rarity_num}
        </span>
      </div>
      <div className="op-rarity-strip" style={{ background: rarityColor }} />
      <div className="op-card-body">
        <div className="op-name-row">
          <span className="op-name" title={op.code_name}>{op.code_name}</span>
          <span className="op-cost-pill num">
            {op.max_pot_dp_cost}费 · 阻{op.max_pot_block}
          </span>
        </div>
        <span className="op-sub" title={op.sub_profession}>{op.sub_profession}</span>
        <div className="op-badges">
          {op.is_limited && <span className="mini-badge limited">限定</span>}
          {op.is_limited_companion && <span className="mini-badge companion">限定陪跑</span>}
          {op.is_collab && <span className="mini-badge collab">联动</span>}
          {op.main_story_appeared && <span className="mini-badge main-story">主线</span>}
          {isFreeOnly && <span className="mini-badge free">赠送/商店</span>}
          {op.is_alter && <span className="mini-badge">异格</span>}
        </div>
      </div>
    </Link>
  )
})

/** 紧凑头像墙卡片（单屏容纳更多干员，适合快速浏览） */
export const CompactOperatorCard = memo(function CompactOperatorCard({
  op,
  onOpenModal,
}: {
  op: OperatorLite
  onOpenModal?: (charId: string) => void
}) {
  const src = avatarUrl(op.avatar_path)
  const rarityColor = `var(--rarity-${op.rarity_num})`
  const rarityOnDark = `var(--rarity-on-dark-${op.rarity_num})`
  const to = `/operator/${encodeURIComponent(op.char_id)}`

  return (
    <Link
      to={to}
      className="op-compact-card"
      title={`${op.code_name}（★${op.rarity_num} ${op.profession}/${op.sub_profession}）`}
      onClick={(e) => {
        if (onOpenModal && isPlainLeftClick(e)) {
          e.preventDefault()
          onOpenModal(op.char_id)
        }
      }}
    >
      {src ? (
        <img src={src} alt={op.code_name} width={112} height={112} loading="lazy" decoding="async" />
      ) : (
        <div className="op-avatar-fallback">{op.code_name.slice(0, 2)}</div>
      )}
      <span className="op-compact-class">
        <ClassIcon profession={op.profession} size={13} />
      </span>
      <div className="op-compact-foot">
        <span className="op-compact-name">{op.code_name}</span>
        <span className="op-compact-star" style={{ color: rarityOnDark }}>
          ★{op.rarity_num}
        </span>
      </div>
      <div className="op-compact-strip" style={{ background: rarityColor }} />
    </Link>
  )
})
