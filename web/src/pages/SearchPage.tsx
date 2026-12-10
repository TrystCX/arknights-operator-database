import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import type { OperatorLite, TimelineEvent } from '../api/types'
import { DualRangeSlider } from '../components/DualRangeSlider'
import { FacetGroup } from '../components/FacetGroup'
import { CompactOperatorCard, OperatorCard } from '../components/OperatorCard'
import { OperatorTable } from '../components/OperatorTable'
import { ProfessionTreeFilter } from '../components/ProfessionTreeFilter'
import { TimelineModal } from '../components/TimelineModal'
import {
  DIM_BY_KEY,
  SORTS,
  activeCount,
  emptyFilter,
  facetCounts,
  fromSearchParams,
  loadLastSearch,
  matches,
  removeChip,
  saveLastSearch,
  sortOps,
  toSearchParams,
  toggleExclude,
  toggleInclude,
  type FilterState,
  type SortKey,
} from '../state/filters'

const RARITY_ORDER = ['6', '5', '4', '3', '2', '1']
const EXAM_ORDER = ['卓越', '优良', '标准', '普通', '缺陷', '■■', '未检测']
const GARRISON_ORDER = ['一期(2024初版)', '二期·上半', '二期·下半', '三期·上半', '三期·下半']

const SECTIONS: {
  title: string
  subtitle?: string
  defaultOpen: boolean
  compactFold?: boolean
  dims: string[]
}[] = [
  {
    title: '定位与词缀',
    defaultOpen: true,
    dims: ['position', 'tag'],
  },
  {
    title: '标记与获取方式',
    subtitle: '默认折叠，点击展开',
    defaultOpen: false,
    compactFold: true,
    dims: ['flag', 'acq'],
  },
  {
    title: '卫戍协议与时装',
    subtitle: '默认折叠，点击展开',
    defaultOpen: false,
    compactFold: true,
    dims: ['garrison', 'skin_cnt', 'skin_brand'],
  },
  {
    title: '档案与综合体检',
    subtitle: '默认折叠，点击展开',
    defaultOpen: false,
    compactFold: true,
    dims: [
      'faction',
      'race',
      'birthplace',
      'gender',
      'infected',
      'arts',
      'combat',
      'strength',
      'mobility',
      'resilience',
      'tactics',
    ],
  },
]

function orderValues(dimKey: string, counts: Map<string, number>, allValues: string[]): string[] {
  if (dimKey === 'rarity') return RARITY_ORDER.filter((v) => allValues.includes(v))
  if (dimKey === 'garrison') return GARRISON_ORDER.filter((v) => allValues.includes(v))
  if (dimKey === 'skin_cnt') return [...allValues].sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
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
  const [timeline, setTimeline] = useState<TimelineEvent[]>([])
  const [error, setError] = useState<string | null>(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [timelineOpen, setTimelineOpen] = useState(false)

  const filter = useMemo(() => fromSearchParams(searchParams), [searchParams])

  // 初次进入无参 `/` 时，自动还原离开前的筛选条件；若本身带参则同步记下
  useEffect(() => {
    const cur = searchParams.toString()
    if (cur) {
      saveLastSearch(searchParams)
      return
    }
    const saved = loadLastSearch()
    if (saved) {
      setSearchParams(new URLSearchParams(saved), { replace: true })
    }
    // 仅在组件挂载时检查一次，后续清空条件由 updateFilter 显式清除
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const updateFilter = (next: FilterState) => {
    const nextParams = toSearchParams(next)
    saveLastSearch(nextParams)
    setSearchParams(nextParams, { replace: true })
  }

  useEffect(() => {
    let alive = true
    Promise.all([api.operators(), api.timeline().catch(() => [] as TimelineEvent[])])
      .then(([opData, tlData]) => {
        if (alive) {
          setOps(opData)
          setTimeline(tlData)
        }
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : '加载干员数据失败')
      })
    return () => {
      alive = false
    }
  }, [])

  // 构建 职业 -> 分支清单 与 分支 -> 职业 映射
  const { subsByProf, subToProf, costBounds } = useMemo(() => {
    const byProf: Record<string, Set<string>> = {}
    const s2p = new Map<string, string>()
    let minC = 0
    let maxC = 36
    if (ops && ops.length > 0) {
      minC = Math.min(...ops.map((o) => o.max_pot_dp_cost))
      maxC = Math.max(...ops.map((o) => o.max_pot_dp_cost))
      for (const op of ops) {
        byProf[op.profession] ??= new Set()
        byProf[op.profession].add(op.sub_profession)
        s2p.set(op.sub_profession, op.profession)
      }
    }
    const sortedByProf: Record<string, string[]> = {}
    for (const [p, set] of Object.entries(byProf)) {
      sortedByProf[p] = [...set].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
    }
    return { subsByProf: sortedByProf, subToProf: s2p, costBounds: { min: minC, max: maxC } }
  }, [ops])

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

  const timelineByDate = useMemo(() => new Map(timeline.map((e) => [e.release_date, e])), [timeline])

  const filtered = useMemo(() => {
    if (!ops) return []
    return sortOps(
      ops.filter((op) => matches(op, filter, subToProf)),
      filter.sort,
    )
  }, [ops, filter, subToProf])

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

  const curCostMin = filter.costMin !== '' ? Number(filter.costMin) : costBounds.min
  const curCostMax = filter.costMax !== '' ? Number(filter.costMax) : costBounds.max

  const fromEvent = filter.dateFrom ? timelineByDate.get(filter.dateFrom) : undefined
  const toEvent = filter.dateTo ? timelineByDate.get(filter.dateTo) : undefined

  const latestDate = timeline.length ? timeline[timeline.length - 1].release_date : ''
  const oneYearAgo = latestDate
    ? `${Number(latestDate.slice(0, 4)) - 1}${latestDate.slice(4)}`
    : ''

  return (
    <div className={`search-workspace${sidebarCollapsed ? ' is-collapsed' : ''}`}>
      <aside className={`filter-sidebar${drawerOpen ? ' is-open' : ''}`} aria-label="多维筛选面板">
        <div className="sidebar-head">
          <span className="sidebar-title">多维条件筛选</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn-ghost"
              disabled={countActive === 0}
              onClick={() => updateFilter(emptyFilter())}
            >
              重置全部
            </button>
            {drawerOpen && (
              <button type="button" className="btn-accent" onClick={() => setDrawerOpen(false)}>
                完成
              </button>
            )}
          </div>
        </div>
        <p className="sidebar-hint">左键包含/取消（排除态左键直接取消），右键排除/取消；组间按「且」叠加。</p>

        {ops && (
          <>
            {/* 核心维度：星级 + 八大职业分体式联动 */}
            <div className="facet-section">
              <div className="facet-section-title">星级与职业</div>
              <FacetGroup
                title="星级"
                defaultOpen
                selected={filter.chips.rarity ?? {}}
                onInclude={(v) => updateFilter(toggleInclude(filter, 'rarity', v))}
                onExclude={(v) => updateFilter(toggleExclude(filter, 'rarity', v))}
                options={orderValues(
                  'rarity',
                  facetCounts(ops, filter, 'rarity', subToProf),
                  allValuesByDim.rarity ?? [],
                ).map((v) => ({
                  value: v,
                  label: `${v}星`,
                  count: facetCounts(ops, filter, 'rarity', subToProf).get(v) ?? 0,
                }))}
              />

              <ProfessionTreeFilter
                filter={filter}
                onChange={updateFilter}
                subsByProf={subsByProf}
                profCounts={facetCounts(ops, filter, 'profession', subToProf)}
                subCounts={facetCounts(ops, filter, 'sub', subToProf)}
              />
            </div>

            {/* 编年史实装区间 + 费用双滑块 + 阻挡 */}
            <div className="facet-section">
              <div className="facet-section-title">实装编年史与部署指标</div>

              <div className="facet-group">
                <div className="facet-group-head" style={{ marginBottom: 10 }}>
                  <span style={{ fontSize: 15, fontWeight: 600 }}>国服实装编年史</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(filter.dateFrom || filter.dateTo) && (
                      <button
                        type="button"
                        className="sub-drawer-close"
                        onClick={() => updateFilter({ ...filter, dateFrom: '', dateTo: '' })}
                      >
                        清除
                      </button>
                    )}
                    <button type="button" className="btn-accent tl-open-btn" onClick={() => setTimelineOpen(true)}>
                      打开编年史
                    </button>
                  </div>
                </div>

                <div className="tl-slots">
                  <button type="button" className="tl-slot" onClick={() => setTimelineOpen(true)}>
                    <span className="tl-slot-label">起始节点</span>
                    <span className="tl-slot-val">
                      {filter.dateFrom
                        ? `${filter.dateFrom}${fromEvent ? ` · ${fromEvent.title}` : ''}`
                        : '开服起（不限）'}
                    </span>
                  </button>
                  <span className="tl-slot-sep">至</span>
                  <button type="button" className="tl-slot" onClick={() => setTimelineOpen(true)}>
                    <span className="tl-slot-label">截止节点</span>
                    <span className="tl-slot-val">
                      {filter.dateTo
                        ? `${filter.dateTo}${toEvent ? ` · ${toEvent.title}` : ''}`
                        : '最新期（不限）'}
                    </span>
                  </button>
                </div>

                <div className="tl-quick-row">
                  <button
                    type="button"
                    className="chip"
                    onClick={() => updateFilter({ ...filter, dateFrom: '', dateTo: '' })}
                  >
                    开服至今
                  </button>
                  <button
                    type="button"
                    className="chip"
                    onClick={() => updateFilter({ ...filter, dateFrom: '2019-04-30', dateTo: '2022-07-31' })}
                  >
                    中坚分界前 (2022-08前)
                  </button>
                  {oneYearAgo && (
                    <button
                      type="button"
                      className="chip"
                      onClick={() => updateFilter({ ...filter, dateFrom: oneYearAgo, dateTo: latestDate })}
                    >
                      近一年实装
                    </button>
                  )}
                </div>
              </div>

              <div className="facet-group">
                <DualRangeSlider
                  label="满潜部署费用"
                  min={costBounds.min}
                  max={costBounds.max}
                  valueMin={curCostMin}
                  valueMax={curCostMax}
                  onChange={(lo, hi) =>
                    updateFilter({
                      ...filter,
                      costMin: lo > costBounds.min ? String(lo) : '',
                      costMax: hi < costBounds.max ? String(hi) : '',
                    })
                  }
                  onReset={() => updateFilter({ ...filter, costMin: '', costMax: '' })}
                />
              </div>

              <div className="facet-group">
                <div style={{ fontSize: 15, fontWeight: 600 }}>常态阻挡数</div>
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
            </div>

            {/* 其余分组：定位与词缀默认展开；标记/获取方式/档案体检默认折叠 */}
            {SECTIONS.map((sec) => (
              <div className="facet-section" key={sec.title}>
                <div className="facet-section-title">
                  <span>{sec.title}</span>
                  {sec.subtitle && <span className="facet-section-sub">{sec.subtitle}</span>}
                </div>
                {sec.dims.map((key) => {
                  const dim = DIM_BY_KEY[key]
                  const counts = facetCounts(ops, filter, key, subToProf)
                  const values = orderValues(key, counts, allValuesByDim[key] ?? [])
                  return (
                    <FacetGroup
                      key={key}
                      title={dim.label}
                      defaultOpen={sec.defaultOpen}
                      compactFold={sec.compactFold}
                      multi={dim.multi}
                      isAnd={Boolean(filter.and[key])}
                      onToggleAnd={() => {
                        const nextAnd = { ...filter.and, [key]: !filter.and[key] }
                        if (!nextAnd[key]) delete nextAnd[key]
                        updateFilter({ ...filter, and: nextAnd })
                      }}
                      selected={filter.chips[key] ?? {}}
                      onInclude={(v) => updateFilter(toggleInclude(filter, key, v))}
                      onExclude={(v) => updateFilter(toggleExclude(filter, key, v))}
                      options={values.map((v) => ({
                        value: v,
                        count: counts.get(v) ?? 0,
                      }))}
                    />
                  )
                })}
              </div>
            ))}
          </>
        )}
      </aside>

      <main className="results-pane">
        <div className="toolbar">
          <button
            type="button"
            className="desktop-collapse-btn"
            onClick={() => setSidebarCollapsed((v) => !v)}
            title={sidebarCollapsed ? '展开左侧筛选栏' : '收起筛选栏以便全屏浏览列表或宽表格'}
          >
            {sidebarCollapsed ? '展开筛选栏' : '收起筛选栏'}
          </button>

          <button type="button" className="mobile-filter-btn" onClick={() => setDrawerOpen(true)}>
            筛选{countActive > 0 ? ` (${countActive})` : ''}
          </button>

          <div className="search-box">
            <input
              type="search"
              className="search-input"
              placeholder="输入代号、英文名或剧情真名/别称（如 恩希欧迪斯）搜索…"
              aria-label="搜索干员代号或剧情别称"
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
                className={`view-btn${filter.view === 'compact' ? ' active' : ''}`}
                aria-pressed={filter.view === 'compact'}
                onClick={() => updateFilter({ ...filter, view: 'compact' })}
              >
                头像墙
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
              {(filter.costMin || filter.costMax) && (
                <span className="active-pill">
                  满潜费用：{curCostMin}–{curCostMax}
                  <button
                    type="button"
                    aria-label="移除费用条件"
                    onClick={() => updateFilter({ ...filter, costMin: '', costMax: '' })}
                  >
                    ×
                  </button>
                </span>
              )}
              {(filter.dateFrom || filter.dateTo) && (
                <span className="active-pill">
                  编年史：{filter.dateFrom || '开服'} ~ {filter.dateTo || '最新'}
                  <button
                    type="button"
                    aria-label="移除编年史日期区间"
                    onClick={() => updateFilter({ ...filter, dateFrom: '', dateTo: '' })}
                  >
                    ×
                  </button>
                </span>
              )}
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
          ) : filter.view === 'compact' ? (
            <div className="op-grid-compact">
              {filtered.map((op) => (
                <CompactOperatorCard key={op.char_id} op={op} />
              ))}
            </div>
          ) : (
            <OperatorTable ops={filtered} />
          )
        )}
      </main>

      <TimelineModal
        open={timelineOpen}
        events={timeline}
        dateFrom={filter.dateFrom}
        dateTo={filter.dateTo}
        onApply={(from, to) => updateFilter({ ...filter, dateFrom: from, dateTo: to })}
        onClose={() => setTimelineOpen(false)}
      />
    </div>
  )
}
