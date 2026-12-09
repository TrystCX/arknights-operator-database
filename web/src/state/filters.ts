/**
 * 筛选模型：
 * - 每个取值三态：未选 / 包含 / 排除
 * - 同一维度内多个“包含”默认 OR，可切换 AND（多值字段如标签才有意义）
 * - 维度之间恒为 AND；“排除”始终生效
 * - 状态与 URL 查询串双向同步，便于分享
 */
import type { OperatorLite } from '../api/types'

export type ChipState = 'include' | 'exclude'

export interface DimensionDef {
  key: string
  label: string
  /** 从干员取出一个或多个可比较的值 */
  get: (op: OperatorLite) => string[]
  multi?: boolean // 多值字段，支持 AND
}

const s = (v: unknown) => (v === null || v === undefined || v === '' ? [] : [String(v)])

export const DIMENSIONS: DimensionDef[] = [
  { key: 'rarity', label: '星级', get: (o) => [String(o.rarity_num)] },
  { key: 'profession', label: '职业', get: (o) => s(o.profession) },
  { key: 'sub', label: '分支', get: (o) => s(o.sub_profession) },
  { key: 'position', label: '部署位', get: (o) => s(o.position) },
  { key: 'faction', label: '阵营', get: (o) => s(o.faction) },
  { key: 'race', label: '种族', get: (o) => s(o.race) },
  { key: 'birthplace', label: '出身地', get: (o) => s(o.birthplace) },
  { key: 'gender', label: '性别', get: (o) => s(o.gender) },
  { key: 'infected', label: '矿石病', get: (o) => s(o.is_infected) },
  { key: 'strength', label: '物理强度', get: (o) => s(o.exam_physical_strength) },
  { key: 'mobility', label: '战场机动', get: (o) => s(o.exam_mobility) },
  { key: 'resilience', label: '生理耐受', get: (o) => s(o.exam_physical_resilience) },
  { key: 'tactics', label: '战术规划', get: (o) => s(o.exam_tactical_acumen) },
  { key: 'combat', label: '战斗技巧', get: (o) => s(o.exam_combat_skill) },
  { key: 'arts', label: '源石技艺适应性', get: (o) => s(o.exam_originium_arts_assimilation) },
  { key: 'year', label: '实装年份', get: (o) => s(o.cn_release_date?.slice(0, 4)) },
  { key: 'acq', label: '获取方式', get: (o) => o.acq_tier2_list, multi: true },
  { key: 'tag', label: '词条', get: (o) => o.tags, multi: true },
  {
    key: 'flag',
    label: '标记',
    multi: true,
    get: (o) =>
      [
        o.main_story_appeared && '主线登场',
        o.is_alter && '异格',
        o.is_collab && '联动',
        o.is_limited && '限定',
        o.is_class_change && '升变形态',
      ].filter(Boolean) as string[],
  },
]

export const DIM_BY_KEY = Object.fromEntries(DIMENSIONS.map((d) => [d.key, d]))

export interface FilterState {
  q: string
  chips: Record<string, Record<string, ChipState>> // dim -> value -> state
  and: Record<string, boolean> // dim -> 是否 AND
  costMin: string
  costMax: string
  block: string
  dateFrom: string
  dateTo: string
  sort: SortKey
  view: 'grid' | 'table'
}

export type SortKey = 'release' | 'rarity' | 'name' | 'cost' | 'atk' | 'hp'

export const SORTS: { key: SortKey; label: string }[] = [
  { key: 'release', label: '实装时间' },
  { key: 'rarity', label: '星级' },
  { key: 'name', label: '代号' },
  { key: 'cost', label: '部署费用' },
  { key: 'atk', label: '攻击' },
  { key: 'hp', label: '生命' },
]

export const emptyFilter = (): FilterState => ({
  q: '',
  chips: {},
  and: {},
  costMin: '',
  costMax: '',
  block: '',
  dateFrom: '',
  dateTo: '',
  sort: 'release',
  view: 'grid',
})

export function cycleChip(state: FilterState, dim: string, value: string): FilterState {
  const cur = state.chips[dim]?.[value]
  const next: ChipState | undefined = cur === undefined ? 'include' : cur === 'include' ? 'exclude' : undefined
  const dimChips = { ...(state.chips[dim] ?? {}) }
  if (next) dimChips[value] = next
  else delete dimChips[value]
  const chips = { ...state.chips, [dim]: dimChips }
  if (Object.keys(dimChips).length === 0) delete chips[dim]
  return { ...state, chips }
}

export function removeChip(state: FilterState, dim: string, value: string): FilterState {
  const dimChips = { ...(state.chips[dim] ?? {}) }
  delete dimChips[value]
  const chips = { ...state.chips, [dim]: dimChips }
  if (Object.keys(dimChips).length === 0) delete chips[dim]
  return { ...state, chips }
}

export function activeCount(state: FilterState): number {
  const rangeCnt = [state.costMin, state.costMax, state.block, state.dateFrom, state.dateTo].filter(Boolean).length
  return Object.values(state.chips).reduce((n, m) => n + Object.keys(m).length, 0) + (state.q ? 1 : 0) + rangeCnt
}

export function matches(op: OperatorLite, state: FilterState): boolean {
  if (state.q) {
    const q = state.q.trim().toLowerCase()
    if (q && !op.code_name.toLowerCase().includes(q) && !op.appellation.toLowerCase().includes(q)) return false
  }
  if (state.costMin !== '' && op.max_pot_dp_cost < Number(state.costMin)) return false
  if (state.costMax !== '' && op.max_pot_dp_cost > Number(state.costMax)) return false
  if (state.block !== '' && op.max_pot_block !== Number(state.block)) return false
  if (state.dateFrom && (!op.cn_release_date || op.cn_release_date < state.dateFrom)) return false
  if (state.dateTo && (!op.cn_release_date || op.cn_release_date > state.dateTo)) return false
  for (const [dimKey, chipMap] of Object.entries(state.chips)) {
    const dim = DIM_BY_KEY[dimKey]
    if (!dim) continue
    const values = new Set(dim.get(op))
    const includes: string[] = []
    for (const [v, st] of Object.entries(chipMap)) {
      if (st === 'exclude' && values.has(v)) return false
      if (st === 'include') includes.push(v)
    }
    if (includes.length) {
      const ok = state.and[dimKey] ? includes.every((v) => values.has(v)) : includes.some((v) => values.has(v))
      if (!ok) return false
    }
  }
  return true
}

export function sortOps(ops: OperatorLite[], key: SortKey): OperatorLite[] {
  const arr = [...ops]
  const byName = (a: OperatorLite, b: OperatorLite) => a.code_name.localeCompare(b.code_name, 'zh-Hans-CN')
  const cmp: Record<SortKey, (a: OperatorLite, b: OperatorLite) => number> = {
    release: (a, b) => (b.cn_release_date ?? '').localeCompare(a.cn_release_date ?? '') || b.rarity_num - a.rarity_num,
    rarity: (a, b) => b.rarity_num - a.rarity_num || (b.cn_release_date ?? '').localeCompare(a.cn_release_date ?? ''),
    name: byName,
    cost: (a, b) => a.max_pot_dp_cost - b.max_pot_dp_cost || byName(a, b),
    atk: (a, b) => b.max_atk - a.max_atk,
    hp: (a, b) => b.max_hp - a.max_hp,
  }
  return arr.sort(cmp[key])
}

/** 计数：在“其他维度条件不变”的前提下，选中某值后会有多少结果（经典 facet 计数）。 */
export function facetCounts(ops: OperatorLite[], state: FilterState, dimKey: string): Map<string, number> {
  const dim = DIM_BY_KEY[dimKey]
  const rest: FilterState = { ...state, chips: { ...state.chips } }
  delete rest.chips[dimKey]
  const counts = new Map<string, number>()
  for (const op of ops) {
    if (!matches(op, rest)) continue
    for (const v of new Set(dim.get(op))) counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  return counts
}

// ---- URL 同步：?q=&sort=&view=&f.rarity=6,5&x.flag=联动&and=tag ----
export function toSearchParams(state: FilterState): URLSearchParams {
  const p = new URLSearchParams()
  if (state.q) p.set('q', state.q)
  if (state.costMin) p.set('cmin', state.costMin)
  if (state.costMax) p.set('cmax', state.costMax)
  if (state.block) p.set('blk', state.block)
  if (state.dateFrom) p.set('from', state.dateFrom)
  if (state.dateTo) p.set('to', state.dateTo)
  if (state.sort !== 'release') p.set('sort', state.sort)
  if (state.view !== 'grid') p.set('view', state.view)
  for (const [dim, m] of Object.entries(state.chips)) {
    const inc = Object.keys(m).filter((v) => m[v] === 'include')
    const exc = Object.keys(m).filter((v) => m[v] === 'exclude')
    if (inc.length) p.set(`f.${dim}`, inc.join(','))
    if (exc.length) p.set(`x.${dim}`, exc.join(','))
  }
  const ands = Object.keys(state.and).filter((k) => state.and[k])
  if (ands.length) p.set('and', ands.join(','))
  return p
}

export function fromSearchParams(p: URLSearchParams): FilterState {
  const st = emptyFilter()
  st.q = p.get('q') ?? ''
  st.costMin = p.get('cmin') ?? ''
  st.costMax = p.get('cmax') ?? ''
  st.block = p.get('blk') ?? ''
  st.dateFrom = p.get('from') ?? ''
  st.dateTo = p.get('to') ?? ''
  const sort = p.get('sort') as SortKey | null
  if (sort && SORTS.some((x) => x.key === sort)) st.sort = sort
  if (p.get('view') === 'table') st.view = 'table'
  for (const [k, v] of p.entries()) {
    const m = /^([fx])\.(.+)$/.exec(k)
    if (!m || !DIM_BY_KEY[m[2]]) continue
    const dim = m[2]
    st.chips[dim] ??= {}
    for (const val of v.split(',').filter(Boolean)) st.chips[dim][val] = m[1] === 'f' ? 'include' : 'exclude'
  }
  for (const k of (p.get('and') ?? '').split(',').filter(Boolean)) st.and[k] = true
  return st
}
