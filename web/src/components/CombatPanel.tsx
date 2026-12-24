import { useMemo, useState } from 'react'
import type { Module, OperatorDetail } from '../api/types'
import {
  MODULE_ATTR_LABELS,
  computeCombatSnapshot,
  computeRangeDiff,
  createDefaultCombatState,
  formatPhaseLabel,
  formatSignedDelta,
  formatSkillLevelLabel,
  getCombatPresets,
  getSkillLevelData,
  renderRichText,
  statesEqual,
  type CombatControlState,
  type ModuleStageLevel,
  type StatBreakdownItem,
  type TalentSlotView,
} from '../utils/combatCalc'
import { ClassIcon } from './ClassIcon'
import { RangeGrid } from './RangeGrid'
import { RhineCollapse } from './RhineMotion'

function StatCellCard({ item }: { item: StatBreakdownItem }) {
  const isInterval = item.key === 'attack_interval'
  const isCostOrRespawn = item.key === 'cost' || item.key === 'respawn_time'
  const parts: { cls: string; text: string }[] = []

  if (isInterval) {
    parts.push({ cls: 'is-base', text: `基础 ${item.base}s` })
    if (item.potential !== 0) {
      parts.push({ cls: 'is-pot', text: `潜能 ${formatSignedDelta(item.potential, '攻速')}` })
    }
    if (item.module !== 0) {
      parts.push({ cls: 'is-mod', text: `模组 ${formatSignedDelta(item.module, '攻速')}` })
    }
  } else {
    parts.push({ cls: 'is-base', text: `基础 ${item.base}` })
    if (item.favor !== 0) {
      parts.push({ cls: 'is-favor', text: `信赖 ${formatSignedDelta(item.favor)}` })
    }
    if (item.potential !== 0) {
      parts.push({ cls: 'is-pot', text: `潜能 ${formatSignedDelta(item.potential, isCostOrRespawn && item.key === 'respawn_time' ? 's' : '')}` })
    }
    if (item.module !== 0) {
      parts.push({ cls: 'is-mod', text: `模组 ${formatSignedDelta(item.module, item.key === 'respawn_time' ? 's' : '')}` })
    }
  }

  return (
    <div className={`c-stat-cell${item.module !== 0 ? ' has-mod' : ''}`}>
      <div className="c-stat-top">
        <span className="c-stat-label">{item.label}</span>
        {isInterval && Boolean(item.aspdBonus) && (
          <span className="c-stat-aspd num">{formatSignedDelta(item.aspdBonus ?? 0, ' 攻速')}</span>
        )}
      </div>
      <div className="c-stat-val num">
        {item.value}
        {item.unit && <span className="c-stat-unit">{item.unit}</span>}
      </div>
      <div className="c-stat-parts">
        {parts.map((p, idx) => (
          <span key={idx} className={`c-stat-part num ${p.cls}`}>
            {p.text}
          </span>
        ))}
      </div>
    </div>
  )
}

function TalentSlotCard({ slot }: { slot: TalentSlotView }) {
  const [historyOpen, setHistoryOpen] = useState(false)

  if (slot.empty) {
    return (
      <article className="c-talent-card is-empty">
        <div className="c-talent-head">
          <span className="c-talent-idx mono">TALENT 0{slot.slotNumber}</span>
          <span className="c-talent-badge is-muted">空槽位</span>
        </div>
        <div className="c-talent-empty-body">
          无第{slot.slotNumber === 1 ? '一' : '二'}天赋
          <span className="c-talent-empty-sub">（部分干员可通过装配专属模组解锁）</span>
        </div>
      </article>
    )
  }

  const hasHistory = slot.allCandidates.length > 1

  return (
    <article
      className={`c-talent-card${slot.locked ? ' is-locked' : ''}${slot.enhancedByModule ? ' has-mod' : ''}`}
    >
      <div className="c-talent-head">
        <div className="c-talent-title-wrap">
          <span className="c-talent-idx mono">TALENT 0{slot.slotNumber}</span>
          <h3 className="c-talent-name">{slot.name}</h3>
        </div>
        <div className="c-talent-badges">
          {slot.locked ? (
            <span className="c-talent-badge is-locked">{slot.unlockText}</span>
          ) : slot.isModuleAdded && slot.enhancedByModule ? (
            <span className="c-talent-badge is-mod">
              模组 {slot.enhancedByModule.typeName} Lv.{slot.enhancedByModule.stage} 新增
            </span>
          ) : slot.enhancedByModule ? (
            <span className="c-talent-badge is-mod">
              模组 {slot.enhancedByModule.typeName} Lv.{slot.enhancedByModule.stage} 强化
            </span>
          ) : slot.enhancedByPotential > 0 ? (
            <span className="c-talent-badge is-pot">潜能 {slot.enhancedByPotential} 强化</span>
          ) : (
            <span className="c-talent-badge is-base">{slot.unlockText}</span>
          )}
        </div>
      </div>

      <p className="c-talent-body">{renderRichText(slot.richDescription)}</p>

      {hasHistory && (
        <div className="c-talent-foot">
          <button
            type="button"
            className="c-inline-toggle"
            aria-expanded={historyOpen}
            onClick={() => setHistoryOpen((v) => !v)}
          >
            {historyOpen ? '收起阶段演变 ▴' : `查看全阶段演变（${slot.allCandidates.length} 档）▾`}
          </button>
          <RhineCollapse open={historyOpen}>
            <div className="c-talent-history">
              {slot.allCandidates.map((cand, idx) => (
                <div className="c-history-row" key={idx}>
                  <span className="c-history-cond mono">
                    精 {cand.unlock_phase}
                    {cand.unlock_level > 1 ? ` Lv.${cand.unlock_level}` : ''}
                    {cand.required_potential > 0 ? ` · 潜${cand.required_potential + 1}` : ''}
                  </span>
                  <span className="c-history-desc">
                    {renderRichText(cand.rich_description || cand.description)}
                  </span>
                </div>
              ))}
            </div>
          </RhineCollapse>
        </div>
      )}
    </article>
  )
}

function ModuleArchiveCard({
  mod,
  isEquipped,
  equippedStage,
  onEquip,
}: {
  mod: Module
  isEquipped: boolean
  equippedStage: ModuleStageLevel
  onEquip: (equipId: string | null, stage: ModuleStageLevel) => void
}) {
  const [viewStage, setViewStage] = useState<ModuleStageLevel>(isEquipped ? equippedStage : 3)
  const [missionsOpen, setMissionsOpen] = useState(false)
  const [storyOpen, setStoryOpen] = useState(false)

  const stages = mod.stages ?? []
  const displayStageLevel = isEquipped ? equippedStage : viewStage
  const activeStage = stages.find((s) => s.level === displayStageLevel) ?? stages[stages.length - 1]
  const unlockText =
    (mod.unlock_level ?? 0) > 0
      ? `精英 ${mod.unlock_phase ?? 2} Lv.${mod.unlock_level}`
      : `精英 ${mod.unlock_phase ?? 2}`

  const handleStageSelect = (lv: ModuleStageLevel) => {
    setViewStage(lv)
    if (isEquipped) {
      onEquip(mod.equip_id, lv)
    }
  }

  return (
    <article className={`c-mod-card${isEquipped ? ' is-equipped' : ''}${mod.is_special ? ' is-special' : ''}`}>
      <div className="c-mod-head">
        <div className="c-mod-id-row">
          <span className={`c-mod-code mono${mod.is_special ? ' is-special' : ''}`}>{mod.type_name}</span>
          <h3 className="c-mod-name">{mod.name}</h3>
          {mod.is_special && (
            <span className="c-mod-special-tag">{mod.special_desc || '限定模式特限'}</span>
          )}
          <span className="c-mod-unlock mono">{unlockText}</span>
        </div>

        <button
          type="button"
          className={`c-mod-equip-btn${isEquipped ? ' is-active' : ''}`}
          onClick={() => onEquip(isEquipped ? null : mod.equip_id, displayStageLevel)}
        >
          {isEquipped ? `已装配（Lv.${equippedStage}） · 卸下` : `装配到面板预览`}
        </button>
      </div>

      {stages.length > 0 && (
        <>
          <div className="c-mod-stage-strip" role="group" aria-label={`${mod.name} 模组等级`}>
            {([1, 2, 3] as ModuleStageLevel[]).map((lv) => {
              const st = stages.find((s) => s.level === lv)
              if (!st) return null
              const attrSummary = Object.entries(st.attributes ?? {})
                .map(([k, v]) => `${MODULE_ATTR_LABELS[k] ?? k} ${formatSignedDelta(v as number, k === 'respawn_time' ? 's' : '')}`)
                .join(' · ')
              const isAct = displayStageLevel === lv
              return (
                <button
                  key={lv}
                  type="button"
                  className={`c-mod-stage-btn${isAct ? ' active' : ''}`}
                  onClick={() => handleStageSelect(lv)}
                >
                  <span className="c-mod-stage-lv mono">STAGE {lv}</span>
                  <span className="c-mod-stage-attr num">{attrSummary || '无直接属性加成'}</span>
                </button>
              )
            })}
          </div>

          {activeStage && (
            <div className="c-mod-effects">
              {(activeStage.trait_effects ?? []).length > 0 && (
                <div className="c-mod-eff-block">
                  <span className="c-mod-eff-label">特性变更</span>
                  <div className="c-mod-eff-list">
                    {activeStage.trait_effects.map((eff, idx) => (
                      <div className="c-mod-eff-item" key={idx}>
                        <span className={`c-eff-tag ${eff.mode === 'override' ? 'is-override' : 'is-add'}`}>
                          {eff.mode === 'override' ? '更新' : '追加'}
                        </span>
                        <span>{renderRichText(eff.rich_description || eff.description)}</span>
                        {eff.required_potential > 0 && (
                          <span className="c-eff-pot">（潜 {eff.required_potential + 1}）</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(activeStage.talent_effects ?? []).length > 0 && (
                <div className="c-mod-eff-block">
                  <span className="c-mod-eff-label">天赋强化</span>
                  <div className="c-mod-eff-list">
                    {activeStage.talent_effects.map((eff, idx) => (
                      <div className="c-mod-eff-item" key={idx}>
                        <span className="c-eff-tag is-talent">
                          {eff.talent_index === -1
                            ? '新增天赋'
                            : eff.talent_index === 0
                              ? '天赋 I'
                              : eff.talent_index === 1
                                ? '天赋 II'
                                : '天赋'}
                          {eff.name ? ` · ${eff.name}` : ''}
                        </span>
                        <span>{renderRichText(eff.rich_description || eff.description)}</span>
                        {eff.required_potential > 0 && (
                          <span className="c-eff-pot">（潜 {eff.required_potential + 1}）</span>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeStage.range_override_id && (
                <div className="c-mod-eff-block">
                  <span className="c-mod-eff-label">范围变更</span>
                  <div className="c-mod-eff-item">
                    <span className="c-eff-tag is-add">扩大</span>
                    <span>
                      干员基础攻击范围变更至 <span className="mono">{activeStage.range_override_id.toUpperCase()}</span>
                      （装配后在上方范围图橙色高亮新增格）
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      <div className="c-mod-folds">
        {(mod.missions?.length ?? 0) > 0 && (
          <div className="c-mod-fold">
            <button
              type="button"
              className="c-inline-toggle"
              aria-expanded={missionsOpen}
              onClick={() => setMissionsOpen((v) => !v)}
            >
              {missionsOpen ? '收起解锁任务 ▴' : `解锁任务（${mod.missions!.length} 项）▾`}
            </button>
            <RhineCollapse open={missionsOpen}>
              <ol className="c-mod-mission-list">
                {mod.missions!.map((m, idx) => (
                  <li key={idx}>{m}</li>
                ))}
              </ol>
            </RhineCollapse>
          </div>
        )}

        {mod.story && (
          <div className="c-mod-fold">
            <button
              type="button"
              className="c-inline-toggle"
              aria-expanded={storyOpen}
              onClick={() => setStoryOpen((v) => !v)}
            >
              {storyOpen ? '收起模组故事 ▴' : '模组故事原文 ▾'}
            </button>
            <RhineCollapse open={storyOpen}>
              <p className="c-mod-story">{mod.story}</p>
            </RhineCollapse>
          </div>
        )}
      </div>
    </article>
  )
}

export function CombatPanel({ op }: { op: OperatorDetail }) {
  const [ctrl, setCtrl] = useState<CombatControlState>(() => createDefaultCombatState(op))
  const maxSkillLevel = useMemo(
    () => Math.max(7, ...(op.skills ?? []).map((s) => s.max_level ?? s.levels?.length ?? 7)),
    [op.skills],
  )
  const [skillLevel, setSkillLevel] = useState<number>(maxSkillLevel)

  const presets = useMemo(() => getCombatPresets(op), [op])
  const snap = useMemo(() => computeCombatSnapshot(op, ctrl), [op, ctrl])

  const phases = op.combat?.phases ?? []
  const modules = op.modules ?? []

  const setPhase = (nextPhase: number) => {
    const targetMaxLv = phases[nextPhase]?.max_level ?? 1
    setCtrl((prev) => ({
      ...prev,
      phase: nextPhase,
      level: Math.min(prev.level, targetMaxLv),
    }))
  }

  const setLevel = (nextLv: number) => {
    const clamped = Math.min(Math.max(1, Math.round(nextLv || 1)), snap.maxLevel)
    setCtrl((prev) => ({ ...prev, level: clamped }))
  }

  const setEquip = (equipId: string | null, stage?: ModuleStageLevel) => {
    setCtrl((prev) => ({
      ...prev,
      equipId,
      moduleStage: stage ?? prev.moduleStage,
    }))
  }

  return (
    <div className="combat-deck">
      {/* ① 顶层双栏仪表板：左 职业分支特性 + 培养标定台 / 右 2×4 实时面板 + 攻击范围 */}
      <div className="combat-top-grid">
        <div className="combat-left-col">
          {/* 职业与分支特性一体卡 */}
          <section className="panel-box c-prof-card">
            <div className="c-prof-head">
              <div className="c-prof-icon">
                <ClassIcon profession={op.profession} size={30} />
              </div>
              <div className="c-prof-meta">
                <div className="c-prof-title-row">
                  <h2 className="c-prof-title">
                    {op.profession} · {op.sub_profession}
                  </h2>
                  <span className="mini-badge">{op.position}</span>
                </div>
                <div className="c-prof-tags">
                  {(op.damage_types ?? []).map((d) => (
                    <span className="mini-badge" key={d}>
                      {d}
                    </span>
                  ))}
                  <span
                    className={`mini-badge${
                      op.anti_air_type === '常态对空索敌'
                        ? ' main-story'
                        : op.anti_air_type === '条件对空索敌' ||
                            op.anti_air_type === '仅对空造成伤害（非直接索敌）'
                          ? ' limited'
                          : ''
                    }`}
                  >
                    {op.anti_air_type || '无法对空'}
                  </span>
                </div>
              </div>
            </div>

            <div className="c-trait-box">
              <div className="c-trait-label-row">
                <span className="c-trait-label">职业分支特性</span>
                <span className="c-trait-phase mono">E{snap.phaseIndex}</span>
              </div>
              <p className="c-trait-text">{renderRichText(snap.trait.baseRich)}</p>
              {snap.trait.moduleEffects.length > 0 && (
                <div className="c-trait-mod-list">
                  {snap.trait.moduleEffects.map((eff, idx) => (
                    <div className="c-trait-mod-item" key={idx}>
                      <span className="c-eff-tag is-mod-solid">
                        {eff.typeName} Lv.{eff.stage} · {eff.mode === 'override' ? '特性更新' : '特性追加'}
                      </span>
                      <span>{renderRichText(eff.richDescription)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 自由培养标定台 */}
          <section className="panel-box c-calibrator">
            <div className="c-cal-head">
              <h2>面板标定</h2>
              <div className="c-preset-group" role="group" aria-label="快捷练度预设">
                {presets.map((p) => {
                  const isActive = statesEqual(ctrl, p.state)
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className={`c-preset-btn${isActive ? ' active' : ''}`}
                      title={p.hint}
                      onClick={() => setCtrl(p.state)}
                    >
                      {p.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="c-ctrl-row">
              <span className="c-ctrl-label">精英化</span>
              <div className="c-seg-group" role="group" aria-label="精英化阶段">
                {phases.map((ph) => (
                  <button
                    key={ph.phase}
                    type="button"
                    className={`c-seg-btn${snap.phaseIndex === ph.phase ? ' active' : ''}`}
                    onClick={() => setPhase(ph.phase)}
                  >
                    {formatPhaseLabel(ph.phase)}
                  </button>
                ))}
              </div>
            </div>

            <div className="c-ctrl-row">
              <span className="c-ctrl-label">等级</span>
              <div className="c-slider-line">
                <button
                  type="button"
                  className="c-step-btn"
                  aria-label="等级减 1"
                  disabled={ctrl.level <= 1}
                  onClick={() => setLevel(ctrl.level - 1)}
                >
                  −
                </button>
                <input
                  type="range"
                  className="c-range-input"
                  aria-label="调整干员等级"
                  min={1}
                  max={snap.maxLevel}
                  value={Math.min(ctrl.level, snap.maxLevel)}
                  onChange={(e) => setLevel(Number(e.target.value))}
                />
                <button
                  type="button"
                  className="c-step-btn"
                  aria-label="等级加 1"
                  disabled={ctrl.level >= snap.maxLevel}
                  onClick={() => setLevel(ctrl.level + 1)}
                >
                  +
                </button>
                <div className="c-lv-input-wrap">
                  <span className="c-lv-prefix mono">Lv.</span>
                  <input
                    type="number"
                    className="c-lv-input num"
                    aria-label="输入等级"
                    min={1}
                    max={snap.maxLevel}
                    value={Math.min(ctrl.level, snap.maxLevel)}
                    onChange={(e) => setLevel(Number(e.target.value))}
                  />
                  <span className="c-lv-max num">/ {snap.maxLevel}</span>
                </div>
              </div>
            </div>

            <div className="c-ctrl-row">
              <span className="c-ctrl-label">
                信赖
                <small className="c-ctrl-sub">100% 满属性</small>
              </span>
              <div className="c-slider-line">
                <input
                  type="range"
                  className="c-range-input"
                  aria-label="调整信赖值"
                  min={0}
                  max={200}
                  step={1}
                  value={ctrl.trust}
                  onChange={(e) => setCtrl((prev) => ({ ...prev, trust: Number(e.target.value) }))}
                />
                <div className="c-mini-quick">
                  {[0, 100, 200].map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={`c-quick-btn num${ctrl.trust === v ? ' active' : ''}`}
                      onClick={() => setCtrl((prev) => ({ ...prev, trust: v }))}
                    >
                      {v}%
                    </button>
                  ))}
                </div>
                <span className="c-trust-val num">{ctrl.trust}%</span>
              </div>
            </div>

            <div className="c-ctrl-row">
              <span className="c-ctrl-label">潜能</span>
              <div className="c-pot-wrap">
                <div className="c-pot-track" role="group" aria-label="调整干员潜能">
                  {Array.from({ length: snap.maxPotential }, (_, i) => i + 1).map((rank) => (
                    <button
                      key={rank}
                      type="button"
                      className={`c-pot-btn num${ctrl.potential === rank ? ' active' : rank < ctrl.potential ? ' filled' : ''}`}
                      onClick={() => setCtrl((prev) => ({ ...prev, potential: rank }))}
                    >
                      潜 {rank}
                    </button>
                  ))}
                </div>
                {snap.activePotentials.length > 0 && (
                  <div className="c-pot-summary">
                    {snap.activePotentials.map((p) => (
                      <span className="c-pot-pill" key={p.rank}>
                        <b className="num">P{p.rank}</b> {p.description}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {modules.length > 0 && (
              <div className="c-ctrl-row">
                <span className="c-ctrl-label">模组</span>
                <div className="c-mod-ctrl-wrap">
                  <div className="c-mod-picker" role="group" aria-label="装配模组">
                    <button
                      type="button"
                      className={`c-seg-btn${ctrl.equipId === null ? ' active' : ''}`}
                      onClick={() => setEquip(null)}
                    >
                      未装备
                    </button>
                    {modules.map((m) => (
                      <button
                        key={m.equip_id}
                        type="button"
                        className={`c-seg-btn${ctrl.equipId === m.equip_id ? ' active' : ''}${m.is_special ? ' is-special' : ''}`}
                        title={`${m.name}${m.is_special ? '（限定模式特限）' : ''}`}
                        onClick={() => setEquip(m.equip_id)}
                      >
                        <span className="mono">{m.type_name}</span>
                        {m.is_special && <span className="c-dot-special" aria-label="特限" />}
                      </button>
                    ))}
                  </div>

                  {ctrl.equipId !== null && (
                    <div className="c-mod-lv-group" role="group" aria-label="模组等级">
                      {([1, 2, 3] as ModuleStageLevel[]).map((lv) => (
                        <button
                          key={lv}
                          type="button"
                          className={`c-quick-btn mono${ctrl.moduleStage === lv ? ' active' : ''}`}
                          onClick={() => setCtrl((prev) => ({ ...prev, moduleStage: lv }))}
                        >
                          Lv.{lv}
                        </button>
                      ))}
                    </div>
                  )}

                  {snap.modulePreviewLocked && snap.activeModule && (
                    <div className="c-mod-preview-note">
                      当前练度未达模组解锁条件（需 {snap.moduleUnlockText}），数值以预览态叠加显示。
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* 右栏：2×4 实时属性矩阵 + 攻击范围矩阵 */}
        <div className="combat-right-col">
          <div className="c-stat-grid">
            {snap.stats.map((item) => (
              <StatCellCard key={item.key} item={item} />
            ))}
          </div>

          <section className="panel-box c-range-panel">
            <RangeGrid
              baseCells={snap.range.baseCells}
              addedCells={snap.range.addedCells}
              rangeId={snap.range.effectiveRangeId}
              label="当前攻击范围"
            />
            <div className="c-range-meta">
              {snap.range.expandedCount > 0 ? (
                <span className="c-range-note is-expanded">
                  模组已将攻击范围从 <span className="mono">{snap.range.baseRangeId?.toUpperCase()}</span> 扩展至{' '}
                  <span className="mono">{snap.range.effectiveRangeId?.toUpperCase()}</span>（+{snap.range.expandedCount} 格）
                </span>
              ) : (
                <span className="c-range-note">
                  当前阶段常态范围（精英化或部分模组可能扩展）
                </span>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* ② 中层：干员天赋（固定双槽位） */}
      <section className="panel-box c-section-box">
        <div className="c-section-head">
          <h2>干员天赋</h2>
          <span className="c-section-meta mono">FIXED SLOTS // 02</span>
        </div>
        <div className="c-talent-grid">
          <TalentSlotCard slot={snap.talents[0]} />
          <TalentSlotCard slot={snap.talents[1]} />
        </div>
      </section>

      {/* ③ 下层：干员技能（1–10 级自由切换 + 技能攻击范围） */}
      {(op.skills?.length ?? 0) > 0 && (
        <section className="panel-box c-section-box">
          <div className="c-section-head">
            <h2>干员技能</h2>
            <div className="c-skill-lv-bar" role="group" aria-label="切换技能等级">
              <div className="c-skill-base-select">
                <label htmlFor="skill-lv-range" className="c-ctrl-label-inline">
                  等级
                </label>
                <input
                  id="skill-lv-range"
                  type="range"
                  className="c-range-input is-short"
                  min={1}
                  max={maxSkillLevel}
                  value={Math.min(skillLevel, maxSkillLevel)}
                  onChange={(e) => setSkillLevel(Number(e.target.value))}
                />
                <span className="c-skill-lv-cur mono">{formatSkillLevelLabel(skillLevel)}</span>
              </div>
              <div className="c-seg-group">
                {[
                  { lv: 7, label: 'Lv.7' },
                  { lv: 8, label: '专一' },
                  { lv: 9, label: '专二' },
                  { lv: 10, label: '专三' },
                ].map((opt) => (
                  <button
                    key={opt.lv}
                    type="button"
                    className={`c-seg-btn${skillLevel === opt.lv ? ' active' : ''}`}
                    disabled={opt.lv > maxSkillLevel}
                    onClick={() => setSkillLevel(opt.lv)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="c-skill-list">
            {op.skills.map((sk) => {
              const skMaxLv = sk.max_level ?? sk.levels?.length ?? 7
              const effLv = Math.min(skillLevel, skMaxLv)
              const lvData = getSkillLevelData(sk, effLv)
              const showSkillRange =
                Boolean(lvData.range_id) && lvData.range_id !== snap.range.effectiveRangeId
              const rangeDiff = showSkillRange
                ? computeRangeDiff(op.combat?.ranges, snap.range.effectiveRangeId, lvData.range_id)
                : null

              return (
                <article className="c-skill-card" key={sk.skill_id}>
                  <div className="c-skill-head">
                    <div className="c-skill-title-row">
                      <span className="c-skill-slot mono">S{sk.slot}</span>
                      <h3 className="c-skill-name">{sk.name}</h3>
                      {sk.sp_type_label && (
                        <span className="c-skill-tag is-sp">{sk.sp_type_label}</span>
                      )}
                      {sk.skill_type_label && (
                        <span className="c-skill-tag">{sk.skill_type_label}</span>
                      )}
                    </div>
                    <div className="c-skill-telemetry num">
                      <span>
                        等级 <b>{formatSkillLevelLabel(effLv)}</b>
                      </span>
                      <span>
                        初始 <b>{lvData.init_sp}</b>
                      </span>
                      <span>
                        消耗 <b>{lvData.sp_cost}</b>
                      </span>
                      {lvData.duration > 0 && (
                        <span>
                          持续 <b>{lvData.duration}s</b>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className={`c-skill-body-grid${rangeDiff ? ' has-range' : ''}`}>
                    <p className="c-skill-desc">
                      {renderRichText(lvData.rich_description || lvData.description)}
                    </p>
                    {rangeDiff && (
                      <div className="c-skill-range-box">
                        <RangeGrid
                          baseCells={rangeDiff.baseCells}
                          addedCells={rangeDiff.addedCells}
                          rangeId={lvData.range_id}
                          label="技能范围"
                          compact
                        />
                      </div>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      )}

      {/* ④ 底层：专属模组完整档案（Stage 1–3） */}
      <section className="panel-box c-section-box">
        <div className="c-section-head">
          <h2>专属模组档案</h2>
          <span className="c-section-meta mono">
            {modules.length > 0 ? `MODULES // ${String(modules.length).padStart(2, '0')}` : 'NO MODULE'}
          </span>
        </div>

        {modules.length === 0 ? (
          <p className="panel-muted-msg">该干员暂未实装专属模组。</p>
        ) : (
          <div className="stack-list">
            {modules.map((m) => (
              <ModuleArchiveCard
                key={m.equip_id}
                mod={m}
                isEquipped={ctrl.equipId === m.equip_id}
                equippedStage={ctrl.moduleStage}
                onEquip={setEquip}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
