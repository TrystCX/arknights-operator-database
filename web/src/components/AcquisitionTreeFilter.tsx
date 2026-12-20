import { useState } from 'react'
import { useLongPressExclude } from '../hooks/useLongPressExclude'
import {
  ACQ_SUBS_BY_CAT,
  getTreeVisualState,
  leftClickTreeChild,
  leftClickTreeParent,
  rightClickTreeChild,
  rightClickTreeParent,
  type FilterState,
} from '../state/filters'
import { RhineCollapse } from './RhineMotion'
import { TriStateChip } from './TriStateChip'

const ACQ_CAT_ORDER = ['寻访抽取', '公开招募', '商店兑换', '免费赠送'] as const

interface Props {
  filter: FilterState
  onChange: (next: FilterState) => void
  catCounts: Map<string, number>
  subCounts: Map<string, number>
}

function AcqSplitMainButton({
  cat,
  mode,
  badge,
  count,
  onInclude,
  onExclude,
}: {
  cat: string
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
          ? `已全选${cat}：左键/点按取消，右键/长按整类禁止`
          : mode === 'partial'
            ? `${cat}已部分定制（${badge}）：左键/点按清空，右键/长按整类禁止`
            : mode === 'exclude'
              ? `已排除${cat}：左键/右键/点按均可取消`
              : `左键/点按选择${cat}，右键/长按排除`
      }
      {...longPressHandlers}
    >
      <span>{cat}</span>
      {badge ? (
        <span className="prof-partial-badge num">{badge}</span>
      ) : (
        <span className="chip-count">{count}</span>
      )}
    </button>
  )
}

/**
 * 分级获取方式筛选组件：
 * - 一级 4 大渠道：寻访抽取 / 公开招募 / 商店兑换 / 免费赠送
 * - 含子渠道的大类右侧带「▾」，点开可精细勾选/排除（如标准/中坚/限定/联动，红票/信用/危机合约，活动赠送(含记录修复)/主线等）
 */
export function AcquisitionTreeFilter({ filter, onChange, catCounts, subCounts }: Props) {
  const [activeCat, setActiveCat] = useState<string | null>(null)

  const handleMainLeft = (cat: string) => {
    const subs = ACQ_SUBS_BY_CAT[cat] ?? []
    const vis = getTreeVisualState(filter, 'acq_cat', 'acq', cat, subs)
    onChange(leftClickTreeParent(filter, 'acq_cat', 'acq', cat, subs))
    if (vis.mode === 'none' && subs.length > 0) {
      setActiveCat(cat)
    }
  }

  const handleMainRight = (cat: string) => {
    const subs = ACQ_SUBS_BY_CAT[cat] ?? []
    onChange(rightClickTreeParent(filter, 'acq_cat', 'acq', cat, subs))
  }

  const activeSubs = activeCat ? ACQ_SUBS_BY_CAT[activeCat] ?? [] : []
  const activeCatExcluded = activeCat ? filter.chips.acq_cat?.[activeCat] === 'exclude' : false
  const activeCatIncludedAll =
    activeCat !== null &&
    filter.chips.acq_cat?.[activeCat] === 'include' &&
    activeSubs.every((s) => !filter.chips.acq?.[s])

  return (
    <div className="facet-group">
      <div className="facet-group-head">
        <span className="facet-heading">获取方式</span>
        <span className="facet-hint">点左区选大类 · 点「▾」调细分渠道</span>
      </div>

      <div className="acq-tree-grid">
        {ACQ_CAT_ORDER.map((cat) => {
          const subs = ACQ_SUBS_BY_CAT[cat] ?? []
          const vis = getTreeVisualState(filter, 'acq_cat', 'acq', cat, subs)
          const isOpen = activeCat === cat && subs.length > 0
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
            <div className={cls} key={cat}>
              <AcqSplitMainButton
                cat={cat}
                mode={vis.mode}
                badge={badge}
                count={catCounts.get(cat) ?? 0}
                onInclude={() => handleMainLeft(cat)}
                onExclude={() => handleMainRight(cat)}
              />
              {subs.length > 0 && (
                <button
                  type="button"
                  className="prof-split-arrow"
                  aria-expanded={isOpen}
                  aria-label={`展开${cat}细分渠道`}
                  title={`仅展开${cat}细分渠道（不改变当前选中状态）`}
                  onClick={() => setActiveCat((cur) => (cur === cat ? null : cat))}
                >
                  {isOpen ? '▴' : '▾'}
                </button>
              )}
            </div>
          )
        })}
      </div>

      <RhineCollapse open={Boolean(activeCat && activeSubs.length > 0)} contentKey={activeCat ?? 'none'}>
        {activeCat && activeSubs.length > 0 && (
          <div className="sub-drawer">
            <div className="sub-drawer-head">
              <span className="sub-drawer-title">
                {activeCat}细分（{activeSubs.length}）
                {activeCatExcluded && <em className="sub-locked-tip"> · 大类已排除，细分已失效</em>}
                {activeCatIncludedAll && <em className="sub-all-tip"> · 当前全选，点选细分可缩窄，右键可剔除</em>}
              </span>
              <button type="button" className="sub-drawer-close" onClick={() => setActiveCat(null)}>
                收起
              </button>
            </div>
            <div className="facet-chips">
              {activeSubs.map((sub) => (
                <TriStateChip
                  key={sub}
                  label={sub}
                  count={subCounts.get(sub) ?? 0}
                  state={filter.chips.acq?.[sub]}
                  disabled={activeCatExcluded}
                  onInclude={() => onChange(leftClickTreeChild(filter, 'acq_cat', 'acq', activeCat, sub, activeSubs))}
                  onExclude={() => onChange(rightClickTreeChild(filter, 'acq_cat', 'acq', activeCat, sub))}
                />
              ))}
            </div>
          </div>
        )}
      </RhineCollapse>
    </div>
  )
}
