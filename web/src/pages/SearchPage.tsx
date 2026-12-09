import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import type { OperatorLite } from '../api/types'
import { FacetGroup } from '../components/FacetGroup'
import { OperatorCard } from '../components/OperatorCard'
import { OperatorTable } from '../components/OperatorTable'
import {
  DIM_BY_KEY,
  SORTS,
  activeCount,
  cycleChip,
  emptyFilter,
  facetCounts,
  fromSearchParams,
  matches,
  removeChip,
  sortOps,
  toSearchParams,
  type FilterState,
  type SortKey,
} from '../state/filters'

const RARITY_ORDER = ['6', '5', '4', '3', '2', '1']
const EXAM_ORDER = ['卓越', '优良', '标准', '普通', '缺陷', '■■', '未检测']

const SECTIONS: { title: string; dims: { key: string; defaultOpen?: boolean; limit?: number }[] }[] = [
  {
    title: '基础与版本',
    dims: [
      { key: 'rarity', defaultOpen: true, limit: 6 },
      { key: 'profession', defaultOpen: true, limit: 8 },
      { key: 'sub', limit: 12 },
      { key: 'position', limit: 6 },
      { key: 'year', limit: 10 },
    ],
  },
  {
    title: '剧情与获取',
    dims: [
      { key: 'flag', defaultOpen: true, limit: 8 },
      { key: 'acq', limit: 10 },
      { key: 'tag', limit: 12 },
    ],
  },
  {
    title: '档案与体检',
    dims: [
      { key: 'faction', limit: 10 },
      { key: 'race', limit: 10 },
      { key: 'birthplace', limit: 10 },
      { key: 'gender', limit: 6 },
      { key: 'infected', limit: 6 },
      { key: 'arts', limit: 8 },
      { key: 'combat', limit: 8 },
      { key: 'strength', limit: 8 },
      { key: 'mobility', limit: 8 },
      { key: 'resilience', limit: 8 },
      { key: 'tactics', limit: 8 },
    ],
  },
]

function orderValues(dimKey: string, counts: Map<string, number>, allValues: string[]): string[] {
  if (dimKey === 'rarity') return RARITY_ORDER.filter((v) => allValues.includes(v))
  if (dimKey === 'year') return [...allValues].sort((a, b) => b.localeCompare(a))
  if (['arts', 'combat', 'strength', 'mobility', 'resilience', 'tactics'].includes(dimKey)) {
    return [...allValues].sort((a, b) => {
      const ia = EXAM_ORDER.indexOf(a)
      const ib = EXAM_ORDER.indexOf(b)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
  }
  return [...allValues].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b, 'zh-Hans-CN'))
}

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [ops, setOps] = useState<OperatorLite[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)

  const filter = useMemo(() => fromSearchParams(searchParams), [searchParams])

  const updateFilter = (next: FilterState) => {
    setSearchParams(toSearchParams(next), { replace: true })
  }

  useEffect(() => {
    let alive = true
    api
      .operators()
      .then((data) => {
        if (alive) setOps(data)
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : '加载干员数据失败')
      })
    return () => {
      alive = false
    }
  }, [])

  // 每个维度在全量数据中的候选全集
  const allValuesByDim = useMemo(() => {
    if (!ops) return {} as Record<string, string[]>
    const map: Record<string, Set<string>> = {}
    for (const op of ops) {
      for (const dim of Object.values(DIM_BY_KEY)) {
        map[dim.key] ??= new Set()
        for (const v of dim.get(op)) map[dim.key].add(v)
      }
    }
    return Object.fromEntries(Object.entries(map).map(([k, s]) => [k, [...s]]))
  }, [ops])

  const filtered = useMemo(() => {
    if (!ops) return []
    return sortOps(
      ops.filter((op) => matches(op, filter)),
      filter.sort,
    )
  }, [ops, filter])

  const uniqueCount = useMemo(() => new Set(filtered.map((o) => o.canonical_operator_id)).size, [filtered])
  const countActive = activeCount(filter)

  const activeChips = useMemo(() => {
    const list: { dim: string; dimLabel: string; value: string; state: 'include' | 'exclude' }[] = []
    for (const [dim, m] of Object.entries(filter.chips)) {
      const label = DIM_BY_KEY[dim]?.label ?? dim
      for (const [value, state] of Object.entries(m)) {
        list.push({ dim, dimLabel: label, value, state })
      }
    }
    return list
  }, [filter.chips])

  return (
    <div className="search-workspace">
      <aside className={`filter-sidebar${drawerOpen ? ' is-open' : ''}`} aria-label="多维筛选面板">
        <div className="sidebar-head">
          <span className="sidebar-title">条件筛选</span>
          <div style={{ display: 'flex', gap: 6 }}>
            {countActive > 0 && (
              <button type="button" className="btn-ghost" onClick={() => updateFilter(emptyFilter())}>
                重置全部
              </button>
            )}
            {drawerOpen && (
              <button type="button" className="btn-accent" onClick={() => setDrawerOpen(false)}>
                完成
              </button>
            )}
          </div>
        </div>
        <p className="sidebar-hint">单击包含，再点排除，第三次取消；组间按「且」叠加。</p>

        {ops &&
          SECTIONS.map((sec) => (
            <div className="facet-section" key={sec.title}>
              <div className="facet-section-title">{sec.title}</div>
              {sec.dims.map(({ key, defaultOpen, limit }) => {
                const dim = DIM_BY_KEY[key]
                const counts = facetCounts(ops, filter, key)
                const values = orderValues(key, counts, allValuesByDim[key] ?? [])
                return (
                  <FacetGroup
                    key={key}
                    title={dim.label}
                    defaultOpen={defaultOpen}
                    limit={limit}
                    multi={dim.multi}
                    isAnd={Boolean(filter.and[key])}
                    onToggleAnd={() => {
                      const nextAnd = { ...filter.and, [key]: !filter.and[key] }
                      if (!nextAnd[key]) delete nextAnd[key]
                      updateFilter({ ...filter, and: nextAnd })
                    }}
                    selected={filter.chips[key] ?? {}}
                    onToggle={(v) => updateFilter(cycleChip(filter, key, v))}
                    options={values.map((v) => ({
                      value: v,
                      label: key === 'rarity' ? `${v}星` : v,
                      count: counts.get(v) ?? 0,
                    }))}
                  />
                )
              })}
            </div>
          ))}

        {/* 数值与日期范围筛选 */}
        <div className="facet-section">
          <div className="facet-section-title">数值与日期区间</div>
          <div className="facet-group">
            <div style={{ fontSize: 13, fontWeight: 500 }}>满潜部署费用</div>
            <div className="range-row">
              <input
                type="number"
                min={0}
                max={40}
                placeholder="最低"
                aria-label="最低满潜部署费用"
                className="range-input num"
                value={filter.costMin}
                onChange={(e) => updateFilter({ ...filter, costMin: e.target.value })}
              />
              <span style={{ color: 'var(--text-muted)' }}>至</span>
              <input
                type="number"
                min={0}
                max={40}
                placeholder="最高"
                aria-label="最高满潜部署费用"
                className="range-input num"
                value={filter.costMax}
                onChange={(e) => updateFilter({ ...filter, costMax: e.target.value })}
              />
            </div>
          </div>

          <div className="facet-group">
            <div style={{ fontSize: 13, fontWeight: 500 }}>常态阻挡数</div>
            <div className="facet-chips">
              {['0', '1', '2', '3'].map((b) => (
                <button
                  key={b}
                  type="button"
                  className={`chip${filter.block === b ? ' is-include' : ''}`}
                  aria-pressed={filter.block === b}
                  onClick={() => updateFilter({ ...filter, block: filter.block === b ? '' : b })}
                >
                  阻挡 {b}
                </button>
              ))}
            </div>
          </div>

          <div className="facet-group">
            <div style={{ fontSize: 13, fontWeight: 500 }}>国服实装日期</div>
            <div className="range-row">
              <input
                type="date"
                aria-label="起始实装日期"
                className="range-input"
                value={filter.dateFrom}
                onChange={(e) => updateFilter({ ...filter, dateFrom: e.target.value })}
              />
              <span style={{ color: 'var(--text-muted)' }}>至</span>
              <input
                type="date"
                aria-label="截止实装日期"
                className="range-input"
                value={filter.dateTo}
                onChange={(e) => updateFilter({ ...filter, dateTo: e.target.value })}
              />
            </div>
          </div>
        </div>
      </aside>

      <main className="results-pane">
        <div className="toolbar">
          <button type="button" className="mobile-filter-btn" onClick={() => setDrawerOpen(true)}>
            筛选{countActive > 0 ? ` (${countActive})` : ''}
          </button>

          <div className="search-box">
            <input
              type="search"
              className="search-input"
              placeholder="输入干员中文代号或英文代号搜索…"
              aria-label="搜索干员代号"
              value={filter.q}
              onChange={(e) => updateFilter({ ...filter, q: e.target.value })}
            />
            {filter.q && (
              <button
                type="button"
                className="search-clear"
                aria-label="清空搜索词"
                onClick={() => updateFilter({ ...filter, q: '' })}
              >
                ×
              </button>
            )}
          </div>

          <div className="toolbar-controls">
            <select
              className="sort-select"
              aria-label="排序方式"
              value={filter.sort}
              onChange={(e) => updateFilter({ ...filter, sort: e.target.value as SortKey })}
            >
              {SORTS.map((s) => (
                <option key={s.key} value={s.key}>
                  按{s.label}排序
                </option>
              ))}
            </select>

            <div className="view-switch" role="group" aria-label="视图切换">
              <button
                type="button"
                className={`view-btn${filter.view === 'grid' ? ' active' : ''}`}
                aria-pressed={filter.view === 'grid'}
                onClick={() => updateFilter({ ...filter, view: 'grid' })}
              >
                卡片
              </button>
              <button
                type="button"
                className={`view-btn${filter.view === 'table' ? ' active' : ''}`}
                aria-pressed={filter.view === 'table'}
                onClick={() => updateFilter({ ...filter, view: 'table' })}
              >
                表格
              </button>
            </div>
          </div>
        </div>

        <div className="status-bar">
          <div className="result-count">
            {ops ? (
              <>
                <strong>{filtered.length}</strong> 条战斗记录（去重{' '}
                <span className="num" style={{ color: 'var(--text-primary)' }}>
                  {uniqueCount}
                </span>{' '}
                名干员）
              </>
            ) : (
              '正在读取干员索引…'
            )}
          </div>

          {countActive > 0 && (
            <div className="active-bar">
              {activeChips.map((item) => (
                <span
                  key={`${item.dim}:${item.value}`}
                  className={`active-pill${item.state === 'exclude' ? ' is-exclude' : ''}`}
                >
                  {item.state === 'exclude' ? '排除 ' : ''}
                  {item.dimLabel}：{item.dim === 'rarity' ? `${item.value}星` : item.value}
                  <button
                    type="button"
                    aria-label={`移除条件 ${item.dimLabel} ${item.value}`}
                    onClick={() => updateFilter(removeChip(filter, item.dim, item.value))}
                  >
                    ×
                  </button>
                </span>
              ))}
              <button type="button" className="btn-ghost" onClick={() => updateFilter(emptyFilter())}>
                清空全部
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="error-box" role="alert">
            无法加载干员列表：{error}。请确认本地后端 `python -m arknights_web` 正在运行。
          </div>
        )}

        {!ops && !error && (
          <div className="skeleton-grid" aria-busy="true">
            {Array.from({ length: 18 }).map((_, i) => (
              <div className="skeleton-card" key={i} />
            ))}
          </div>
        )}

        {ops && filtered.length === 0 && (
          <div className="empty-box">
            <p style={{ marginTop: 0 }}>没有干员同时满足当前筛选条件。</p>
            <button type="button" className="btn-accent" onClick={() => updateFilter(emptyFilter())}>
              清除所有条件
            </button>
          </div>
        )}

        {ops && filtered.length > 0 && (
          filter.view === 'grid' ? (
            <div className="op-grid">
              {filtered.map((op) => (
                <OperatorCard key={op.char_id} op={op} />
              ))}
            </div>
          ) : (
            <OperatorTable ops={filtered} />
          )
        )}
      </main>
    </div>
  )
}
