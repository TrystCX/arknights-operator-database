import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { loadOperatorsSWR } from '../api/cache'
import { api, avatarUrl } from '../api/client'
import type { OperatorLite, StoryGroup, StorySearchHit } from '../api/types'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

const STORY_TYPES: { key: string; label: string }[] = [
  { key: '', label: '全部剧情' },
  { key: 'main', label: '主线' },
  { key: 'ss', label: 'SideStory' },
  { key: 'mini', label: '故事集' },
  { key: 'memory', label: '干员密录' },
]

const TYPE_LABEL: Record<string, string> = {
  main: '主线',
  ss: 'SideStory',
  mini: '故事集',
  memory: '干员密录',
}

function HighlightText({ text }: { text: string }) {
  const parts = text.split(/(\u0001[^\u0002]*\u0002)/g)
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('\u0001') && part.endsWith('\u0002') ? (
          <mark key={i}>{part.slice(1, -1)}</mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  )
}

export function StorySearchPage() {
  const [params, setParams] = useSearchParams()
  const initialQ = params.get('q') ?? ''
  const entryType = params.get('type') ?? ''
  const charId = params.get('op') ?? ''

  const [input, setInput] = useState(initialQ)
  const [query, setQuery] = useState(initialQ)
  const [ops, setOps] = useState<OperatorLite[]>([])
  const [hits, setHits] = useState<StorySearchHit[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 无关键词时显示剧情目录浏览器
  const [groups, setGroups] = useState<StoryGroup[]>([])
  const [groupFilter, setGroupFilter] = useState('')
  const [openGroupId, setOpenGroupId] = useState<string | null>(null)

  useDocumentTitle(query ? `剧情「${query}」· 剧情全文检索` : '剧情全文检索与目录')

  useEffect(() => {
    let alive = true
    loadOperatorsSWR((data) => {
      if (alive) setOps(data)
    }).catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  // 去重按同一角色提供干员筛选列表（本体+异格自动统一，优先显示本体干员名称）
  const uniquePersons = useMemo(() => {
    const byPid = new Map<string, OperatorLite>()
    for (const op of ops) {
      const pid = op.alter_base_char_id || op.canonical_operator_id
      const existing = byPid.get(pid)
      if (!existing || ((!op.is_alter && !op.is_class_change) && (existing.is_alter || existing.is_class_change))) {
        byPid.set(pid, op)
      }
    }
    return Array.from(byPid.values()).sort((a, b) => a.code_name.localeCompare(b.code_name, 'zh-Hans-CN'))
  }, [ops])

  const selectedPersonId = useMemo(() => {
    if (!charId) return ''
    const matched = ops.find((o) => o.char_id === charId)
    return matched ? matched.alter_base_char_id || matched.canonical_operator_id : charId
  }, [ops, charId])

  const syncUrl = (nextQ: string, nextType: string, nextOp: string) => {
    const p = new URLSearchParams()
    if (nextQ) p.set('q', nextQ)
    if (nextType) p.set('type', nextType)
    if (nextOp) p.set('op', nextOp)
    setParams(p, { replace: true })
  }

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = input.trim()
      setQuery(trimmed)
      syncUrl(trimmed, entryType, charId)
    }, 300)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input])

  // 关键词全文检索
  useEffect(() => {
    if (!query) {
      setHits([])
      setTotal(0)
      setError(null)
      return
    }
    const ac = new AbortController()
    setLoading(true)
    setError(null)
    api
      .searchStories(query, { entryType, charId, offset: 0 }, ac.signal)
      .then((res) => {
        setHits(res.items)
        setTotal(res.total)
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return
        setError(err instanceof Error ? err.message : '检索剧情失败')
      })
      .finally(() => setLoading(false))
    return () => ac.abort()
  }, [query, entryType, charId])

  // 无关键词时加载剧情目录
  useEffect(() => {
    if (query) return
    let alive = true
    api
      .storyGroups(entryType || undefined, groupFilter.trim() || undefined)
      .then((data) => {
        if (alive) setGroups(data)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [query, entryType, groupFilter])

  const loadMore = () => {
    if (loading || hits.length >= total) return
    setLoading(true)
    api
      .searchStories(query, { entryType, charId, offset: hits.length })
      .then((res) => {
        setHits((prev) => [...prev, ...res.items])
        setTotal(res.total)
      })
      .finally(() => setLoading(false))
  }

  return (
    <div className="stories-page">
      <header className="voices-header">
        <div className="rhine-kicker mono">SCIEN // ARCHIVAL LOGS</div>
        <h1>全剧情全文检索与阅读</h1>
        <div className="rl-callout-rule" aria-hidden="true" />
        <p>覆盖主线、SideStory、故事集与干员密录共 2,084 场剧情（43 万+ 条对话与旁白），本体与异格角色自动归并检索。</p>
      </header>

      <div className="story-controls-bar">
        <div className="voices-search-row" style={{ marginBottom: 12 }}>
          <input
            type="search"
            className="search-input"
            placeholder="输入剧情台词或旁白关键词，如「源石技艺」「巴别塔」「为了明日」…"
            aria-label="剧情台词关键词"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
          <select
            className="sort-select story-op-select"
            aria-label="限定说话干员"
            value={charId}
            onChange={(e) => syncUrl(query, entryType, e.target.value)}
          >
            <option value="">全部说话人（不限干员）</option>
            {uniquePersons.map((op) => (
              <option key={op.char_id} value={op.char_id}>
                {op.code_name}
              </option>
            ))}
          </select>
        </div>

        <div className="story-type-tabs" role="tablist" aria-label="剧情类型">
          {STORY_TYPES.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`chip${entryType === t.key ? ' is-include' : ''}`}
              aria-pressed={entryType === t.key}
              onClick={() => syncUrl(query, t.key, charId)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      {/* 有关键词：展示带前后上下文对话的检索命中卡片 */}
      {query && !error && (
        <>
          <div style={{ margin: '14px 0', fontSize: 14, color: 'var(--text-secondary)' }}>
            {loading && hits.length === 0 ? (
              '正在全剧情库中检索…'
            ) : (
              <>
                命中 <strong className="num" style={{ color: 'var(--rl-ink)', fontSize: 18 }}>{total}</strong> 处剧情片段
              </>
            )}
          </div>

          {!loading && hits.length === 0 && (
            <div className="empty-box">
              <span className="mono">[SYS_EMPTY]</span> 未找到包含「{query}」的剧情台词，可尝试更换关键词或放宽干员/类型限制。
            </div>
          )}

          <div className="stack-list">
            {hits.map((hit) => (
              <article className="story-hit-card" key={`${hit.story_id}:${hit.line_no}`}>
                <header className="story-hit-head">
                  <div className="story-hit-meta">
                    <span className={`tl-type-tag type-${hit.entry_type === 'memory' ? 'mini' : hit.entry_type}`}>
                      {TYPE_LABEL[hit.entry_type] ?? hit.entry_type}
                    </span>
                    <strong className="story-hit-group">{hit.group_name}</strong>
                    <span className="story-hit-stage">
                      {[hit.story_code, hit.story_name, hit.avg_tag].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                  <Link
                    to={`/story/${hit.story_id}?line=${hit.line_no}${
                      selectedPersonId ? `&person=${encodeURIComponent(selectedPersonId)}` : ''
                    }`}
                    className="btn-ghost"
                  >
                    阅读全文（定位第 {hit.line_no} 行）
                  </Link>
                </header>

                <div className="story-ctx-list">
                  {hit.context.map((ln) => {
                    const src = avatarUrl(ln.avatar_path)
                    const isFocusOp = Boolean(selectedPersonId && ln.person_id === selectedPersonId)
                    return (
                      <div
                        key={ln.line_no}
                        className={`story-ctx-line${ln.is_hit ? ' is-hit' : ''}${
                          isFocusOp ? ' is-focus-op' : ''
                        }${ln.line_type === 'narration' ? ' is-narration' : ''}`}
                      >
                        <div className="story-ctx-who">
                          {src ? (
                            <img src={src} alt="" width={24} height={24} loading="lazy" />
                          ) : (
                            <span className="story-ctx-dot" aria-hidden="true" />
                          )}
                          <span>{ln.speaker || (ln.line_type === 'narration' ? '旁白' : '字幕')}</span>
                          {isFocusOp && <em className="story-ctx-op-badge">所选干员</em>}
                        </div>
                        <p className="story-ctx-text">
                          {ln.is_hit ? <HighlightText text={ln.text} /> : ln.text}
                        </p>
                      </div>
                    )
                  })}
                </div>
              </article>
            ))}
          </div>

          {hits.length < total && (
            <div style={{ marginTop: 20, textAlign: 'center' }}>
              <button type="button" className="btn-ghost" disabled={loading} onClick={loadMore}>
                {loading ? '正在加载…' : `加载更多（已显示 ${hits.length} / ${total}）`}
              </button>
            </div>
          )}
        </>
      )}

      {/* 无关键词：展示按章节/活动组织的剧情目录浏览器 */}
      {!query && (
        <section style={{ marginTop: 20 }}>
          <div className="story-dir-head">
            <h2>按章节与活动直接阅读</h2>
            <input
              type="search"
              className="tl-search"
              placeholder="筛选活动名 / 主线章节名…"
              aria-label="筛选剧情目录"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
            />
          </div>

          <div className="story-group-grid">
            {groups.map((g) => {
              const isOpen = openGroupId === g.group_id
              return (
                <div className={`story-group-card${isOpen ? ' is-open' : ''}`} key={g.group_id}>
                  <button
                    type="button"
                    className="story-group-btn"
                    aria-expanded={isOpen}
                    onClick={() => setOpenGroupId(isOpen ? null : g.group_id)}
                  >
                    <span className={`tl-type-tag type-${g.entry_type === 'memory' ? 'mini' : g.entry_type}`}>
                      {TYPE_LABEL[g.entry_type] ?? g.entry_type}
                    </span>
                    <span className="story-group-name">{g.group_name}</span>
                    <span className="story-group-cnt num">{g.story_count} 场</span>
                    <span className="facet-caret">{isOpen ? '▾' : '▸'}</span>
                  </button>

                  {isOpen && (
                    <div className="story-stage-list">
                      {g.stories.map((st) => (
                        <Link key={st.story_id} to={`/story/${st.story_id}`} className="story-stage-link">
                          <span className="story-stage-code num">{st.story_code || '剧情'}</span>
                          <span className="story-stage-title">{st.story_name}</span>
                          {st.avg_tag && <span className="story-stage-tag">{st.avg_tag}</span>}
                          <span className="story-stage-lines num">{st.line_count} 行</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
