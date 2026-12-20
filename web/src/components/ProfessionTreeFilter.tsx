import { useState } from 'react'
import { useLongPressExclude } from '../hooks/useLongPressExclude'
import {
  getProfessionVisualState,
  leftClickProfession,
  leftClickSub,
  rightClickProfession,
  rightClickSub,
  type FilterState,
} from '../state/filters'
import { ClassIcon } from './ClassIcon'
import { RhineCollapse } from './RhineMotion'
import { TriStateChip } from './TriStateChip'

const PROF_ORDER = ['先锋', '近卫', '重装', '狙击', '术师', '医疗', '辅助', '特种']

interface Props {
  filter: FilterState
  onChange: (next: FilterState) => void
  subsByProf: Record<string, string[]>
  profCounts: Map<string, number>
  subCounts: Map<string, number>
}

function ProfSplitMainButton({
  prof,
  mode,
  badge,
  count,
  onInclude,
  onExclude,
}: {
  prof: string
  mode: 'none' | 'all' | 'partial' | 'exclude'
  badge: string
  count: number
  onInclude: () => void
  onExclude: () => void
}) {
  const longPressHandlers = useLongPressExclude({ onInclude, onExclude })
  return (
    <button
      type="button"
      className="prof-split-main"
      aria-pressed={mode === 'all' ? true : mode === 'partial' || mode === 'exclude' ? 'mixed' : false}
      title={
        mode === 'all'
          ? `已全选${prof}：左键/点按取消，右键/长按整类禁止`
          : mode === 'partial'
            ? `${prof}已部分定制（${badge}）：左键/点按清空，右键/长按整类禁止`
            : mode === 'exclude'
              ? `已禁止${prof}：左键/右键/点按均可取消`
              : `左键/点按全选${prof}，右键/长按整类禁止`
      }
      {...longPressHandlers}
    >
      <ClassIcon profession={prof} size={18} />
      <span>{prof}</span>
      {badge ? (
        <span className="prof-partial-badge num">{badge}</span>
      ) : (
        <span className="chip-count">{count}</span>
      )}
    </button>
  )
}

/**
 * 八大职业与分支分体式联动组件：
 * - 左半区：左键/点按全选/取消，右键/长按整类禁止（同时清空旗下分支）；自动展示全选 / 半选 / 禁止态
 * - 右半区「▾」：仅展开/切换下方分支操作面板，绝不误改当前选中状态
 */
export function ProfessionTreeFilter({ filter, onChange, subsByProf, profCounts, subCounts }: Props) {
  const [activeProf, setActiveProf] = useState<string | null>(null)

  const orderedProfs = PROF_ORDER.filter((p) => (subsByProf[p]?.length ?? 0) > 0)

  const handleMainLeft = (prof: string) => {
    const subs = subsByProf[prof] ?? []
    const vis = getProfessionVisualState(filter, prof, subs)
    onChange(leftClickProfession(filter, prof, subs))
    // 刚全选该职业时自动打开其分支面板，方便继续点选或右键剔除个别分支
    if (vis.mode === 'none') {
      setActiveProf(prof)
    }
  }

  const handleMainRight = (prof: string) => {
    const subs = subsByProf[prof] ?? []
    onChange(rightClickProfession(filter, prof, subs))
  }

  const activeSubs = activeProf ? subsByProf[activeProf] ?? [] : []
  const activeProfExcluded = activeProf ? filter.chips.profession?.[activeProf] === 'exclude' : false
  const activeProfIncludedAll =
    activeProf !== null &&
    filter.chips.profession?.[activeProf] === 'include' &&
    activeSubs.every((s) => !filter.chips.sub?.[s])

  return (
    <div className="facet-group">
      <div className="facet-group-head">
        <span className="facet-heading">职业与分支</span>
        <span className="facet-hint">点左区选全职业 · 点「▾」调具体分支</span>
      </div>

      <div className="prof-split-grid">
        {orderedProfs.map((prof) => {
          const subs = subsByProf[prof] ?? []
          const vis = getProfessionVisualState(filter, prof, subs)
          const isOpen = activeProf === prof
          const cls = [
            'prof-split',
            vis.mode === 'all' && 'is-all',
            vis.mode === 'partial' && 'is-partial',
            vis.mode === 'exclude' && 'is-exclude',
            isOpen && 'is-open',
          ]
            .filter(Boolean)
            .join(' ')

          let badge = ''
          if (vis.mode === 'partial') {
            if (vis.incSubs > 0 && vis.excSubs > 0) badge = `${vis.incSubs} / -${vis.excSubs}`
            else if (vis.incSubs > 0) badge = `${vis.incSubs}/${subs.length}`
            else if (vis.excSubs > 0) badge = `-${vis.excSubs}`
          }

          return (
            <div className={cls} key={prof}>
              <ProfSplitMainButton
                prof={prof}
                mode={vis.mode}
                badge={badge}
                count={profCounts.get(prof) ?? 0}
                onInclude={() => handleMainLeft(prof)}
                onExclude={() => handleMainRight(prof)}
              />
              <button
                type="button"
                className="prof-split-arrow"
                aria-expanded={isOpen}
                aria-label={`展开${prof}分支面板`}
                title={`仅展开${prof}分支（不改变当前选中状态）`}
                onClick={() => setActiveProf((cur) => (cur === prof ? null : prof))}
              >
                {isOpen ? '▴' : '▾'}
              </button>
            </div>
          )
        })}
      </div>

      <RhineCollapse open={Boolean(activeProf)} contentKey={activeProf ?? 'none'}>
        {activeProf && (
          <div className="sub-drawer">
            <div className="sub-drawer-head">
              <span className="sub-drawer-title">
                {activeProf}分支（{activeSubs.length}）
                {activeProfExcluded && <em className="sub-locked-tip"> · 主职业已禁止，分支已失效</em>}
                {activeProfIncludedAll && <em className="sub-all-tip"> · 当前全选，点选分支可缩窄，右键可剔除</em>}
              </span>
              <button type="button" className="sub-drawer-close" onClick={() => setActiveProf(null)}>
                收起
              </button>
            </div>
            <div className="facet-chips">
              {activeSubs.map((sub) => (
                <TriStateChip
                  key={sub}
                  label={sub}
                  count={subCounts.get(sub) ?? 0}
                  state={filter.chips.sub?.[sub]}
                  disabled={activeProfExcluded}
                  onInclude={() => onChange(leftClickSub(filter, activeProf, sub, activeSubs))}
                  onExclude={() => onChange(rightClickSub(filter, activeProf, sub))}
                />
              ))}
            </div>
          </div>
        )}
      </RhineCollapse>
    </div>
  )
}
