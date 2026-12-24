import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Link } from 'react-router-dom'
import { avatarUrl } from '../api/client'
import type { OperatorLite } from '../api/types'
import { matchOperatorsByQuery, type OperatorMatchResult } from '../utils/operatorMatch'

export interface OperatorQuickSuggestProps {
  ops: OperatorLite[]
  query: string
  selectedOp: OperatorLite | null
  mode: 'voice' | 'story'
  onSelectOperator: (op: OperatorLite) => void
  onJumpDirect?: (op: OperatorLite) => void
  inputRef?: RefObject<HTMLInputElement | null>
  isFocused: boolean
  onDismiss?: () => void
}

/**
 * 干员昵称定向建议浮层：
 * 当用户输入干员代号、英文名或社区昵称（如「小羊」「42」「水陈」「叔叔」）时弹出，
 * 支持键盘上下选择、Enter 锁定定向搜索，以及右侧直达对应干员配音/剧情页。
 */
export function OperatorQuickSuggest({
  ops,
  query,
  selectedOp,
  mode,
  onSelectOperator,
  onJumpDirect,
  inputRef,
  isFocused,
  onDismiss,
}: OperatorQuickSuggestProps) {
  const [activeIndex, setActiveIndex] = useState(0)
  const containerRef = useRef<HTMLDivElement | null>(null)

  const matches = useMemo<OperatorMatchResult[]>(() => {
    if (!query.trim()) return []
    return matchOperatorsByQuery(ops, query, {
      limit: 7,
      dedupeByPerson: mode === 'story',
    }).filter((m) => !selectedOp || m.op.char_id !== selectedOp.char_id)
  }, [ops, query, mode, selectedOp])

  const open = isFocused && matches.length > 0

  useEffect(() => {
    setActiveIndex(0)
  }, [query, matches.length])

  useEffect(() => {
    const el = inputRef?.current
    if (!el || !open) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIndex((prev) => (prev + 1) % matches.length)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIndex((prev) => (prev - 1 + matches.length) % matches.length)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        onDismiss?.()
      } else if (e.key === 'Enter' && matches[activeIndex]) {
        // 仅在浮层聚焦且有明确高亮项时支持回车快速定向；保留按住 Shift 回车为普通检索
        if (e.shiftKey) return
        e.preventDefault()
        onSelectOperator(matches[activeIndex].op)
      }
    }
    el.addEventListener('keydown', onKeyDown)
    return () => el.removeEventListener('keydown', onKeyDown)
  }, [inputRef, open, matches, activeIndex, onSelectOperator, onDismiss])

  if (!open) return null

  const actionLabel = mode === 'voice' ? '只搜索该干员语音' : '只看该干员剧情'
  const directLabel = mode === 'voice' ? '直达配音试听 ↗' : '全部登场 ↗'

  return (
    <div
      ref={containerRef}
      className="op-suggest-popover"
      role="listbox"
      aria-label={mode === 'voice' ? '干员语音定向建议' : '干员剧情定向建议'}
      onMouseDown={(e) => {
        // 阻止点击浮层时先触发 input blur 导致面板提前消失
        e.preventDefault()
      }}
    >
      <div className="op-suggest-head">
        <span className="mono">TARGET // OPERATOR</span>
        <span>匹配到 {matches.length} 位干员 · 可点击定向筛选</span>
      </div>

      <div className="op-suggest-list">
        {matches.map((m, idx) => {
          const src = avatarUrl(m.op.avatar_path)
          const isActive = idx === activeIndex
          return (
            <div
              key={m.op.char_id}
              role="option"
              aria-selected={isActive}
              className={`op-suggest-item${isActive ? ' is-active' : ''}`}
              onMouseEnter={() => setActiveIndex(idx)}
            >
              <button
                type="button"
                className="op-suggest-main"
                onClick={() => onSelectOperator(m.op)}
              >
                {src ? (
                  <img src={src} alt="" width={36} height={36} />
                ) : (
                  <span className="op-suggest-fallback">{m.op.code_name.slice(0, 2)}</span>
                )}
                <span className="op-suggest-info">
                  <span className="op-suggest-name-row">
                    <strong>{m.op.code_name}</strong>
                    <span className="op-suggest-meta num">
                      {m.op.rarity_num}★ · {m.op.profession}
                    </span>
                    {m.matchField === 'alias' && m.matchedAlias && (
                      <span className="op-suggest-alias">昵称 · {m.matchedAlias}</span>
                    )}
                    {m.matchField === 'appellation' && m.op.appellation && (
                      <span className="op-suggest-alias">{m.op.appellation}</span>
                    )}
                  </span>
                  <span className="op-suggest-sub">{actionLabel}</span>
                </span>
              </button>

              {onJumpDirect && (
                <button
                  type="button"
                  className="op-suggest-jump"
                  onClick={() => onJumpDirect(m.op)}
                >
                  {directLabel}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

export interface TargetedOperatorBannerProps {
  op: OperatorLite
  mode: 'voice' | 'story'
  onClear: () => void
}

/**
 * 已锁定定向干员时的紧凑状态条，支持直达干员详情页语音/剧情标签页或一键解除定向。
 */
export function TargetedOperatorBanner({ op, mode, onClear }: TargetedOperatorBannerProps) {
  const src = avatarUrl(op.avatar_path)
  const targetUrl =
    mode === 'voice'
      ? `/operator/${encodeURIComponent(op.char_id)}?tab=voices`
      : `/operator/${encodeURIComponent(op.char_id)}?tab=story`

  return (
    <div className="targeted-op-bar" role="status">
      <div className="targeted-op-left">
        {src ? (
          <img src={src} alt={op.code_name} width={28} height={28} />
        ) : (
          <span className="op-suggest-fallback op-suggest-fallback--sm">{op.code_name.slice(0, 2)}</span>
        )}
        <div className="targeted-op-text">
          <span className="targeted-op-tag mono">{mode === 'voice' ? 'VOICE TARGET' : 'STORY TARGET'}</span>
          <strong>{op.code_name}</strong>
          <span className="targeted-op-desc">
            {mode === 'voice' ? '当前仅检索该干员的语音台词' : '当前仅检索该干员登场的剧情与台词'}
          </span>
        </div>
      </div>

      <div className="targeted-op-actions">
        <Link to={targetUrl} className="btn-ghost targeted-op-link">
          {mode === 'voice' ? '前往配音试听 ↗' : '干员全剧情 ↗'}
        </Link>
        <button type="button" className="targeted-op-clear" onClick={onClear} aria-label="清除定向干员">
          解除定向 ×
        </button>
      </div>
    </div>
  )
}
