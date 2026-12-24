import { createElement, type ReactNode } from 'react'
import type {
  Module,
  ModuleStage,
  ModuleStageTalentEffect,
  ModuleStageTraitEffect,
  OperatorDetail,
  PhaseStats,
  PotentialRank,
  RangeCell,
  Skill,
  SkillLevel,
  Talent,
  TalentCandidate,
} from '../api/types'

export type ModuleStageLevel = 1 | 2 | 3

export interface CombatControlState {
  phase: number
  level: number
  trust: number
  potential: number
  equipId: string | null
  moduleStage: ModuleStageLevel
}

export interface CombatPreset {
  id: 'max' | 'e2_60' | 'e2_1'
  label: string
  hint: string
  state: CombatControlState
}

export interface StatBreakdownItem {
  key: 'max_hp' | 'atk' | 'def' | 'magic_resistance' | 'cost' | 'block_cnt' | 'attack_interval' | 'respawn_time'
  label: string
  value: number
  unit: string
  base: number
  favor: number
  potential: number
  module: number
  aspdBonus?: number
}

export interface TalentSlotView {
  slotNumber: 1 | 2
  empty: boolean
  name: string
  description: string
  richDescription: string
  locked: boolean
  unlockText: string
  unlockPhase: number
  unlockLevel: number
  enhancedByPotential: number
  enhancedByModule: { equipName: string; typeName: string; stage: number } | null
  isModuleAdded: boolean
  allCandidates: TalentCandidate[]
  moduleEffects: { equipName: string; typeName: string; stage: number; effect: ModuleStageTalentEffect }[]
}

export interface TraitView {
  baseText: string
  baseRich: string
  moduleEffects: {
    mode: 'add' | 'override'
    description: string
    richDescription: string
    equipName: string
    typeName: string
    stage: number
  }[]
}

export interface RangeDiffView {
  baseRangeId: string | null
  effectiveRangeId: string | null
  baseCells: RangeCell[]
  addedCells: RangeCell[]
  expandedCount: number
}

export interface CombatSnapshot {
  phaseIndex: number
  maxPhase: number
  maxLevel: number
  maxPotential: number
  stats: StatBreakdownItem[]
  trait: TraitView
  talents: [TalentSlotView, TalentSlotView]
  range: RangeDiffView
  activePotentials: PotentialRank[]
  activeModule: Module | null
  activeModuleStage: ModuleStage | null
  modulePreviewLocked: boolean
  moduleUnlockText: string
}

export const MODULE_ATTR_LABELS: Record<string, string> = {
  max_hp: '生命',
  atk: '攻击',
  def: '防御',
  magic_resistance: '法抗',
  cost: '费用',
  block_cnt: '阻挡',
  attack_speed: '攻速',
  respawn_time: '再部署',
}

export function formatPhaseShort(phase: number): string {
  return `精 ${phase}`
}

export function formatPhaseLabel(phase: number): string {
  return `精英 ${phase}`
}

function scoreModuleAttributes(mod: Module): number {
  const stage3 = mod.stages?.find((s) => s.level === 3) ?? mod.stages?.[mod.stages.length - 1]
  const a = stage3?.attributes
  if (!a) return 0
  return (
    (a.atk ?? 0) * 1.2 +
    (a.max_hp ?? 0) * 0.25 +
    (a.def ?? 0) * 1.0 +
    (a.attack_speed ?? 0) * 8 +
    (a.magic_resistance ?? 0) * 6 +
    Math.abs(a.cost ?? 0) * 15 +
    Math.abs(a.respawn_time ?? 0) * 5 +
    (a.block_cnt ?? 0) * 40
  )
}

/**
 * 选取默认装配的主力常规模组：
 * 1. 严格排除 is_special == true 的特限模组（如 ISW-α / β 限定模式证章）
 * 2. 若仅 1 个常规模组则直接选用
 * 3. 若有多个常规模组：优先 Δ 模组（type_code === 'D'），否则取 Stage 3 综合属性加成最高者
 */
export function pickDefaultModule(modules: Module[] | undefined): Module | null {
  const regular = (modules ?? []).filter((m) => !m.is_special)
  if (regular.length === 0) return null
  if (regular.length === 1) return regular[0]

  const deltaMod = regular.find((m) => m.type_code === 'D')
  if (deltaMod) return deltaMod

  let best = regular[0]
  let bestScore = scoreModuleAttributes(best)
  for (let i = 1; i < regular.length; i++) {
    const sc = scoreModuleAttributes(regular[i])
    if (sc > bestScore) {
      bestScore = sc
      best = regular[i]
    }
  }
  return best
}

export function getMaxPotential(op: OperatorDetail): number {
  const potCount = op.combat?.potentials?.length ?? 0
  return potCount > 0 ? potCount + 1 : 1
}

export function getMaxPhase(op: OperatorDetail): number {
  const phases = op.combat?.phases ?? []
  return phases.length > 0 ? phases.length - 1 : 0
}

export function createDefaultCombatState(op: OperatorDetail): CombatControlState {
  const phases = op.combat?.phases ?? []
  const maxPhase = Math.max(0, phases.length - 1)
  const maxLevel = phases[maxPhase]?.max_level ?? 1
  const defaultMod = pickDefaultModule(op.modules)
  return {
    phase: maxPhase,
    level: maxLevel,
    trust: 200,
    potential: getMaxPotential(op),
    equipId: defaultMod?.equip_id ?? null,
    moduleStage: 3,
  }
}

/**
 * 严格生成最多 3 个一键预设（不含“初始 Lv.1”）：
 * 1. 精二满级（或精一满级 / 满级满配）：最高阶段 + 满级 + 信赖 200% + 满潜 + 默认非特限常规模组 Stage 3
 * 2. 精二 60 级（仅最高阶段 >= 2 且满级 >= 60）：精 2 + Lv.60 + 信赖 200% + 潜能 1 + 无模组
 * 3. 精二 1 级（精 1 干员显示精一 1 级；无精英化干员不显示）：最高阶段 + Lv.1 + 信赖 200% + 潜能 1 + 无模组
 */
export function getCombatPresets(op: OperatorDetail): CombatPreset[] {
  const phases = op.combat?.phases ?? []
  const maxPhase = Math.max(0, phases.length - 1)
  const maxLevel = phases[maxPhase]?.max_level ?? 1
  const maxPot = getMaxPotential(op)
  const defaultMod = pickDefaultModule(op.modules)

  const presets: CombatPreset[] = [
    {
      id: 'max',
      label: maxPhase >= 2 ? '精二满级' : maxPhase === 1 ? '精一满级' : '满级满配',
      hint: defaultMod
        ? `满级 · 满信赖 · 满潜 · ${defaultMod.type_name} Lv.3`
        : '满级 · 满信赖 · 满潜 · 无模组',
      state: {
        phase: maxPhase,
        level: maxLevel,
        trust: 200,
        potential: maxPot,
        equipId: defaultMod?.equip_id ?? null,
        moduleStage: 3,
      },
    },
  ]

  if (maxPhase >= 2 && maxLevel >= 60) {
    presets.push({
      id: 'e2_60',
      label: '精二 60 级',
      hint: '精 2 Lv.60 · 满信赖 · 潜 1 · 无模组',
      state: {
        phase: 2,
        level: 60,
        trust: 200,
        potential: 1,
        equipId: null,
        moduleStage: 3,
      },
    })
  }

  if (maxPhase >= 1) {
    presets.push({
      id: 'e2_1',
      label: maxPhase >= 2 ? '精二 1 级' : '精一 1 级',
      hint: `精 ${maxPhase} Lv.1 · 满信赖 · 潜 1 · 无模组`,
      state: {
        phase: maxPhase,
        level: 1,
        trust: 200,
        potential: 1,
        equipId: null,
        moduleStage: 3,
      },
    })
  }

  return presets
}

export function statesEqual(a: CombatControlState, b: CombatControlState): boolean {
  return (
    a.phase === b.phase &&
    a.level === b.level &&
    a.trust === b.trust &&
    a.potential === b.potential &&
    a.equipId === b.equipId &&
    (a.equipId === null || a.moduleStage === b.moduleStage)
  )
}

function lerpStat(minVal: number, maxVal: number, level: number, maxLevel: number): number {
  if (maxLevel <= 1) return minVal
  const ratio = Math.min(1, Math.max(0, (level - 1) / (maxLevel - 1)))
  return minVal + (maxVal - minVal) * ratio
}

function pickBestTraitCandidate(
  candidates: { unlock_phase: number; required_potential: number; description: string; rich_description?: string }[],
  phase: number,
  potential: number,
) {
  if (candidates.length === 0) return null
  const unlocked = candidates.filter((c) => c.unlock_phase <= phase && c.required_potential <= potential - 1)
  if (unlocked.length > 0) return unlocked[unlocked.length - 1]
  return candidates[0]
}

function pickBestModuleTraitEffects(effects: ModuleStageTraitEffect[], potential: number): ModuleStageTraitEffect[] {
  const byMode = new Map<string, ModuleStageTraitEffect>()
  for (const eff of effects) {
    if (eff.required_potential > potential - 1) continue
    const prev = byMode.get(eff.mode)
    if (!prev || eff.required_potential >= prev.required_potential) {
      byMode.set(eff.mode, eff)
    }
  }
  return Array.from(byMode.values())
}

function pickBestModuleTalentEffect(
  effects: ModuleStageTalentEffect[],
  talentIndex: number,
  potential: number,
): ModuleStageTalentEffect | null {
  let best: ModuleStageTalentEffect | null = null
  for (const eff of effects) {
    if (eff.talent_index !== talentIndex) continue
    if (eff.required_potential > potential - 1) continue
    if (!best || eff.required_potential >= best.required_potential) {
      best = eff
    }
  }
  return best
}

function buildTalentSlot(
  slotNumber: 1 | 2,
  talent: Talent | undefined,
  phase: number,
  level: number,
  potential: number,
  activeModule: Module | null,
  activeStage: ModuleStage | null,
): TalentSlotView {
  const slotIdx = slotNumber - 1
  const modTalentEff =
    activeModule && activeStage
      ? pickBestModuleTalentEffect(activeStage.talent_effects ?? [], slotIdx, potential)
      : null
  const modAddedEff =
    !talent && slotNumber === 2 && activeModule && activeStage
      ? pickBestModuleTalentEffect(activeStage.talent_effects ?? [], -1, potential)
      : null

  const moduleEffects: TalentSlotView['moduleEffects'] = []
  if (activeModule && activeStage && modTalentEff) {
    moduleEffects.push({
      equipName: activeModule.name,
      typeName: activeModule.type_name,
      stage: activeStage.level,
      effect: modTalentEff,
    })
  }

  // 空槽位：若装备了新增第二天赋的模组（如鞭刃），自动点亮槽位 II
  if (!talent) {
    if (modAddedEff && activeModule && activeStage) {
      return {
        slotNumber,
        empty: false,
        name: modAddedEff.name || `模组天赋`,
        description: modAddedEff.description,
        richDescription: modAddedEff.rich_description || modAddedEff.description,
        locked: false,
        unlockText: `模组 Lv.${activeStage.level} 新增`,
        unlockPhase: activeModule.unlock_phase ?? 2,
        unlockLevel: activeModule.unlock_level ?? 60,
        enhancedByPotential: modAddedEff.required_potential > 0 ? modAddedEff.required_potential + 1 : 0,
        enhancedByModule: {
          equipName: activeModule.name,
          typeName: activeModule.type_name,
          stage: activeStage.level,
        },
        isModuleAdded: true,
        allCandidates: [],
        moduleEffects: [
          {
            equipName: activeModule.name,
            typeName: activeModule.type_name,
            stage: activeStage.level,
            effect: modAddedEff,
          },
        ],
      }
    }
    return {
      slotNumber,
      empty: true,
      name: '',
      description: '',
      richDescription: '',
      locked: false,
      unlockText: '',
      unlockPhase: 0,
      unlockLevel: 1,
      enhancedByPotential: 0,
      enhancedByModule: null,
      isModuleAdded: false,
      allCandidates: [],
      moduleEffects: [],
    }
  }

  const cands = talent.candidates ?? []
  const eligible = cands.filter(
    (c) =>
      (c.unlock_phase < phase || (c.unlock_phase === phase && c.unlock_level <= level)) &&
      c.required_potential <= potential - 1,
  )
  const locked = cands.length > 0 && eligible.length === 0
  const chosen: TalentCandidate | null =
    eligible.length > 0 ? eligible[eligible.length - 1] : cands.length > 0 ? cands[0] : null

  const minPhase = chosen?.unlock_phase ?? 0
  const minLevel = chosen?.unlock_level ?? 1
  const unlockText =
    minPhase > 0
      ? minLevel > 1
        ? `精 ${minPhase} Lv.${minLevel} 解锁`
        : `精英 ${minPhase} 解锁`
      : '初始解锁'

  const useModule = Boolean(modTalentEff && activeModule && activeStage && !locked)
  const baseName = chosen?.name || talent.name || `天赋 ${slotNumber}`
  const baseDesc = chosen?.description || talent.description || ''
  const baseRich = chosen?.rich_description || talent.rich_description || baseDesc

  return {
    slotNumber,
    empty: false,
    name: useModule && modTalentEff?.name ? modTalentEff.name : baseName,
    description: useModule && modTalentEff ? modTalentEff.description : baseDesc,
    richDescription:
      useModule && modTalentEff ? modTalentEff.rich_description || modTalentEff.description : baseRich,
    locked,
    unlockText,
    unlockPhase: minPhase,
    unlockLevel: minLevel,
    enhancedByPotential:
      !useModule && chosen && chosen.required_potential > 0 ? chosen.required_potential + 1 : 0,
    enhancedByModule:
      useModule && activeModule && activeStage
        ? {
            equipName: activeModule.name,
            typeName: activeModule.type_name,
            stage: activeStage.level,
          }
        : null,
    isModuleAdded: false,
    allCandidates: cands,
    moduleEffects,
  }
}

export function computeRangeDiff(
  rangesMap: Record<string, RangeCell[]> | undefined,
  baseRangeId: string | null,
  overrideRangeId: string | null,
): RangeDiffView {
  const dict = rangesMap ?? {}
  const baseCells = baseRangeId ? (dict[baseRangeId] ?? []) : []
  if (!overrideRangeId || overrideRangeId === baseRangeId) {
    return {
      baseRangeId,
      effectiveRangeId: baseRangeId,
      baseCells,
      addedCells: [],
      expandedCount: 0,
    }
  }
  const effCells = dict[overrideRangeId] ?? baseCells
  const baseKeySet = new Set(baseCells.map((c) => `${c.row},${c.col}`))
  const addedCells = effCells.filter((c) => !baseKeySet.has(`${c.row},${c.col}`))
  return {
    baseRangeId,
    effectiveRangeId: overrideRangeId,
    baseCells,
    addedCells,
    expandedCount: addedCells.length,
  }
}

export function computeCombatSnapshot(op: OperatorDetail, state: CombatControlState): CombatSnapshot {
  const combat = op.combat
  const phases = combat?.phases ?? []
  const maxPhase = Math.max(0, phases.length - 1)
  const phaseIndex = Math.min(Math.max(0, state.phase), maxPhase)
  const phaseObj = phases[phaseIndex]
  const maxLevel = phaseObj?.max_level ?? 1
  const level = Math.min(Math.max(1, state.level), maxLevel)
  const maxPotential = getMaxPotential(op)
  const potential = Math.min(Math.max(1, state.potential), maxPotential)
  const trustRatio = Math.min(1, Math.max(0, state.trust) / 100)

  const minS: PhaseStats = phaseObj?.min_stats ?? {
    max_hp: op.max_hp,
    atk: op.max_atk,
    def: op.max_def,
    magic_resistance: op.max_res,
    cost: op.max_pot_dp_cost,
    block_cnt: op.max_pot_block,
    base_attack_time: op.base_attack_time,
    respawn_time: op.respawn_time,
    attack_speed: 100,
  }
  const maxS: PhaseStats = phaseObj?.max_stats ?? minS

  const baseHp = Math.round(lerpStat(minS.max_hp, maxS.max_hp, level, maxLevel))
  const baseAtk = Math.round(lerpStat(minS.atk, maxS.atk, level, maxLevel))
  const baseDef = Math.round(lerpStat(minS.def, maxS.def, level, maxLevel))
  const baseRes = Math.round(lerpStat(minS.magic_resistance, maxS.magic_resistance, level, maxLevel) * 10) / 10
  const baseCost = minS.cost
  const baseBlock = minS.block_cnt
  const baseAtkTime = minS.base_attack_time
  const baseRespawn = minS.respawn_time
  const baseAspd = minS.attack_speed || 100

  const favorDef = combat?.favor ?? { max_hp: 0, atk: 0, def: 0, magic_resistance: 0 }
  const favHp = Math.floor(favorDef.max_hp * trustRatio)
  const favAtk = Math.floor(favorDef.atk * trustRatio)
  const favDef = Math.floor(favorDef.def * trustRatio)
  const favRes = Math.floor(favorDef.magic_resistance * trustRatio * 10) / 10

  const activePotentials = (combat?.potentials ?? []).filter((p) => p.rank <= potential)
  let potHp = 0
  let potAtk = 0
  let potDef = 0
  let potRes = 0
  let potCost = 0
  let potBlock = 0
  let potRespawn = 0
  let potAspd = 0
  for (const p of activePotentials) {
    potHp += p.modifiers.max_hp ?? 0
    potAtk += p.modifiers.atk ?? 0
    potDef += p.modifiers.def ?? 0
    potRes += p.modifiers.magic_resistance ?? 0
    potCost += p.modifiers.cost ?? 0
    potBlock += p.modifiers.block_cnt ?? 0
    potRespawn += p.modifiers.respawn_time ?? 0
    potAspd += p.modifiers.attack_speed ?? 0
  }

  const activeModule = state.equipId ? ((op.modules ?? []).find((m) => m.equip_id === state.equipId) ?? null) : null
  const activeModuleStage = activeModule
    ? (activeModule.stages?.find((s) => s.level === state.moduleStage) ??
      activeModule.stages?.[activeModule.stages.length - 1] ??
      null)
    : null

  const modAttrs = activeModuleStage?.attributes ?? {}
  const modHp = modAttrs.max_hp ?? 0
  const modAtk = modAttrs.atk ?? 0
  const modDef = modAttrs.def ?? 0
  const modRes = modAttrs.magic_resistance ?? 0
  const modCost = modAttrs.cost ?? 0
  const modBlock = modAttrs.block_cnt ?? 0
  const modRespawn = modAttrs.respawn_time ?? 0
  const modAspd = modAttrs.attack_speed ?? 0

  const totalAspdBonus = potAspd + modAspd
  const effectiveAtkTime =
    baseAtkTime > 0 ? Math.round((baseAtkTime / Math.max(0.1, (baseAspd + totalAspdBonus) / 100)) * 100) / 100 : 0

  const stats: StatBreakdownItem[] = [
    {
      key: 'max_hp',
      label: '生命上限',
      value: baseHp + favHp + potHp + modHp,
      unit: '',
      base: baseHp,
      favor: favHp,
      potential: potHp,
      module: modHp,
    },
    {
      key: 'atk',
      label: '攻击',
      value: baseAtk + favAtk + potAtk + modAtk,
      unit: '',
      base: baseAtk,
      favor: favAtk,
      potential: potAtk,
      module: modAtk,
    },
    {
      key: 'def',
      label: '防御',
      value: baseDef + favDef + potDef + modDef,
      unit: '',
      base: baseDef,
      favor: favDef,
      potential: potDef,
      module: modDef,
    },
    {
      key: 'magic_resistance',
      label: '法术抗性',
      value: Math.round((baseRes + favRes + potRes + modRes) * 10) / 10,
      unit: '',
      base: baseRes,
      favor: favRes,
      potential: potRes,
      module: modRes,
    },
    {
      key: 'cost',
      label: '部署费用',
      value: Math.max(0, baseCost + potCost + modCost),
      unit: '',
      base: baseCost,
      favor: 0,
      potential: potCost,
      module: modCost,
    },
    {
      key: 'block_cnt',
      label: '阻挡数',
      value: Math.max(0, baseBlock + potBlock + modBlock),
      unit: '',
      base: baseBlock,
      favor: 0,
      potential: potBlock,
      module: modBlock,
    },
    {
      key: 'attack_interval',
      label: '攻击间隔',
      value: effectiveAtkTime,
      unit: 's',
      base: baseAtkTime,
      favor: 0,
      potential: potAspd,
      module: modAspd,
      aspdBonus: totalAspdBonus,
    },
    {
      key: 'respawn_time',
      label: '再部署',
      value: Math.max(0, baseRespawn + potRespawn + modRespawn),
      unit: 's',
      base: baseRespawn,
      favor: 0,
      potential: potRespawn,
      module: modRespawn,
    },
  ]

  const traitCand = pickBestTraitCandidate(combat?.trait_candidates ?? [], phaseIndex, potential)
  const modTraitEffs =
    activeModule && activeModuleStage
      ? pickBestModuleTraitEffects(activeModuleStage.trait_effects ?? [], potential)
      : []

  const trait: TraitView = {
    baseText: traitCand?.description || op.trait_text || '无',
    baseRich: traitCand?.rich_description || traitCand?.description || op.trait_text || '无',
    moduleEffects:
      activeModule && activeModuleStage
        ? modTraitEffs.map((e) => ({
            mode: e.mode,
            description: e.description,
            richDescription: e.rich_description || e.description,
            equipName: activeModule.name,
            typeName: activeModule.type_name,
            stage: activeModuleStage.level,
          }))
        : [],
  }

  const talents: [TalentSlotView, TalentSlotView] = [
    buildTalentSlot(1, op.talents[0], phaseIndex, level, potential, activeModule, activeModuleStage),
    buildTalentSlot(2, op.talents[1], phaseIndex, level, potential, activeModule, activeModuleStage),
  ]

  const range = computeRangeDiff(
    combat?.ranges,
    phaseObj?.range_id ?? null,
    activeModuleStage?.range_override_id ?? null,
  )

  const reqPhase = activeModule?.unlock_phase ?? 2
  const reqLevel = activeModule?.unlock_level ?? 0
  const modulePreviewLocked = Boolean(
    activeModule && (phaseIndex < reqPhase || (phaseIndex === reqPhase && level < reqLevel)),
  )
  const moduleUnlockText = activeModule
    ? reqLevel > 0
      ? `精 ${reqPhase} Lv.${reqLevel} 解锁`
      : `精英 ${reqPhase} 解锁`
    : ''

  return {
    phaseIndex,
    maxPhase,
    maxLevel,
    maxPotential,
    stats,
    trait,
    talents,
    range,
    activePotentials,
    activeModule,
    activeModuleStage,
    modulePreviewLocked,
    moduleUnlockText,
  }
}

export function getSkillLevelData(skill: Skill, desiredLevel: number): SkillLevel {
  const levels = skill.levels ?? []
  if (levels.length === 0) {
    return {
      level: 1,
      sp_cost: skill.sp_cost,
      init_sp: skill.init_sp,
      duration: skill.duration,
      range_id: null,
      description: skill.description,
      rich_description: skill.description,
    }
  }
  const idx = Math.min(Math.max(1, desiredLevel), levels.length) - 1
  return levels[idx]
}

export function formatSkillLevelLabel(level: number): string {
  if (level <= 7) return `Lv.${level}`
  if (level === 8) return '专精 I'
  if (level === 9) return '专精 II'
  return '专精 III'
}

export function formatSignedDelta(val: number, unit = ''): string {
  const prefix = val > 0 ? '+' : ''
  const numStr = Number.isInteger(val) ? String(val) : String(Math.round(val * 10) / 10)
  return `${prefix}${numStr}${unit}`
}

const RICH_TOKEN_RE = /\[\[(vup|vdown|kw)\|([^\]]+)\]\]/g

/**
 * 将后端生成的受控语义标记 [[vup|...]] / [[vdown|...]] / [[kw|...]] 安全渲染为 React 节点。
 */
export function renderRichText(text: string): ReactNode {
  if (!text) return null
  if (!text.includes('[[')) return text

  const nodes: ReactNode[] = []
  let lastIndex = 0
  let keyIdx = 0
  let match: RegExpExecArray | null
  RICH_TOKEN_RE.lastIndex = 0

  while ((match = RICH_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const kind = match[1]
    const content = match[2]
    const cls =
      kind === 'vup' ? 'rl-rt-vup' : kind === 'vdown' ? 'rl-rt-vdown' : 'rl-rt-kw'
    nodes.push(createElement('span', { key: `rt-${keyIdx++}`, className: cls }, content))
    lastIndex = match.index + match[0].length
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes
}
