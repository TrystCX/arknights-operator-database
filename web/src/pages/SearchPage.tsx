import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import type { OperatorLite, TimelineEvent } from '../api/types'
import { AcquisitionTreeFilter } from '../components/AcquisitionTreeFilter'
import { DualRangeSlider } from '../components/DualRangeSlider'
import { ExamMatrixFilter } from '../components/ExamMatrixFilter'
import { FacetGroup } from '../components/FacetGroup'
import { CompactOperatorCard, OperatorCard } from '../components/OperatorCard'
import { OperatorTable } from '../components/OperatorTable'
import { ProfessionTreeFilter } from '../components/ProfessionTreeFilter'
import { StoryAppearanceFilter } from '../components/StoryAppearanceFilter'
import { TimelineModal } from '../components/TimelineModal'
import { TriStateChip } from '../components/TriStateChip'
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
  toggleAndDim,
  toggleExclude,
  toggleInclude,
  type FilterState,
  type SortKey,
} from '../state/filters'

const RARITY_ORDER = ['6', '5', '4', '3', '2', '1']
const BLOCK_ORDER = ['0', '1', '2', '3']
const DAMAGE_ORDER = [
  '物理伤害',
  '法术伤害',
  '真实伤害',
  '元素伤害',
  '元素损伤',
  '无直接伤害(纯治疗/辅助)',
]
const ANTI_AIR_ORDER = [
  '常态对空索敌',
  '条件对空索敌',
  '仅对空造成伤害（非直接索敌）',
  '无法对空',
]
const REL_ACT_ORDER = [
  'SideStory',
  '故事集',
  '主线章节',
  '联动活动',
  '开服实装',
  '常规卡池',
  '商店/公招/常驻更新',
]
const FLAG_ORDER = ['限定', '限定陪跑', '联动', '异格', '升变形态', '卫戍协议登场']
const LIMITED_SERIES_ORDER = ['春节限定', '周年限定', '夏季限定', '半周年限定']
const EXAM_DIMS = ['strength', 'mobility', 'resilience', 'tactics', 'combat', 'arts'] as const
const GARRISON_ORDER = ['一期(2024初版)', '二期·上半', '二期·下半', '三期·上半', '三期·下半']

type CategoryKey = 'combat' | 'archive' | 'collection'

const ARCHIVE_DIMS = ['strength', 'mobility', 'resilience', 'tactics', 'combat', 'arts', 'gender', 'infected', 'faction', 'race', 'birthplace']
const COLLECTION_DIMS = [
  'rel_act',
  'flag',
  'lim_series',
  'acq_cat',
  'acq',
  'story_type',
  'story_group',
  'garrison',
  'skin_cnt',
  'skin_brand',
]

function orderValues(dimKey: string, counts: Map<string, number>, allValues: string[]): string[] {
  if (dimKey === 'rarity') return RARITY_ORDER.filter((v) => allValues.includes(v))
  if (dimKey === 'block') {
    const known = BLOCK_ORDER.filter((v) => allValues.includes(v))
    const extra = allValues.filter((v) => !BLOCK_ORDER.includes(v)).sort((a, b) => Number(a) - Number(b))
    return [...known, ...extra]
  }
  if (dimKey === 'damage') return DAMAGE_ORDER.filter((v) => allValues.includes(v))
  if (dimKey === 'anti_air') return ANTI_AIR_ORDER.filter((v) => allValues.includes(v))
  if (dimKey === 'rel_act') return REL_ACT_ORDER.filter((v) => allValues.includes(v))
  if (dimKey === 'flag') return FLAG_ORDER.filter((v) => allValues.includes(v))
  if (dimKey === 'lim_series') return LIMITED_SERIES_ORDER.filter((v) => allValues.includes(v))
  if (dimKey === 'garrison') return GARRISON_ORDER.filter((v) => allValues.includes(v))
  if (dimKey === 'skin_cnt') return [...allValues].sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
  if (dimKey === 'year') return [...allValues].sort((a, b) => b.localeCompare(a))
  return [...allValues].sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || a.localeCompare(b, 'zh-Hans-CN'))
}

function FilterCategory({
  title,
  subtitle,
  activeCnt,
  open,
  onToggle,
  children,
}: {
  title: string
  subtitle: string
  activeCnt: number
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <section className={`filter-category${open ? ' is-open' : ''}${activeCnt > 0 ? ' has-active' : ''}`}>
      <button type="button" className="filter-category-head" aria-expanded={open} onClick={onToggle}>
        <span className="filter-category-caret">{open ? '▾' : '▸'}</span>
        <span className="filter-category-title">{title}</span>
        <span className="filter-category-meta">{subtitle}</span>
        {activeCnt > 0 && <span className="filter-category-badge num">已选 {activeCnt}</span>}
      </button>
      {open && <div className="filter-category-body">{children}</div>}
    </section>
  )
}

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [ops, setOps] = useState<OperatorLite[] | null>(null)
  const [timeline, setTimeline] = useState<TimelineEvent[]>([])
  const [error, setError] = useState<string | null>(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [timelineOpen, setTimelineOpen] = useState(false)
  const [limSeriesManualOpen, setLimSeriesManualOpen] = useState(false)

  const filter = useMemo(() => fromSearchParams(searchParams), [searchParams])

  const [catOpen, setCatOpen] = useState<Record<CategoryKey, boolean>>({
    combat: true,
    archive: ARCHIVE_DIMS.some((k) => Object.keys(filter.chips[k] ?? {}).length > 0),
    collection:
      Boolean(filter.dateFrom || filter.dateTo) ||
      COLLECTION_DIMS.some((k) => Object.keys(filter.chips[k] ?? {}).length > 0),
  })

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 若 URL 还原后档案信息或版本与收集里有激活条件，自动展开相应大类
  useEffect(() => {
    const hasArchive = ARCHIVE_DIMS.some((k) => Object.keys(filter.chips[k] ?? {}).length > 0)
    const hasCollection =
      Boolean(filter.dateFrom || filter.dateTo) ||
      COLLECTION_DIMS.some((k) => Object.keys(filter.chips[k] ?? {}).length > 0)
    if (hasArchive || hasCollection) {
      setCatOpen((prev) => ({
        ...prev,
        archive: prev.archive || hasArchive,
        collection: prev.collection || hasCollection,
      }))
    }
  }, [filter.chips, filter.dateFrom, filter.dateTo])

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

  const countChipsIn = (keys: readonly string[]) =>
    keys.reduce((sum, k) => sum + Object.keys(filter.chips[k] ?? {}).length, 0)

  const combatActiveCount =
    countChipsIn(['rarity', 'profession', 'sub', 'position', 'tag', 'block', 'damage', 'anti_air']) +
    (filter.costMin ? 1 : 0) +
    (filter.costMax ? 1 : 0)
  const archiveActiveCount = countChipsIn(ARCHIVE_DIMS)
  const collectionActiveCount =
    countChipsIn(COLLECTION_DIMS) + (filter.dateFrom ? 1 : 0) + (filter.dateTo ? 1 : 0)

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

  const renderFacet = (
    key: string,
    opts?: { defaultOpen?: boolean; compactFold?: boolean; hint?: string; formatLabel?: (v: string) => string },
  ) => {
    if (!ops) return null
    const dim = DIM_BY_KEY[key]
    if (!dim) return null
    const counts = facetCounts(ops, filter, key, subToProf)
    const values = orderValues(key, counts, allValuesByDim[key] ?? [])
    return (
      <FacetGroup
        key={key}
        title={dim.label}
        hint={opts?.hint}
        defaultOpen={opts?.defaultOpen ?? true}
        compactFold={opts?.compactFold ?? false}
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
          label: opts?.formatLabel ? opts.formatLabel(v) : v,
          count: counts.get(v) ?? 0,
        }))}
      />
    )
  }

  const examCountsByDim = useMemo(() => {
    const out: Record<string, Map<string, number>> = {}
    if (!ops) return out
    for (const k of EXAM_DIMS) {
      out[k] = facetCounts(ops, filter, k, subToProf)
    }
    return out
  }, [ops, filter, subToProf])

  const flagCounts = useMemo(() => (ops ? facetCounts(ops, filter, 'flag', subToProf) : new Map()), [ops, filter, subToProf])
  const limSeriesCounts = useMemo(
    () => (ops ? facetCounts(ops, filter, 'lim_series', subToProf) : new Map()),
    [ops, filter, subToProf],
  )
  const hasLimitedOrCompanionSelected =
    filter.chips.flag?.['限定'] === 'include' ||
    filter.chips.flag?.['限定陪跑'] === 'include' ||
    Object.keys(filter.chips.lim_series ?? {}).length > 0
  const showLimitedSeries = limSeriesManualOpen || hasLimitedOrCompanionSelected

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
          <div className="filter-categories">
            {/* 一、战斗相关（默认展开） */}
            <FilterCategory
              title="战斗相关"
              subtitle="星级 · 职业 · 位置 · 费用 · 伤害 · 对空"
              activeCnt={combatActiveCount}
              open={catOpen.combat}
              onToggle={() => setCatOpen((c) => ({ ...c, combat: !c.combat }))}
            >
              {renderFacet('rarity', { formatLabel: (v) => `${v}星` })}

              <ProfessionTreeFilter
                filter={filter}
                onChange={updateFilter}
                subsByProf={subsByProf}
                profCounts={facetCounts(ops, filter, 'profession', subToProf)}
                subCounts={facetCounts(ops, filter, 'sub', subToProf)}
              />

              {renderFacet('position')}
              {renderFacet('tag')}
              {renderFacet('block', { formatLabel: (v) => `阻挡 ${v}` })}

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

              {renderFacet('damage', { hint: '规则自动提取 · 持续校对中' })}
              {renderFacet('anti_air', { hint: '规则自动提取 · 持续校对中' })}
            </FilterCategory>

            {/* 二、档案信息（默认折叠） */}
            <FilterCategory
              title="档案信息"
              subtitle="六维体检合并 · 性别 · 矿石病 · 阵营 · 种族"
              activeCnt={archiveActiveCount}
              open={catOpen.archive}
              onToggle={() => setCatOpen((c) => ({ ...c, archive: !c.archive }))}
            >
              <ExamMatrixFilter filter={filter} onChange={updateFilter} countsByDim={examCountsByDim} />
              {renderFacet('gender')}
              {renderFacet('infected')}
              {renderFacet('faction', { defaultOpen: false, compactFold: true })}
              {renderFacet('race', { defaultOpen: false, compactFold: true })}
              {renderFacet('birthplace', { defaultOpen: false, compactFold: true })}
            </FilterCategory>

            {/* 三、版本与收集（默认折叠） */}
            <FilterCategory
              title="版本与收集"
              subtitle="编年史 · 活动 · 限定系列 · 获取 · 剧情 · 时装"
              activeCnt={collectionActiveCount}
              open={catOpen.collection}
              onToggle={() => setCatOpen((c) => ({ ...c, collection: !c.collection }))}
            >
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

              {renderFacet('rel_act', { hint: '首发上线时的版本类型' })}

              {/* 特殊标记 + 限定/陪跑四系列二级细分 */}
              <div className="facet-group">
                <div className="facet-group-head">
                  <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
                    特殊标记
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <button
                      type="button"
                      className="sub-drawer-close"
                      onClick={() => setLimSeriesManualOpen((v) => !v)}
                    >
                      {showLimitedSeries ? '收起限定系列 ▴' : '限定系列 ▾'}
                    </button>
                    <button
                      type="button"
                      className={`logic-switch${filter.and.flag ? ' is-and' : ''}`}
                      title="切换标记组内为「或」还是「且」"
                      onClick={() => updateFilter(toggleAndDim(filter, 'flag'))}
                    >
                      {filter.and.flag ? '组内：且' : '组内：或'}
                    </button>
                  </div>
                </div>

                <div className="facet-chips">
                  {FLAG_ORDER.map((val) => (
                    <TriStateChip
                      key={val}
                      label={val}
                      count={flagCounts.get(val) ?? 0}
                      state={filter.chips.flag?.[val]}
                      onInclude={() => updateFilter(toggleInclude(filter, 'flag', val))}
                      onExclude={() => updateFilter(toggleExclude(filter, 'flag', val))}
                    />
                  ))}
                </div>

                {showLimitedSeries && (
                  <div className="limited-series-drawer">
                    <div className="sub-drawer-head">
                      <span className="sub-drawer-title">
                        限定系列细分
                        <em className="sub-all-tip"> · 同时套用于「限定」与「限定陪跑」</em>
                      </span>
                    </div>
                    <div className="facet-chips">
                      {LIMITED_SERIES_ORDER.map((ser) => (
                        <TriStateChip
                          key={ser}
                          label={ser}
                          count={limSeriesCounts.get(ser) ?? 0}
                          state={filter.chips.lim_series?.[ser]}
                          onInclude={() => updateFilter(toggleInclude(filter, 'lim_series', ser))}
                          onExclude={() => updateFilter(toggleExclude(filter, 'lim_series', ser))}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <AcquisitionTreeFilter
                filter={filter}
                onChange={updateFilter}
                catCounts={facetCounts(ops, filter, 'acq_cat', subToProf)}
                subCounts={facetCounts(ops, filter, 'acq', subToProf)}
              />

              <StoryAppearanceFilter
                filter={filter}
                onChange={updateFilter}
                typeCounts={facetCounts(ops, filter, 'story_type', subToProf)}
                groupCounts={facetCounts(ops, filter, 'story_group', subToProf)}
                allGroups={allValuesByDim.story_group ?? []}
              />

              {renderFacet('garrison')}
              {renderFacet('skin_cnt')}
              {renderFacet('skin_brand', { defaultOpen: false, compactFold: true })}
            </FilterCategory>
          </div>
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
              {activeChips.map((item) => {
                const displayVal =
                  item.dim === 'rarity'
                    ? `${item.value}星`
                    : item.dim === 'block'
                      ? `阻挡 ${item.value}`
                      : item.value
                return (
                  <span
                    key={`${item.dim}:${item.value}`}
                    className={`active-pill${item.state === 'exclude' ? ' is-exclude' : ''}`}
                  >
                    {item.state === 'exclude' ? '排除 ' : ''}
                    {item.dimLabel}：{displayVal}
                    <button
                      type="button"
                      aria-label={`移除条件 ${item.dimLabel} ${item.value}`}
                      onClick={() => updateFilter(removeChip(filter, item.dim, item.value))}
                    >
                      ×
                    </button>
                  </span>
                )
              })}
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
