import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { getMetaCached, loadFacetsSWR, loadOperatorsSWR, loadTimelineLazy } from '../api/cache'
import type { Facets, FacetValue, Meta, OperatorLite, TimelineEvent } from '../api/types'
import { AcquisitionTreeFilter } from '../components/AcquisitionTreeFilter'
import { DualRangeSlider } from '../components/DualRangeSlider'
import { ExamMatrixFilter } from '../components/ExamMatrixFilter'
import { FacetGroup } from '../components/FacetGroup'
import { CompactOperatorCard, OperatorCard } from '../components/OperatorCard'
import { OperatorTable } from '../components/OperatorTable'
import { ProfessionTreeFilter } from '../components/ProfessionTreeFilter'
import { RhineCollapse, RollingNumber } from '../components/RhineMotion'
import { StoryAppearanceFilter } from '../components/StoryAppearanceFilter'
import { TriStateChip } from '../components/TriStateChip'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useSlidingIndicator } from '../hooks/useSlidingIndicator'
import {
  DIM_BY_KEY,
  SORTS,
  activeCount,
  compileFilter,
  computeFacetCountsBatch,
  emptyFilter,
  fromSearchParams,
  loadLastSearch,
  matchesCompiled,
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

const TimelineModal = lazy(() => import('../components/TimelineModal').then((m) => ({ default: m.TimelineModal })))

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

const COMBAT_DIMS = ['rarity', 'profession', 'sub', 'position', 'tag', 'block', 'module_cnt', 'damage', 'anti_air'] as const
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

const CATEGORY_META: Record<CategoryKey, { title: string; subtitle: string; dims: readonly string[] }> = {
  combat: { title: '战斗相关', subtitle: '星级 · 职业 · 位置 · 费用 · 模组 · 伤害 · 对空', dims: COMBAT_DIMS },
  archive: { title: '档案信息', subtitle: '六维体检合并 · 性别 · 矿石病 · 阵营 · 种族', dims: ARCHIVE_DIMS },
  collection: { title: '版本与收集', subtitle: '编年史 · 活动 · 限定系列 · 获取 · 剧情 · 时装', dims: COLLECTION_DIMS },
}

const FACET_FIELD_MAP: Record<string, string> = {
  rarity: 'rarity_num',
  profession: 'profession',
  position: 'position',
  tag: 'tags',
  block: 'max_pot_block',
  damage: 'damage_types',
  anti_air: 'anti_air_type',
  strength: 'exam_physical_strength',
  mobility: 'exam_mobility',
  resilience: 'exam_physical_resilience',
  tactics: 'exam_tactical_acumen',
  combat: 'exam_combat_skill',
  arts: 'exam_originium_arts_assimilation',
  gender: 'gender',
  infected: 'is_infected',
  faction: 'faction',
  race: 'race',
  birthplace: 'birthplace',
  rel_act: 'release_activity_type',
  flag: 'flag',
  lim_series: 'limited_series',
  acq_cat: 'acq_categories',
  acq: 'acq_tier2_list',
  story_type: 'story_types',
  story_group: 'story_groups',
  garrison: 'garrison_phases',
  module_cnt: 'module_count',
  skin_cnt: 'skin_count',
  skin_brand: 'skin_brands',
}

function facetsToDimData(facets: Facets | null) {
  const countsMap: Record<string, Map<string, number>> = {}
  const valuesMap: Record<string, string[]> = {}
  const subsByProf: Record<string, string[]> = {}
  const profCounts = new Map<string, number>()
  const subCounts = new Map<string, number>()
  let costBounds = { min: 0, max: 36 }
  if (!facets) {
    return { countsMap, valuesMap, subsByProf, profCounts, subCounts, costBounds }
  }

  for (const [dimKey, field] of Object.entries(FACET_FIELD_MAP)) {
    const rawList = facets[field]
    if (!Array.isArray(rawList)) continue
    const map = new Map<string, number>()
    const vals: string[] = []
    for (const item of rawList as FacetValue[]) {
      const val =
        dimKey === 'skin_cnt' ? `${item.value}套` : dimKey === 'module_cnt' ? `${item.value}个` : String(item.value)
      map.set(val, Number(item.count) || 0)
      vals.push(val)
    }
    countsMap[dimKey] = map
    valuesMap[dimKey] = vals
  }

  for (const node of facets.sub_profession_tree ?? []) {
    const subs = node.subs.map((s) => String(s.value)).sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
    subsByProf[node.profession] = subs
    let pSum = 0
    for (const s of node.subs) {
      const c = Number(s.count) || 0
      subCounts.set(String(s.value), c)
      pSum += c
    }
    profCounts.set(node.profession, pSum)
  }
  countsMap.profession = profCounts
  countsMap.sub = subCounts

  if (facets.cost_bounds && typeof facets.cost_bounds.min === 'number' && typeof facets.cost_bounds.max === 'number') {
    costBounds = facets.cost_bounds
  }

  return { countsMap, valuesMap, subsByProf, profCounts, subCounts, costBounds }
}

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
  if (dimKey === 'skin_cnt' || dimKey === 'module_cnt') {
    return [...allValues].sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
  }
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
        {activeCnt > 0 && (
          <span className="filter-category-badge num">
            已选 <RollingNumber value={activeCnt} />
          </span>
        )}
      </button>
      <RhineCollapse open={open}>
        <div className="filter-category-body">{children}</div>
      </RhineCollapse>
    </section>
  )
}

export function SearchPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [ops, setOps] = useState<OperatorLite[] | null>(null)
  const [facets, setFacets] = useState<Facets | null>(null)
  const [meta, setMeta] = useState<Meta | null>(null)
  const [timeline, setTimeline] = useState<TimelineEvent[]>([])
  const [timelineLoading, setTimelineLoading] = useState(false)
  const [timelineLoaded, setTimelineLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileActiveCat, setMobileActiveCat] = useState<CategoryKey | null>(null)
  const [activeBarExpanded, setActiveBarExpanded] = useState(false)
  const [timelineOpen, setTimelineOpen] = useState(false)
  const [limSeriesManualOpen, setLimSeriesManualOpen] = useState(false)

  const filter = useMemo(() => fromSearchParams(searchParams), [searchParams])
  const [searchInput, setSearchInput] = useState(filter.q)
  const filterRef = useRef(filter)
  filterRef.current = filter
  const locationRef = useRef(location)
  locationRef.current = location
  const viewSwitchRef = useRef<HTMLDivElement | null>(null)
  const viewIndicatorStyle = useSlidingIndicator(viewSwitchRef, filter.view)

  // 稳定回调保持 OperatorCard React.memo 命中率，不随每次 URL 筛选更新全量重渲染卡片
  const openOperatorModal = useCallback(
    (charId: string) => {
      navigate(`/operator/${encodeURIComponent(charId)}`, {
        state: { backgroundLocation: locationRef.current },
      })
    },
    [navigate],
  )

  useDocumentTitle(filter.q ? `搜索「${filter.q}」· 干员检索台` : '干员检索台')
  useBodyScrollLock(mobileActiveCat !== null)

  // 外部重置或前进/后退时同步输入框文本
  useEffect(() => {
    setSearchInput(filter.q)
  }, [filter.q])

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

  const updateFilter = useCallback(
    (next: FilterState) => {
      const nextParams = toSearchParams(next)
      saveLastSearch(nextParams)
      setSearchParams(nextParams, { replace: true })
    },
    [setSearchParams],
  )

  // 搜索词 150ms 防抖写入 URL 与筛选状态，避免连续输入逐键全量重算和频繁 history.replaceState
  useEffect(() => {
    if (searchInput === filter.q) return
    const timer = window.setTimeout(() => {
      if (filterRef.current.q !== searchInput) {
        updateFilter({ ...filterRef.current, q: searchInput })
      }
    }, 150)
    return () => window.clearTimeout(timer)
  }, [searchInput, filter.q, updateFilter])

  useEffect(() => {
    let alive = true
    getMetaCached()
      .then((m) => {
        if (alive) setMeta(m)
      })
      .catch(() => {})
    loadFacetsSWR((f) => {
      if (alive) setFacets(f)
    }).catch(() => {})
    loadOperatorsSWR((opData) => {
      if (alive) setOps(opData)
    }).catch((err: unknown) => {
      if (alive) setError(err instanceof Error ? err.message : '加载干员数据失败')
    })
    return () => {
      alive = false
    }
  }, [])

  // 按需懒加载编年史节点（仅打开弹窗或需要显示节点标题时触发）
  const needTimeline =
    timelineOpen ||
    (Boolean(filter.dateFrom || filter.dateTo) && (catOpen.collection || mobileActiveCat === 'collection'))
  useEffect(() => {
    if (!needTimeline || timelineLoaded) return
    let alive = true
    setTimelineLoading(true)
    loadTimelineLazy()
      .then((tlData) => {
        if (alive) {
          setTimeline(tlData)
          setTimelineLoaded(true)
        }
      })
      .catch(() => {
        if (alive) setTimelineLoaded(true)
      })
      .finally(() => {
        if (alive) setTimelineLoading(false)
      })
    return () => {
      alive = false
    }
  }, [needTimeline, timelineLoaded])

  // Escape 关闭移动端专项筛选界面
  useEffect(() => {
    if (!mobileActiveCat) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileActiveCat(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [mobileActiveCat])

  const coldFacetsData = useMemo(() => facetsToDimData(facets), [facets])

  // 构建 职业 -> 分支清单 与 分支 -> 职业 映射（优先 ops，冷启动回退 facets）
  const { subsByProf, subToProf, costBounds } = useMemo(() => {
    if (!ops || ops.length === 0) {
      const s2p = new Map<string, string>()
      for (const [p, subs] of Object.entries(coldFacetsData.subsByProf)) {
        for (const sub of subs) s2p.set(sub, p)
      }
      return { subsByProf: coldFacetsData.subsByProf, subToProf: s2p, costBounds: coldFacetsData.costBounds }
    }
    const byProf: Record<string, Set<string>> = {}
    const s2p = new Map<string, string>()
    const minC = Math.min(...ops.map((o) => o.max_pot_dp_cost))
    const maxC = Math.max(...ops.map((o) => o.max_pot_dp_cost))
    for (const op of ops) {
      byProf[op.profession] ??= new Set()
      byProf[op.profession].add(op.sub_profession)
      s2p.set(op.sub_profession, op.profession)
    }
    const sortedByProf: Record<string, string[]> = {}
    for (const [p, set] of Object.entries(byProf)) {
      sortedByProf[p] = [...set].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
    }
    return { subsByProf: sortedByProf, subToProf: s2p, costBounds: { min: minC, max: maxC } }
  }, [ops, coldFacetsData])

  const allValuesByDim = useMemo(() => {
    if (!ops) return coldFacetsData.valuesMap
    const map: Record<string, Set<string>> = {}
    for (const op of ops) {
      for (const dim of Object.values(DIM_BY_KEY)) {
        map[dim.key] ??= new Set()
        for (const v of dim.get(op)) map[dim.key].add(v)
      }
    }
    return Object.fromEntries(Object.entries(map).map(([k, s]) => [k, [...s]]))
  }, [ops, coldFacetsData])

  const timelineByDate = useMemo(() => new Map(timeline.map((e) => [e.release_date, e])), [timeline])

  const compiledFilter = useMemo(() => compileFilter(filter, subToProf), [filter, subToProf])

  const filtered = useMemo(() => {
    if (!ops) return []
    return sortOps(
      ops.filter((op) => matchesCompiled(op, compiledFilter)),
      filter.sort,
    )
  }, [ops, compiledFilter, filter.sort])

  // 443 条干员分批渐进渲染（避免高频切换筛选时一次性挂载全部节点）
  const batchSize = filter.view === 'compact' ? 72 : filter.view === 'table' ? 50 : 48
  const [visibleCount, setVisibleCount] = useState(batchSize)
  const loadMoreRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setVisibleCount(batchSize)
  }, [filtered, batchSize])

  useEffect(() => {
    const el = loadMoreRef.current
    if (!el || visibleCount >= filtered.length) return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisibleCount((c) => Math.min(filtered.length, c + batchSize))
        }
      },
      { rootMargin: '400px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [visibleCount, filtered.length, batchSize])

  const visibleOps = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount])

  const uniqueCount = useMemo(() => new Set(filtered.map((o) => o.canonical_operator_id)).size, [filtered])
  const countActive = activeCount(filter)
  useEffect(() => {
    if (countActive === 0) setActiveBarExpanded(false)
  }, [countActive])

  const countChipsIn = (keys: readonly string[]) =>
    keys.reduce((sum, k) => sum + Object.keys(filter.chips[k] ?? {}).length, 0)

  const combatActiveCount =
    countChipsIn(COMBAT_DIMS) +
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

  const latestDate = useMemo(() => {
    if (ops && ops.length > 0) {
      let maxD = ''
      for (const o of ops) {
        if (o.cn_release_date && o.cn_release_date > maxD) maxD = o.cn_release_date
      }
      if (maxD) return maxD
    }
    if (meta?.latest_release) return meta.latest_release
    return timeline.length ? timeline[timeline.length - 1].release_date : ''
  }, [ops, meta, timeline])
  const oneYearAgo = latestDate
    ? `${Number(latestDate.slice(0, 4)) - 1}${latestDate.slice(4)}`
    : ''

  const combatVisible = catOpen.combat || mobileActiveCat === 'combat'
  const archiveVisible = catOpen.archive || mobileActiveCat === 'archive'
  const collectionVisible = catOpen.collection || mobileActiveCat === 'collection'

  // 单次遍历计算所有已展开大类的维度动态计数（替代 29 次全量重扫）
  const visibleCountsByDim = useMemo(() => {
    const activeKeys: string[] = []
    if (combatVisible) activeKeys.push(...COMBAT_DIMS)
    if (archiveVisible) activeKeys.push(...ARCHIVE_DIMS)
    if (collectionVisible) activeKeys.push(...COLLECTION_DIMS)
    if (activeKeys.length === 0) return {} as Record<string, Map<string, number>>
    if (!ops) {
      const out: Record<string, Map<string, number>> = {}
      for (const k of activeKeys) out[k] = coldFacetsData.countsMap[k] ?? new Map()
      return out
    }
    return computeFacetCountsBatch(ops, compiledFilter, activeKeys)
  }, [combatVisible, archiveVisible, collectionVisible, ops, compiledFilter, coldFacetsData])

  const combatCountsByDim = visibleCountsByDim
  const archiveCountsByDim = visibleCountsByDim
  const collectionCountsByDim = visibleCountsByDim

  const renderFacet = (
    key: string,
    countsSource: Record<string, Map<string, number>>,
    opts?: { defaultOpen?: boolean; compactFold?: boolean; hint?: string; formatLabel?: (v: string) => string },
  ) => {
    if (!ops && !facets) return null
    const dim = DIM_BY_KEY[key]
    if (!dim) return null
    const counts = countsSource[key] ?? new Map<string, number>()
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
    for (const k of EXAM_DIMS) {
      out[k] = archiveCountsByDim[k] ?? new Map()
    }
    return out
  }, [archiveCountsByDim])

  const flagCounts = collectionCountsByDim.flag ?? new Map<string, number>()
  const limSeriesCounts = collectionCountsByDim.lim_series ?? new Map<string, number>()
  const hasLimitedOrCompanionSelected =
    filter.chips.flag?.['限定'] === 'include' ||
    filter.chips.flag?.['限定陪跑'] === 'include' ||
    Object.keys(filter.chips.lim_series ?? {}).length > 0
  const showLimitedSeries = limSeriesManualOpen || hasLimitedOrCompanionSelected

  const resetCategory = (cat: CategoryKey) => {
    const nextChips = { ...filter.chips }
    const nextAnd = { ...filter.and }
    for (const k of CATEGORY_META[cat].dims) {
      delete nextChips[k]
      delete nextAnd[k]
    }
    if (cat === 'combat') {
      updateFilter({ ...filter, chips: nextChips, and: nextAnd, costMin: '', costMax: '' })
    } else if (cat === 'collection') {
      updateFilter({ ...filter, chips: nextChips, and: nextAnd, dateFrom: '', dateTo: '' })
    } else {
      updateFilter({ ...filter, chips: nextChips, and: nextAnd })
    }
  }

  const renderCategoryContent = (cat: CategoryKey) => {
    if (cat === 'combat') {
      return (
        <>
          <div className="filter-grid-2">
            {renderFacet('rarity', combatCountsByDim, { formatLabel: (v) => `${v}星` })}
            {renderFacet('position', combatCountsByDim)}
          </div>
          <ProfessionTreeFilter
            filter={filter}
            onChange={updateFilter}
            subsByProf={subsByProf}
            profCounts={combatCountsByDim.profession ?? new Map()}
            subCounts={combatCountsByDim.sub ?? new Map()}
          />
          <div className="filter-grid-2">
            {renderFacet('block', combatCountsByDim, { formatLabel: (v) => `阻挡 ${v}` })}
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
          </div>
          {renderFacet('module_cnt', combatCountsByDim)}
          {renderFacet('tag', combatCountsByDim)}
          {renderFacet('damage', combatCountsByDim, { hint: '规则自动提取 · 持续校对中' })}
          {renderFacet('anti_air', combatCountsByDim, { hint: '规则自动提取 · 持续校对中' })}
        </>
      )
    }
    if (cat === 'archive') {
      return (
        <>
          <ExamMatrixFilter filter={filter} onChange={updateFilter} countsByDim={examCountsByDim} />
          <div className="filter-grid-2">
            {renderFacet('gender', archiveCountsByDim)}
            {renderFacet('infected', archiveCountsByDim)}
          </div>
          <div className="filter-fold-grid">
            {renderFacet('faction', archiveCountsByDim, { defaultOpen: false, compactFold: true })}
            {renderFacet('race', archiveCountsByDim, { defaultOpen: false, compactFold: true })}
            {renderFacet('birthplace', archiveCountsByDim, { defaultOpen: false, compactFold: true })}
          </div>
        </>
      )
    }
    return (
      <>
        <div className="facet-group">
          <div className="facet-group-head facet-group-head--spaced">
            <span className="facet-heading">国服实装编年史</span>
            <div className="facet-head-actions">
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

        {renderFacet('rel_act', collectionCountsByDim, { hint: '首发上线时的版本类型' })}

        <div className="facet-group">
          <div className="facet-group-head">
            <span className="facet-heading">
              特殊标记
            </span>
            <div className="facet-head-actions">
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
          catCounts={collectionCountsByDim.acq_cat ?? new Map()}
          subCounts={collectionCountsByDim.acq ?? new Map()}
        />

        <StoryAppearanceFilter
          filter={filter}
          onChange={updateFilter}
          typeCounts={collectionCountsByDim.story_type ?? new Map()}
          groupCounts={collectionCountsByDim.story_group ?? new Map()}
          allGroups={allValuesByDim.story_group ?? []}
        />

        {renderFacet('garrison', collectionCountsByDim)}
        {renderFacet('skin_cnt', collectionCountsByDim)}
        {renderFacet('skin_brand', collectionCountsByDim, { defaultOpen: false, compactFold: true })}
      </>
    )
  }

  const categoryActiveCount: Record<CategoryKey, number> = {
    combat: combatActiveCount,
    archive: archiveActiveCount,
    collection: collectionActiveCount,
  }

  return (
    <div className={`search-workspace${sidebarCollapsed ? ' is-collapsed' : ''}`}>
      <aside className="filter-sidebar" aria-label="多维筛选面板">
        <div className="sidebar-head">
          <div>
            <div className="rhine-kicker mono">HR // FILTER MATRIX</div>
            <span className="sidebar-title">多维条件筛选</span>
          </div>
          <button
            type="button"
            className="btn-ghost"
            disabled={countActive === 0}
            onClick={() => updateFilter(emptyFilter())}
          >
            重置全部
          </button>
        </div>
        <p className="sidebar-hint">左键包含/取消（排除态左键直接取消），右键排除/取消；组间按「且」叠加。</p>

        {(ops || facets) && (
          <div className="filter-categories">
            {(['combat', 'archive', 'collection'] as const).map((cat) => (
              <FilterCategory
                key={cat}
                title={CATEGORY_META[cat].title}
                subtitle={CATEGORY_META[cat].subtitle}
                activeCnt={categoryActiveCount[cat]}
                open={catOpen[cat]}
                onToggle={() => setCatOpen((c) => ({ ...c, [cat]: !c[cat] }))}
              >
                {renderCategoryContent(cat)}
              </FilterCategory>
            ))}
          </div>
        )}
      </aside>

      <main className="results-pane">
        <div className="toolbar">
          <button
            type="button"
            className={`desktop-collapse-btn${sidebarCollapsed ? ' is-active' : ''}`}
            aria-pressed={sidebarCollapsed}
            onClick={() => setSidebarCollapsed((v) => !v)}
            title={sidebarCollapsed ? '展开左侧筛选台（70:30 双栏模式）' : '收起左侧筛选台，全屏浏览干员结果或宽表格'}
          >
            {sidebarCollapsed ? '展开筛选台' : '全屏看结果'}
          </button>

          <div className="search-box">
            <input
              type="search"
              className="search-input"
              placeholder="输入代号、英文名或剧情真名/别称（如 恩希欧迪斯）搜索…"
              aria-label="搜索干员代号或剧情别称"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
            {searchInput && (
              <button
                type="button"
                className="search-clear"
                aria-label="清空搜索词"
                onClick={() => {
                  setSearchInput('')
                  if (filter.q) updateFilter({ ...filter, q: '' })
                }}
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

            <div ref={viewSwitchRef} className="view-switch" role="group" aria-label="视图切换">
              <span className="view-btn-bg" style={viewIndicatorStyle} aria-hidden="true" />
              {(
                [
                  { key: 'grid', label: '卡片' },
                  { key: 'compact', label: '头像墙' },
                  { key: 'table', label: '表格' },
                ] as const
              ).map((v) => {
                const isActive = filter.view === v.key
                return (
                  <button
                    key={v.key}
                    type="button"
                    className={`view-btn${isActive ? ' active' : ''}`}
                    aria-pressed={isActive}
                    onClick={() => updateFilter({ ...filter, view: v.key })}
                  >
                    <span className="view-btn-label">{v.label}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </div>

        {/* 移动端三段式顶层：三大类筛选入口 */}
        <div className="mobile-cat-bar" role="navigation" aria-label="筛选大类入口">
          {(['combat', 'archive', 'collection'] as const).map((cat) => {
            const cnt = categoryActiveCount[cat]
            return (
              <button
                key={cat}
                type="button"
                className={`mobile-cat-btn${cnt > 0 ? ' has-active' : ''}${mobileActiveCat === cat ? ' is-open' : ''}`}
                onClick={() => setMobileActiveCat(cat)}
              >
                <span className="mobile-cat-title">{CATEGORY_META[cat].title}</span>
                {cnt > 0 && <span className="mobile-cat-badge num">{cnt}</span>}
              </button>
            )
          })}
        </div>

        <div className="status-bar">
          <div className="result-count">
            {ops ? (
              <>
                <strong>
                  <RollingNumber value={filtered.length} />
                </strong>{' '}
                条战斗记录（去重{' '}
                <span className="num result-count-unique">
                  <RollingNumber value={uniqueCount} />
                </span>{' '}
                名干员）
              </>
            ) : (
              '正在读取干员索引…'
            )}
          </div>

          {countActive > 0 && (
            <div className="active-bar-wrap">
              <div className={`active-bar${activeBarExpanded ? ' is-expanded' : ''}`}>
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
              </div>
              <div className="active-bar-actions">
                {countActive > 2 && (
                  <button
                    type="button"
                    className="btn-ghost active-bar-expand-btn"
                    onClick={() => setActiveBarExpanded((v) => !v)}
                  >
                    {activeBarExpanded ? '收起' : `展开 (${countActive})`}
                  </button>
                )}
                <button type="button" className="btn-ghost" onClick={() => updateFilter(emptyFilter())}>
                  清空全部
                </button>
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="error-box" role="alert">
            <span className="mono">[ERR_DATA_LINK]</span> 无法加载干员列表：{error}。请确认本地后端 `python -m arknights_web` 正在运行。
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
            <p className="empty-box-msg">
              <span className="mono">[SYS_EMPTY]</span> 当前筛选向量无匹配干员档案。
            </p>
            <button type="button" className="btn-accent" onClick={() => updateFilter(emptyFilter())}>
              清除所有条件
            </button>
          </div>
        )}

        {ops && filtered.length > 0 && (
          <>
            {filter.view === 'grid' ? (
              <div className="op-grid">
                {visibleOps.map((op) => (
                  <OperatorCard key={op.char_id} op={op} onOpenModal={openOperatorModal} />
                ))}
              </div>
            ) : filter.view === 'compact' ? (
              <div className="op-grid-compact">
                {visibleOps.map((op) => (
                  <CompactOperatorCard key={op.char_id} op={op} onOpenModal={openOperatorModal} />
                ))}
              </div>
            ) : (
              <OperatorTable ops={visibleOps} />
            )}
            {visibleCount < filtered.length && (
              <div ref={loadMoreRef} className="list-load-more">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setVisibleCount((c) => Math.min(filtered.length, c + batchSize))}
                >
                  已显示 {visibleOps.length} / {filtered.length} 条 · 点击加载更多
                </button>
              </div>
            )}
          </>
        )}
      </main>

      {mobileActiveCat && (
        <div
          key={mobileActiveCat}
          className="mobile-cat-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={`${CATEGORY_META[mobileActiveCat].title}专项筛选`}
        >
          <div className="mobile-cat-sheet-head">
            <div>
              <div className="rhine-kicker mono">HR // VECTOR CHANNEL</div>
              <strong className="sidebar-title">{CATEGORY_META[mobileActiveCat].title}</strong>
              <p className="mobile-cat-sheet-hint">点按包含/取消，长按 0.5 秒排除/取消</p>
            </div>
            <div className="facet-head-actions">
              <button
                type="button"
                className="btn-ghost"
                disabled={categoryActiveCount[mobileActiveCat] === 0}
                onClick={() => resetCategory(mobileActiveCat)}
              >
                重置本类
              </button>
              <button type="button" className="btn-accent" onClick={() => setMobileActiveCat(null)}>
                完成
              </button>
            </div>
          </div>
          <div className="mobile-cat-sheet-body">
            {(ops || facets) && renderCategoryContent(mobileActiveCat)}
          </div>
        </div>
      )}

      {(timelineOpen || timelineLoaded || timelineLoading) && (
        <Suspense fallback={null}>
          <TimelineModal
            open={timelineOpen}
            loading={timelineLoading}
            events={timeline}
            dateFrom={filter.dateFrom}
            dateTo={filter.dateTo}
            onApply={(from, to) => updateFilter({ ...filter, dateFrom: from, dateTo: to })}
            onClose={() => setTimelineOpen(false)}
          />
        </Suspense>
      )}
    </div>
  )
}
