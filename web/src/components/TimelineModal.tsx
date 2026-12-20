import { useEffect, useMemo, useState } from 'react'
import { avatarUrl } from '../api/client'
import type { TimelineEvent } from '../api/types'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'

const TYPE_LABEL: Record<string, string> = {
  main: '主线',
  limited: '限定',
  collab: '联动',
  ss: 'SS',
  mini: '故事集',
  standard: '常规',
}

interface Props {
  open: boolean
  loading?: boolean
  events: TimelineEvent[]
  dateFrom: string
  dateTo: string
  onApply: (from: string, to: string) => void
  onClose: () => void
}

/**
 * 明日方舟编年史矩阵弹窗：
 * - 按 2019–2026 年份分块展示全部 115 个实装节点
 * - 两点定区间：第 1 次点定起点，悬停任意节点实时高亮区间带，第 2 次点定终点（自动对齐先后）
 * - 支持点年份标题一键选中全年、支持搜活动名或当期干员名定位
 */
export function TimelineModal({ open, loading = false, events, dateFrom, dateTo, onApply, onClose }: Props) {
  useBodyScrollLock(open)
  const [search, setSearch] = useState('')
  const [anchor, setAnchor] = useState<string | null>(null)
  const [hoverDate, setHoverDate] = useState<string | null>(null)
  const [draftFrom, setDraftFrom] = useState(dateFrom)
  const [draftTo, setDraftTo] = useState(dateTo)

  useEffect(() => {
    if (open) {
      setDraftFrom(dateFrom)
      setDraftTo(dateTo)
      setAnchor(null)
      setHoverDate(null)
      setSearch('')
    }
  }, [open, dateFrom, dateTo])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const years = useMemo(() => {
    const map = new Map<string, TimelineEvent[]>()
    const q = search.trim().toLowerCase()
    for (const ev of events) {
      if (q) {
        const hitTitle = ev.title.toLowerCase().includes(q)
        const hitDate = ev.release_date.includes(q)
        const hitOp = ev.operator_names.some((n) => n.toLowerCase().includes(q))
        if (!hitTitle && !hitDate && !hitOp) continue
      }
      const list = map.get(ev.year) ?? []
      list.push(ev)
      map.set(ev.year, list)
    }
    return [...map.entries()]
  }, [events, search])

  // 当前预览区间（悬停时实时显示连通带）
  const [previewFrom, previewTo] = useMemo(() => {
    if (anchor && hoverDate) {
      return anchor <= hoverDate ? [anchor, hoverDate] : [hoverDate, anchor]
    }
    if (anchor) return [anchor, anchor]
    return [draftFrom, draftTo]
  }, [anchor, hoverDate, draftFrom, draftTo])

  const previewStats = useMemo(() => {
    let nodes = 0
    let ops = 0
    for (const ev of events) {
      if (previewFrom && ev.release_date < previewFrom) continue
      if (previewTo && ev.release_date > previewTo) continue
      nodes++
      ops += ev.operator_count
    }
    return { nodes, ops }
  }, [events, previewFrom, previewTo])

  const handleNodeClick = (date: string) => {
    if (!anchor) {
      setAnchor(date)
      setDraftFrom(date)
      setDraftTo(date)
    } else {
      const [a, b] = anchor <= date ? [anchor, date] : [date, anchor]
      setDraftFrom(a)
      setDraftTo(b)
      setAnchor(null)
      setHoverDate(null)
    }
  }

  const selectWholeYear = (yearEvents: TimelineEvent[]) => {
    if (!yearEvents.length) return
    setAnchor(null)
    setHoverDate(null)
    setDraftFrom(yearEvents[0].release_date)
    setDraftTo(yearEvents[yearEvents.length - 1].release_date)
  }

  const scrollToYear = (year: string) => {
    document.getElementById(`tl-year-${year}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (!open) return null

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="明日方舟编年史节点选择"
      onClick={onClose}
    >
      <div className="tl-modal" onClick={(e) => e.stopPropagation()}>
        <header className="tl-modal-head">
          <div>
            <div className="rhine-kicker mono">SCIEN // CHRONOLOGY MATRIX</div>
            <h2 className="tl-modal-title">明日方舟编年史节点区间</h2>
            <p className="tl-modal-sub">
              {anchor
                ? `已选起点 ${anchor}，请点击另一个活动确定终点（前后顺序自动对齐）`
                : '点击任意两个活动节点即可框选这期间实装的全部干员；点击年份标题可选中全年。'}
            </p>
          </div>
          <div className="tl-modal-actions">
            <div className="tl-preview-count">
              覆盖 <strong className="num">{previewStats.nodes}</strong> 个版本 /{' '}
              <strong className="num">{previewStats.ops}</strong> 名干员
            </div>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => {
                setAnchor(null)
                setDraftFrom('')
                setDraftTo('')
              }}
            >
              清空区间
            </button>
            <button
              type="button"
              className="btn-accent"
              onClick={() => {
                onApply(draftFrom, draftTo)
                onClose()
              }}
            >
              应用区间
            </button>
            <button type="button" className="btn-ghost" onClick={onClose}>
              关闭
            </button>
          </div>
        </header>

        <div className="tl-modal-bar">
          <div className="tl-year-nav">
            {years.map(([y]) => (
              <button key={y} type="button" className="tl-year-jump num" onClick={() => scrollToYear(y)}>
                {y}
              </button>
            ))}
          </div>

          <div className="tl-legend">
            {(['main', 'limited', 'collab', 'ss', 'mini', 'standard'] as const).map((t) => (
              <span key={t} className={`tl-legend-item type-${t}`}>
                <i />
                {TYPE_LABEL[t]}
              </span>
            ))}
            <span className="tl-legend-item type-free">
              <i />
              绿底头像=赠送/商店
            </span>
          </div>

          <input
            type="search"
            className="tl-search"
            placeholder="搜活动名、年份或当期干员…"
            aria-label="搜索编年史活动或干员"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="tl-modal-body">
          {loading && events.length === 0 && <div className="empty-box">正在载入编年史版本节点…</div>}
          {!loading && years.length === 0 && <div className="empty-box">未找到匹配的编年史活动节点。</div>}
          {years.map(([year, list]) => (
            <section className="tl-year-block" id={`tl-year-${year}`} key={year}>
              <div className="tl-year-head">
                <button
                  type="button"
                  className="tl-year-btn"
                  title={`点击一键选中 ${year} 全年实装干员`}
                  onClick={() => selectWholeYear(list)}
                >
                  <span className="num tl-year-num">{year}</span>
                  <span className="tl-year-meta">{list.length} 个实装节点 · 点此选全年</span>
                </button>
              </div>

              <div className="tl-node-grid">
                {list.map((ev) => {
                  const isStart = Boolean(previewFrom && ev.release_date === previewFrom)
                  const isEnd = Boolean(previewTo && ev.release_date === previewTo)
                  const inRange =
                    Boolean(previewFrom || previewTo) &&
                    (!previewFrom || ev.release_date >= previewFrom) &&
                    (!previewTo || ev.release_date <= previewTo)

                  const cls = [
                    'tl-node',
                    `type-${ev.event_type}`,
                    inRange && 'in-range',
                    (isStart || isEnd) && 'is-edge',
                  ]
                    .filter(Boolean)
                    .join(' ')

                  return (
                    <button
                      key={ev.release_date}
                      type="button"
                      className={cls}
                      onClick={() => handleNodeClick(ev.release_date)}
                      onMouseEnter={() => {
                        if (anchor) setHoverDate(ev.release_date)
                      }}
                      title={`${ev.release_date} ${ev.title}：${ev.operator_names.join('、')}`}
                    >
                      <div className="tl-node-top">
                        <span className="tl-node-date num">
                          {ev.month_day} · 共 {ev.operator_count} 人
                        </span>
                        <span className={`tl-type-tag type-${ev.event_type}`}>
                          {TYPE_LABEL[ev.event_type] ?? ev.event_type}
                        </span>
                      </div>
                      <div className="tl-node-title">{ev.title}</div>
                      <div className="tl-node-bottom">
                        <div className="tl-node-avatars">
                          {ev.rep_operators.slice(0, 6).map((r) => {
                            const src = avatarUrl(r.avatar_path)
                            const isFree = r.acq_tier1 === '赠送（非抽取）'
                            return src ? (
                              <span
                                key={r.char_id}
                                className={`tl-av-wrap${isFree ? ' is-free' : ''}`}
                                title={`${r.code_name}（★${r.rarity_num}${r.acq_tier1 ? ` · ${r.acq_tier1}` : ''}）`}
                              >
                                <img src={src} alt={r.code_name} width={36} height={36} loading="lazy" />
                              </span>
                            ) : null
                          })}
                          {ev.operator_count > 6 && (
                            <span className="tl-av-more num">+{ev.operator_count - 6}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
