/**
 * 筛选模型（2C 细化版）：
 * - 普通维度芯片：左键包含/取消（排除态左键直接取消），右键排除/取消，两者互斥
 * - 树状二级联动（职业/分支、获取大类/获取细分）：共用同一套未选/全选/半选/整类禁止求值器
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
  { key: 'block', label: '常态阻挡', get: (o) => [String(o.max_pot_block)] },
  { key: 'damage', label: '输出伤害', get: (o) => o.damage_types ?? [], multi: true },
  { key: 'anti_air', label: '对空能力', get: (o) => s(o.anti_air_type) },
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
  { key: 'rel_act', label: '实装活动类型', get: (o) => s(o.release_activity_type) },
  { key: 'acq_cat', label: '获取大类', get: (o) => o.acq_categories ?? [], multi: true },
  { key: 'acq', label: '获取细分', get: (o) => o.acq_tier2_list ?? [], multi: true },
  { key: 'garrison', label: '卫戍协议期次', get: (o) => o.garrison_phases ?? [], multi: true },
  { key: 'module_cnt', label: '模组数量', get: (o) => [`${o.module_count ?? 0}个`] },
  { key: 'skin_cnt', label: '皮肤数量', get: (o) => [`${o.skin_count ?? 0}套`] },
  { key: 'skin_brand', label: '服装制造系列', get: (o) => o.skin_brands ?? [], multi: true },
  { key: 'lim_series', label: '限定系列', get: (o) => s(o.limited_series) },
  { key: 'story_type', label: '剧情登场类型', get: (o) => o.story_types ?? [], multi: true },
  { key: 'story_group', label: '具体剧情活动', get: (o) => o.story_groups ?? [], multi: true },
  {
    key: 'flag',
    label: '特殊标记',
    multi: true,
    get: (o) =>
      [
        o.is_limited && '限定',
        o.is_limited_companion && '限定陪跑',
        o.is_collab && '联动',
        o.is_alter && '异格',
        o.is_class_change && '升变形态',
        o.garrison_appeared && '卫戍协议登场',
      ].filter(Boolean) as string[],
  },
]

export const DIM_BY_KEY = Object.fromEntries(DIMENSIONS.map((d) => [d.key, d]))

export const ACQ_SUBS_BY_CAT: Record<string, string[]> = {
  寻访抽取: ['标准寻访', '中坚寻访', '限定寻访', '联动寻访'],
  公开招募: [],
  商店兑换: ['红票商店(采购凭证)', '信用交易所', '危机合约/凭证商店'],
  免费赠送: ['活动赠送(含记录修复)', '主线剧情赠送', '常驻玩法奖励(集成战略)', '纪念/预约/签到赠送'],
}

export const ACQ_SUB_TO_CAT = new Map<string, string>(
  Object.entries(ACQ_SUBS_BY_CAT).flatMap(([cat, subs]) => subs.map((sub) => [sub, cat] as const)),
)

export interface FilterState {
  q: string
  chips: Record<string, Record<string, ChipState>>
  and: Record<string, boolean>
  costMin: string
  costMax: string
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

export function toggleAndDim(state: FilterState, dim: string): FilterState {
  const nextAnd: Record<string, boolean> = { ...state.and }
  if (nextAnd[dim]) delete nextAnd[dim]
  else nextAnd[dim] = true
  return { ...state, and: nextAnd }
}

/* ==================== 通用二级树状联动状态管理 ==================== */

export function getTreeVisualState(
  state: FilterState,
  parentDim: string,
  childDim: string,
  parentVal: string,
  childrenOfParent: string[],
): { mode: 'none' | 'all' | 'partial' | 'exclude'; incSubs: number; excSubs: number } {
  const pState = state.chips[parentDim]?.[parentVal]
  const subMap = state.chips[childDim] ?? {}
  if (pState === 'exclude') return { mode: 'exclude', incSubs: 0, excSubs: 0 }

  let incSubs = 0
  let excSubs = 0
  for (const sub of childrenOfParent) {
    if (subMap[sub] === 'include') incSubs++
    else if (subMap[sub] === 'exclude') excSubs++
  }

  if (pState === 'include') {
    if (incSubs === 0 && excSubs === 0) return { mode: 'all', incSubs: 0, excSubs: 0 }
    return { mode: 'partial', incSubs, excSubs }
  }
  if (incSubs > 0 || excSubs > 0) {
    if (childrenOfParent.length > 0 && incSubs === childrenOfParent.length && excSubs === 0) {
      return { mode: 'all', incSubs, excSubs }
    }
    return { mode: 'partial', incSubs, excSubs }
  }
  return { mode: 'none', incSubs: 0, excSubs: 0 }
}

export function leftClickTreeParent(
  state: FilterState,
  parentDim: string,
  childDim: string,
  parentVal: string,
  childrenOfParent: string[],
): FilterState {
  const vis = getTreeVisualState(state, parentDim, childDim, parentVal, childrenOfParent)
  const parentMap = { ...(state.chips[parentDim] ?? {}) }
  const childMap = { ...(state.chips[childDim] ?? {}) }
  for (const sub of childrenOfParent) delete childMap[sub]

  if (vis.mode === 'none') parentMap[parentVal] = 'include'
  else delete parentMap[parentVal]

  const chips = { ...state.chips }
  if (Object.keys(parentMap).length) chips[parentDim] = parentMap
  else delete chips[parentDim]
  if (Object.keys(childMap).length) chips[childDim] = childMap
  else delete chips[childDim]
  return { ...state, chips }
}

export function rightClickTreeParent(
  state: FilterState,
  parentDim: string,
  childDim: string,
  parentVal: string,
  childrenOfParent: string[],
): FilterState {
  const cur = state.chips[parentDim]?.[parentVal]
  const parentMap = { ...(state.chips[parentDim] ?? {}) }
  const childMap = { ...(state.chips[childDim] ?? {}) }
  for (const sub of childrenOfParent) delete childMap[sub]

  if (cur === 'exclude') delete parentMap[parentVal]
  else parentMap[parentVal] = 'exclude'

  const chips = { ...state.chips }
  if (Object.keys(parentMap).length) chips[parentDim] = parentMap
  else delete chips[parentDim]
  if (Object.keys(childMap).length) chips[childDim] = childMap
  else delete chips[childDim]
  return { ...state, chips }
}

export function leftClickTreeChild(
  state: FilterState,
  parentDim: string,
  childDim: string,
  parentVal: string,
  childVal: string,
  childrenOfParent: string[],
): FilterState {
  if (state.chips[parentDim]?.[parentVal] === 'exclude') return state

  const parentMap = { ...(state.chips[parentDim] ?? {}) }
  const childMap = { ...(state.chips[childDim] ?? {}) }
  const cur = childMap[childVal]

  if (cur === 'exclude' || cur === 'include') {
    delete childMap[childVal]
  } else {
    if (parentMap[parentVal] === 'include') delete parentMap[parentVal]
    childMap[childVal] = 'include'
  }

  const incCount = childrenOfParent.filter((x) => childMap[x] === 'include').length
  const excCount = childrenOfParent.filter((x) => childMap[x] === 'exclude').length
  if (childrenOfParent.length > 0 && incCount === childrenOfParent.length && excCount === 0) {
    for (const x of childrenOfParent) delete childMap[x]
    parentMap[parentVal] = 'include'
  }

  const chips = { ...state.chips }
  if (Object.keys(parentMap).length) chips[parentDim] = parentMap
  else delete chips[parentDim]
  if (Object.keys(childMap).length) chips[childDim] = childMap
  else delete chips[childDim]
  return { ...state, chips }
}

export function rightClickTreeChild(
  state: FilterState,
  parentDim: string,
  childDim: string,
  parentVal: string,
  childVal: string,
): FilterState {
  if (state.chips[parentDim]?.[parentVal] === 'exclude') return state
  return toggleExclude(state, childDim, childVal)
}

// 兼容导出原职业函数名，供 ProfessionTreeFilter 直接使用
export const getProfessionVisualState = (state: FilterState, prof: string, subsOfProf: string[]) =>
  getTreeVisualState(state, 'profession', 'sub', prof, subsOfProf)

export const leftClickProfession = (state: FilterState, prof: string, subsOfProf: string[]) =>
  leftClickTreeParent(state, 'profession', 'sub', prof, subsOfProf)

export const rightClickProfession = (state: FilterState, prof: string, subsOfProf: string[]) =>
  rightClickTreeParent(state, 'profession', 'sub', prof, subsOfProf)

export const leftClickSub = (state: FilterState, prof: string, sub: string, subsOfProf: string[]) =>
  leftClickTreeChild(state, 'profession', 'sub', prof, sub, subsOfProf)

export const rightClickSub = (state: FilterState, prof: string, sub: string) =>
  rightClickTreeChild(state, 'profession', 'sub', prof, sub)

export function activeCount(state: FilterState): number {
  const rangeCnt = [state.costMin, state.costMax, state.dateFrom, state.dateTo].filter(Boolean).length
  return Object.values(state.chips).reduce((n, m) => n + Object.keys(m).length, 0) + (state.q ? 1 : 0) + rangeCnt
}

interface CompiledTreeCond {
  parentMap: Record<string, ChipState>
  childMap: Record<string, ChipState>
  incParents: Set<string>
  incChildren: Set<string>
  hasInclude: boolean
  hasAny: boolean
  childToParent?: Map<string, string>
}

interface CompiledDimCond {
  key: string
  dim: DimensionDef
  excludes: Set<string>
  includes: string[]
  isAnd: boolean
}

export interface CompiledFilter {
  qLower: string
  costMinNum: number | null
  costMaxNum: number | null
  dateFrom: string
  dateTo: string
  profTree: CompiledTreeCond
  acqTree: CompiledTreeCond
  dims: CompiledDimCond[]
}

function compileTreeCond(
  state: FilterState,
  parentDim: string,
  childDim: string,
  childToParent?: Map<string, string>,
): CompiledTreeCond {
  const parentMap = state.chips[parentDim] ?? {}
  const childMap = state.chips[childDim] ?? {}
  const incParents = new Set<string>()
  const incChildren = new Set<string>()
  let hasExclude = false
  for (const [k, st] of Object.entries(parentMap)) {
    if (st === 'include') incParents.add(k)
    else if (st === 'exclude') hasExclude = true
  }
  for (const [k, st] of Object.entries(childMap)) {
    if (st === 'include') incChildren.add(k)
    else if (st === 'exclude') hasExclude = true
  }
  const hasInclude = incParents.size > 0 || incChildren.size > 0
  return {
    parentMap,
    childMap,
    incParents,
    incChildren,
    hasInclude,
    hasAny: hasInclude || hasExclude,
    childToParent,
  }
}

function matchesCompiledTree(opParentVals: string[], opChildVals: string[], cond: CompiledTreeCond): boolean {
  if (!cond.hasAny) return true
  const { parentMap, childMap, incParents, incChildren, hasInclude, childToParent } = cond

  for (let i = 0; i < opParentVals.length; i++) {
    if (parentMap[opParentVals[i]] === 'exclude') return false
  }
  for (let i = 0; i < opChildVals.length; i++) {
    if (childMap[opChildVals[i]] === 'exclude') return false
  }

  if (!hasInclude) return true

  for (let i = 0; i < opChildVals.length; i++) {
    if (incChildren.has(opChildVals[i])) return true
  }

  for (let i = 0; i < opParentVals.length; i++) {
    const pv = opParentVals[i]
    if (!incParents.has(pv)) continue
    if (childToParent) {
      let hasChildSelectedUnderParent = false
      for (const cName of incChildren) {
        if (childToParent.get(cName) === pv) {
          hasChildSelectedUnderParent = true
          break
        }
      }
      if (!hasChildSelectedUnderParent) return true
    } else {
      return true
    }
  }
  return false
}

function matchesCompiledDim(op: OperatorLite, cond: CompiledDimCond): boolean {
  const raw = cond.dim.get(op)
  if (raw.length === 0) {
    return cond.includes.length === 0
  }
  if (raw.length === 1) {
    const val = raw[0]
    if (cond.excludes.size > 0 && cond.excludes.has(val)) return false
    if (cond.includes.length === 0) return true
    if (cond.isAnd) return cond.includes.every((v) => v === val)
    return cond.includes.includes(val)
  }
  const values = new Set(raw)
  if (cond.excludes.size > 0) {
    for (const ex of cond.excludes) {
      if (values.has(ex)) return false
    }
  }
  if (cond.includes.length === 0) return true
  return cond.isAnd ? cond.includes.every((v) => values.has(v)) : cond.includes.some((v) => values.has(v))
}

function matchesGlobalFilter(op: OperatorLite, compiled: CompiledFilter): boolean {
  if (compiled.qLower) {
    const q = compiled.qLower
    const hitName = op.code_name.toLowerCase().includes(q) || op.appellation.toLowerCase().includes(q)
    if (!hitName) {
      const aliases = op.aliases
      let hitAlias = false
      if (aliases) {
        for (let i = 0; i < aliases.length; i++) {
          if (aliases[i].toLowerCase().includes(q)) {
            hitAlias = true
            break
          }
        }
      }
      if (!hitAlias) return false
    }
  }
  if (compiled.costMinNum !== null && op.max_pot_dp_cost < compiled.costMinNum) return false
  if (compiled.costMaxNum !== null && op.max_pot_dp_cost > compiled.costMaxNum) return false
  if (compiled.dateFrom && (!op.cn_release_date || op.cn_release_date < compiled.dateFrom)) return false
  if (compiled.dateTo && (!op.cn_release_date || op.cn_release_date > compiled.dateTo)) return false
  return true
}

/** 预编译筛选条件，避免在干员遍历热循环内反复构造 Set / Object.keys / Number */
export function compileFilter(state: FilterState, subToProf?: Map<string, string>): CompiledFilter {
  const dims: CompiledDimCond[] = []
  for (const [dimKey, chipMap] of Object.entries(state.chips)) {
    if (dimKey === 'profession' || dimKey === 'sub' || dimKey === 'acq_cat' || dimKey === 'acq') continue
    const dim = DIM_BY_KEY[dimKey]
    if (!dim) continue
    const excludes = new Set<string>()
    const includes: string[] = []
    for (const [v, st] of Object.entries(chipMap)) {
      if (st === 'exclude') excludes.add(v)
      else if (st === 'include') includes.push(v)
    }
    if (excludes.size > 0 || includes.length > 0) {
      dims.push({ key: dimKey, dim, excludes, includes, isAnd: Boolean(state.and[dimKey]) })
    }
  }
  return {
    qLower: state.q ? state.q.trim().toLowerCase() : '',
    costMinNum: state.costMin !== '' ? Number(state.costMin) : null,
    costMaxNum: state.costMax !== '' ? Number(state.costMax) : null,
    dateFrom: state.dateFrom,
    dateTo: state.dateTo,
    profTree: compileTreeCond(state, 'profession', 'sub', subToProf),
    acqTree: compileTreeCond(state, 'acq_cat', 'acq', ACQ_SUB_TO_CAT),
    dims,
  }
}

export function matchesCompiled(op: OperatorLite, compiled: CompiledFilter): boolean {
  if (!matchesGlobalFilter(op, compiled)) return false
  if (compiled.profTree.hasAny && !matchesCompiledTree([op.profession], [op.sub_profession], compiled.profTree)) {
    return false
  }
  if (
    compiled.acqTree.hasAny &&
    !matchesCompiledTree(op.acq_categories ?? [], op.acq_tier2_list ?? [], compiled.acqTree)
  ) {
    return false
  }
  for (let i = 0; i < compiled.dims.length; i++) {
    if (!matchesCompiledDim(op, compiled.dims[i])) return false
  }
  return true
}

export function matches(op: OperatorLite, state: FilterState, subToProf?: Map<string, string>): boolean {
  return matchesCompiled(op, compileFilter(state, subToProf))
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

const TREE_PROF_GROUP = '__TREE_PROF__'
const TREE_ACQ_GROUP = '__TREE_ACQ__'

function groupOfDim(dimKey: string): string {
  if (dimKey === 'profession' || dimKey === 'sub') return TREE_PROF_GROUP
  if (dimKey === 'acq_cat' || dimKey === 'acq') return TREE_ACQ_GROUP
  return dimKey
}

function accumulateDimValues(counts: Map<string, number>, dim: DimensionDef, op: OperatorLite): void {
  const vals = dim.get(op)
  if (vals.length === 0) return
  if (vals.length === 1) {
    const v = vals[0]
    counts.set(v, (counts.get(v) ?? 0) + 1)
    return
  }
  const seen = new Set<string>()
  for (let i = 0; i < vals.length; i++) {
    const v = vals[i]
    if (seen.has(v)) continue
    seen.add(v)
    counts.set(v, (counts.get(v) ?? 0) + 1)
  }
}

/**
 * 单次遍历批量计算多个维度的动态命中数（数学等价于逐维度调用 facetCounts）：
 * - 对每条干员先过全局条件，再检查所有活跃分面组；
 * - 0 组失败：所有目标维度 +1；
 * - 仅 1 组失败：仅归属该组的维度（忽略自身条件）+1；
 * - >=2 组失败：提前截断跳过。
 */
export function computeFacetCountsBatch(
  ops: OperatorLite[],
  compiled: CompiledFilter,
  dimKeys: readonly string[],
): Record<string, Map<string, number>> {
  const out: Record<string, Map<string, number>> = {}
  const dims: { key: string; dim: DimensionDef; map: Map<string, number> }[] = []
  const byGroup = new Map<string, { key: string; dim: DimensionDef; map: Map<string, number> }[]>()

  for (let i = 0; i < dimKeys.length; i++) {
    const key = dimKeys[i]
    const dim = DIM_BY_KEY[key]
    if (!dim) continue
    const map = new Map<string, number>()
    out[key] = map
    const entry = { key, dim, map }
    dims.push(entry)
    const g = groupOfDim(key)
    let list = byGroup.get(g)
    if (!list) {
      list = []
      byGroup.set(g, list)
    }
    list.push(entry)
  }

  const profActive = compiled.profTree.hasAny
  const acqActive = compiled.acqTree.hasAny
  const activeDims = compiled.dims
  const activeDimLen = activeDims.length

  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]
    if (!matchesGlobalFilter(op, compiled)) continue

    let failedGroup: string | null = null
    let failedCount = 0

    if (profActive && !matchesCompiledTree([op.profession], [op.sub_profession], compiled.profTree)) {
      failedGroup = TREE_PROF_GROUP
      failedCount = 1
    }

    if (
      acqActive &&
      !matchesCompiledTree(op.acq_categories ?? [], op.acq_tier2_list ?? [], compiled.acqTree)
    ) {
      if (failedCount >= 1) continue
      failedGroup = TREE_ACQ_GROUP
      failedCount = 1
    }

    for (let j = 0; j < activeDimLen; j++) {
      const cond = activeDims[j]
      if (!matchesCompiledDim(op, cond)) {
        failedCount++
        if (failedCount >= 2) break
        failedGroup = cond.key
      }
    }

    if (failedCount >= 2) continue

    if (failedCount === 0) {
      for (let k = 0; k < dims.length; k++) {
        accumulateDimValues(dims[k].map, dims[k].dim, op)
      }
    } else if (failedGroup !== null) {
      const targets = byGroup.get(failedGroup)
      if (targets) {
        for (let k = 0; k < targets.length; k++) {
          accumulateDimValues(targets[k].map, targets[k].dim, op)
        }
      }
    }
  }

  return out
}

/** 计算某个维度的动态命中数（忽略本维度自身条件；树状维度联合计算） */
export function facetCounts(
  ops: OperatorLite[],
  state: FilterState,
  dimKey: string,
  subToProf?: Map<string, string>,
): Map<string, number> {
  const compiled = compileFilter(state, subToProf)
  return computeFacetCountsBatch(ops, compiled, [dimKey])[dimKey] ?? new Map()
}

export function toSearchParams(state: FilterState): URLSearchParams {
  const p = new URLSearchParams()
  if (state.q) p.set('q', state.q)
  if (state.costMin) p.set('cmin', state.costMin)
  if (state.costMax) p.set('cmax', state.costMax)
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
  const legacyBlock = p.get('blk') ?? ''
  if (legacyBlock) {
    st.chips.block = { [legacyBlock]: 'include' }
  }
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
