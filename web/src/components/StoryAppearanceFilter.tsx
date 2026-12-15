import { useMemo, useState } from 'react'
import { toggleAndDim, toggleExclude, toggleInclude, type FilterState } from '../state/filters'
import { TriStateChip } from './TriStateChip'

const STORY_TYPE_ORDER = ['主线剧情', 'SideStory', '故事集', '干员密录'] as const

interface Props {
  filter: FilterState
  onChange: (next: FilterState) => void
  typeCounts: Map<string, number>
  groupCounts: Map<string, number>
  allGroups: string[]
}

/**
 * 独立「剧情登场」筛选栏目：
 * - 第一层：按 4 类剧本（主线剧情 / SideStory / 故事集 / 干员密录）多选/且或/排除
 * - 第二层：按具体主线章节/活动名称搜索并勾选（如 孤星 / 叙拉古人 / 慈悲灯塔）
 */
export function StoryAppearanceFilter({ filter, onChange, typeCounts, groupCounts, allGroups }: Props) {
  const selectedGroups = filter.chips.story_group ?? {}
  const selectedGroupKeys = Object.keys(selectedGroups)
  const [groupOpen, setGroupOpen] = useState(selectedGroupKeys.length > 0)
  const [query, setQuery] = useState('')

  const visibleGroups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const base = q
      ? allGroups.filter((g) => g.toLowerCase().includes(q))
      : allGroups
    return [...base].sort((a, b) => {
      const sa = selectedGroups[a] ? 0 : 1
      const sb = selectedGroups[b] ? 0 : 1
      if (sa !== sb) return sa - sb
      return (groupCounts.get(b) ?? 0) - (groupCounts.get(a) ?? 0) || a.localeCompare(b, 'zh-Hans-CN')
    })
  }, [allGroups, query, groupCounts, selectedGroups])

  const toggleGroupAnd = () => onChange(toggleAndDim(filter, 'story_group'))

  const toggleTypeAnd = () => onChange(toggleAndDim(filter, 'story_type'))

  return (
    <div className="facet-group">
      <div className="facet-group-head">
        <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>
          剧情登场
          <span className="facet-hint" style={{ marginLeft: 8 }}>
            含异格与剧情别称关联
          </span>
        </span>
        <button
          type="button"
          className={`logic-switch${filter.and.story_type ? ' is-and' : ''}`}
          title="切换「主线 / SideStory / 故事集 / 密录」之间为「或」还是「且」"
          onClick={toggleTypeAnd}
        >
          {filter.and.story_type ? '组内：且' : '组内：或'}
        </button>
      </div>

      <div className="facet-chips">
        {STORY_TYPE_ORDER.map((tp) => (
          <TriStateChip
            key={tp}
            label={tp}
            count={typeCounts.get(tp) ?? 0}
            state={filter.chips.story_type?.[tp]}
            onInclude={() => onChange(toggleInclude(filter, 'story_type', tp))}
            onExclude={() => onChange(toggleExclude(filter, 'story_type', tp))}
          />
        ))}
      </div>

      <div className="story-group-picker">
        <div className="story-group-picker-head">
          <button
            type="button"
            className="story-group-toggle"
            aria-expanded={groupOpen}
            onClick={() => setGroupOpen((v) => !v)}
          >
            <span className="facet-caret">{groupOpen ? '▾' : '▸'}</span>
            <span>按具体活动 / 主线章节筛选</span>
            <span className="facet-summary-count num">
              {selectedGroupKeys.length > 0 ? `已选 ${selectedGroupKeys.length} 个` : `${allGroups.length} 场`}
            </span>
          </button>
          {groupOpen && (
            <button
              type="button"
              className={`logic-switch${filter.and.story_group ? ' is-and' : ''}`}
              title="切换多个具体活动之间为「或」还是「且」"
              onClick={toggleGroupAnd}
            >
              {filter.and.story_group ? '且' : '或'}
            </button>
          )}
        </div>

        {groupOpen && (
          <div className="story-group-picker-body">
            <input
              type="search"
              className="story-group-search"
              placeholder="输入活动或章节名（如 孤星 / 叙拉古人 / 慈悲灯塔）…"
              aria-label="筛选具体剧情活动或章节"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="story-group-list">
              {visibleGroups.length === 0 ? (
                <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>无匹配活动/章节</span>
              ) : (
                visibleGroups.slice(0, query.trim() ? 60 : 30).map((g) => (
                  <TriStateChip
                    key={g}
                    label={g}
                    count={groupCounts.get(g) ?? 0}
                    state={selectedGroups[g]}
                    onInclude={() => onChange(toggleInclude(filter, 'story_group', g))}
                    onExclude={() => onChange(toggleExclude(filter, 'story_group', g))}
                  />
                ))
              )}
              {!query.trim() && visibleGroups.length > 30 && (
                <span className="story-group-more-tip">
                  仅展示按当前人数排序的前 30 项，更多请输入活动关键词检索…
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
