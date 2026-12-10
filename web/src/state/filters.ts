/**
 * 筛选模型（2A 升级版）：
 * - 普通维度芯片：左键包含/取消（排除态左键直接取消），右键排除/取消，两者互斥
 * - 职业与分支：二级树状联动（主职业支持 未选 / 全选 / 半选定制 / 整类禁止）
 * - 维度之间恒为 AND；“排除”始终优先剔除
 * - 完整双向同步到 URL 查询串
 */
import type { OperatorLite } from '../api/types'

export type ChipState = 'include' | 'exclude'

export interface DimensionDef {
  key: string
  label: string
  get: (op: OperatorLite) => string[]
  multi?: boolean
}

const s = (v: unknown) => (v === null || v === undefined || v === '' ? [] : [String(v)])

export const DIMENSIONS: DimensionDef[] = [
  { key: 'rarity', label: '星级', get: (o) => [String(o.rarity_num)] },
  { key: 'profession', label: '职业', get: (o) => s(o.profession) },
  { key: 'sub', label: '分支', get: (o) => s(o.sub_profession) },
  { key: 'position', label: '位置', get: (o) => s(o.position) },
  { key: 'tag', label: '词缀', get: (o) => o.tags, multi: true },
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
  { key: 'garrison', label: '卫戍协议期次', get: (o) => o.garrison_phases ?? [], multi: true },
  { key: 'skin_cnt', label: '皮肤数量', get: (o) => [`${o.skin_count ?? 0}套`] },
  { key: 'skin_brand', label: '服装制造系列', get: (o) => o.skin_brands ?? [], multi: true },
  {
    key: 'flag',
    label: '标记',
    multi: true,
    get: (o) =>
      [
        o.main_story_appeared && '主线登场',
        o.garrison_appeared && '卫戍协议登场',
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
  chips: Record<string, Record<string, ChipState>>
  and: Record<string, boolean>
  costMin: string
  costMax: string
  block: string
  dateFrom: string
  dateTo: string
  sort: SortKey
  view: 'grid' | 'compact' | 'table'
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

function setDimChip(state: FilterState, dim: string, value: string, next: ChipState | undefined): FilterState {
  const dimChips = { ...(state.chips[dim] ?? {}) }
  if (next) dimChips[value] = next
  else delete dimChips[value]
  const chips = { ...state.chips, [dim]: dimChips }
  if (Object.keys(dimChips).length === 0) delete chips[dim]
  return { ...state, chips }
}

/** 左键点击芯片：未选 -> 包含；已包含 -> 取消；已排除 -> 直接取消 */
export function toggleInclude(state: FilterState, dim: string, value: string): FilterState {
  const cur = state.chips[dim]?.[value]
  return setDimChip(state, dim, value, cur === undefined ? 'include' : undefined)
}

/** 右键点击芯片：未选或已包含 -> 排除；已排除 -> 取消 */
export function toggleExclude(state: FilterState, dim: string, value: string): FilterState {
  const cur = state.chips[dim]?.[value]
  return setDimChip(state, dim, value, cur === 'exclude' ? undefined : 'exclude')
}

export function removeChip(state: FilterState, dim: string, value: string): FilterState {
  return setDimChip(state, dim, value, undefined)
}

/**
 * 职业与分支树状状态计算
 * 返回主职业展示态：'none' | 'all' | 'partial' | 'exclude'
 */
export function getProfessionVisualState(
  state: FilterState,
  prof: string,
  subsOfProf: string[],
): { mode: 'none' | 'all' | 'partial' | 'exclude'; incSubs: number; excSubs: number } {
  const pState = state.chips.profession?.[prof]
  const subMap = state.chips.sub ?? {}
  if (pState === 'exclude') return { mode: 'exclude', incSubs: 0, excSubs: 0 }

  let incSubs = 0
  let excSubs = 0
  for (const sub of subsOfProf) {
    if (subMap[sub] === 'include') incSubs++
    else if (subMap[sub] === 'exclude') excSubs++
  }

  if (pState === 'include') {
    if (incSubs === 0 && excSubs === 0) return { mode: 'all', incSubs: 0, excSubs: 0 }
    return { mode: 'partial', incSubs, excSubs }
  }
  if (incSubs > 0 || excSubs > 0) {
    if (subsOfProf.length > 0 && incSubs === subsOfProf.length && excSubs === 0) {
      return { mode: 'all', incSubs, excSubs }
    }
    return { mode: 'partial', incSubs, excSubs }
  }
  return { mode: 'none', incSubs: 0, excSubs: 0 }
}

/** 左键点击大职业左半区：未选 -> 全选；已全选/半选/禁止 -> 彻底取消该职业与旗下分支 */
export function leftClickProfession(state: FilterState, prof: string, subsOfProf: string[]): FilterState {
  const vis = getProfessionVisualState(state, prof, subsOfProf)
  const profMap = { ...(state.chips.profession ?? {}) }
  const subMap = { ...(state.chips.sub ?? {}) }
  for (const sub of subsOfProf) delete subMap[sub]

  if (vis.mode === 'none') {
    profMap[prof] = 'include'
  } else {
    delete profMap[prof]
  }

  const chips = { ...state.chips }
  if (Object.keys(profMap).length) chips.profession = profMap
  else delete chips.profession
  if (Object.keys(subMap).length) chips.sub = subMap
  else delete chips.sub
  return { ...state, chips }
}

/** 右键点击大职业左半区：整类禁止（同时清空旗下所有分支使其失效）或取消禁止 */
export function rightClickProfession(state: FilterState, prof: string, subsOfProf: string[]): FilterState {
  const cur = state.chips.profession?.[prof]
  const profMap = { ...(state.chips.profession ?? {}) }
  const subMap = { ...(state.chips.sub ?? {}) }
  for (const sub of subsOfProf) delete subMap[sub]

  if (cur === 'exclude') delete profMap[prof]
  else profMap[prof] = 'exclude'

  const chips = { ...state.chips }
  if (Object.keys(profMap).length) chips.profession = profMap
  else delete chips.profession
  if (Object.keys(subMap).length) chips.sub = subMap
  else delete chips.sub
  return { ...state, chips }
}

/** 左键点击具体分支：若父职业被禁止则无视；否则切换包含/取消（若全选满则归并回父职业全选） */
export function leftClickSub(state: FilterState, prof: string, sub: string, subsOfProf: string[]): FilterState {
  if (state.chips.profession?.[prof] === 'exclude') return state

  const profMap = { ...(state.chips.profession ?? {}) }
  const subMap = { ...(state.chips.sub ?? {}) }
  const cur = subMap[sub]

  if (cur === 'exclude') {
    delete subMap[sub]
  } else if (cur === 'include') {
    delete subMap[sub]
  } else {
    // 若父职业原本处于全选态且尚未点任何子分支，点选某分支则进入“精准选此分支”的半选态
    if (profMap[prof] === 'include') {
      delete profMap[prof]
    }
    subMap[sub] = 'include'
  }

  // 如果该职业下全部分支都被显式点选为 include，自动归并回父职业全选
  const incCount = subsOfProf.filter((x) => subMap[x] === 'include').length
  const excCount = subsOfProf.filter((x) => subMap[x] === 'exclude').length
  if (subsOfProf.length > 0 && incCount === subsOfProf.length && excCount === 0) {
    for (const x of subsOfProf) delete subMap[x]
    profMap[prof] = 'include'
  }

  const chips = { ...state.chips }
  if (Object.keys(profMap).length) chips.profession = profMap
  else delete chips.profession
  if (Object.keys(subMap).length) chips.sub = subMap
  else delete chips.sub
  return { ...state, chips }
}

/** 右键点击具体分支：若父职业被禁止则无视；否则互斥切换排除/取消 */
export function rightClickSub(state: FilterState, prof: string, sub: string): FilterState {
  if (state.chips.profession?.[prof] === 'exclude') return state
  return toggleExclude(state, 'sub', sub)
}

export function activeCount(state: FilterState): number {
  const rangeCnt = [state.costMin, state.costMax, state.block, state.dateFrom, state.dateTo].filter(Boolean).length
  return Object.values(state.chips).reduce((n, m) => n + Object.keys(m).length, 0) + (state.q ? 1 : 0) + rangeCnt
}

/**
 * 职业与分支的联合树状求值：
 * 1) 主职业被排除 OR 具体分支被排除 -> 剔除
 * 2) 无任何主职业/分支包含 -> 放行
 * 3) 有包含时，若干员属于“已选具体分支”命中；或属于“已选主职业且该职业下未进一步限定具体分支”命中
 */
function matchesProfessionTree(op: OperatorLite, state: FilterState, subToProf?: Map<string, string>): boolean {
  const profMap = state.chips.profession ?? {}
  const subMap = state.chips.sub ?? {}

  if (profMap[op.profession] === 'exclude') return false
  if (subMap[op.sub_profession] === 'exclude') return false

  const incProfs = new Set(Object.keys(profMap).filter((k) => profMap[k] === 'include'))
  const incSubs = new Set(Object.keys(subMap).filter((k) => subMap[k] === 'include'))

  if (incProfs.size === 0 && incSubs.size === 0) return true
  if (incSubs.has(op.sub_profession)) return true

  if (incProfs.has(op.profession)) {
    // 若该职业底下已勾选具体分支，则只放行那些具体分支
    if (subToProf) {
      for (const sName of incSubs) {
        if (subToProf.get(sName) === op.profession) return false
      }
    }
    return true
  }
  return false
}

export function matches(op: OperatorLite, state: FilterState, subToProf?: Map<string, string>): boolean {
  if (state.q) {
    const q = state.q.trim().toLowerCase()
    if (q) {
      const hitName = op.code_name.toLowerCase().includes(q) || op.appellation.toLowerCase().includes(q)
      const hitAlias = (op.aliases ?? []).some((a) => a.toLowerCase().includes(q))
      if (!hitName && !hitAlias) return false
    }
  }
  if (state.costMin !== '' && op.max_pot_dp_cost < Number(state.costMin)) return false
  if (state.costMax !== '' && op.max_pot_dp_cost > Number(state.costMax)) return false
  if (state.block !== '' && op.max_pot_block !== Number(state.block)) return false
  if (state.dateFrom && (!op.cn_release_date || op.cn_release_date < state.dateFrom)) return false
  if (state.dateTo && (!op.cn_release_date || op.cn_release_date > state.dateTo)) return false

  if (!matchesProfessionTree(op, state, subToProf)) return false

  for (const [dimKey, chipMap] of Object.entries(state.chips)) {
    if (dimKey === 'profession' || dimKey === 'sub') continue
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

/** 计算某个维度的动态命中数（忽略本维度自身条件；职业/分支联合计算） */
export function facetCounts(
  ops: OperatorLite[],
  state: FilterState,
  dimKey: string,
  subToProf?: Map<string, string>,
): Map<string, number> {
  const dim = DIM_BY_KEY[dimKey]
  const rest: FilterState = { ...state, chips: { ...state.chips } }
  if (dimKey === 'profession' || dimKey === 'sub') {
    delete rest.chips.profession
    delete rest.chips.sub
  } else {
    delete rest.chips[dimKey]
  }
  const counts = new Map<string, number>()
  for (const op of ops) {
    if (!matches(op, rest, subToProf)) continue
    for (const v of new Set(dim.get(op))) counts.set(v, (counts.get(v) ?? 0) + 1)
  }
  return counts
}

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
  const v = p.get('view')
  if (v === 'table' || v === 'compact') st.view = v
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

const LAST_SEARCH_KEY = 'arknights_last_search_qs'

export function saveLastSearch(params: URLSearchParams): void {
  try {
    const qs = params.toString()
    if (qs) sessionStorage.setItem(LAST_SEARCH_KEY, `?${qs}`)
    else sessionStorage.removeItem(LAST_SEARCH_KEY)
  } catch {
    /* 隐私模式等环境忽略 storage 异常 */
  }
}

export function loadLastSearch(): string {
  try {
    return sessionStorage.getItem(LAST_SEARCH_KEY) ?? ''
  } catch {
    return ''
  }
}
