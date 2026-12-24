import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { loadOperatorsSWR } from '../api/cache'
import { api, avatarUrl } from '../api/client'
import type {
  OperatorLite,
  OperatorStoryGroup,
  StoryGroup,
  StoryGroupMatch,
  StorySearchHit,
  StoryStageMatch,
} from '../api/types'
import { OperatorQuickSuggest, TargetedOperatorBanner } from '../components/OperatorQuickSuggest'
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
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const initialQ = params.get('q') ?? ''
  const entryType = params.get('type') ?? ''
  const charId = params.get('op') ?? ''

  const inputRef = useRef<HTMLInputElement | null>(null)
  const [inputFocused, setInputFocused] = useState(false)
  const [input, setInput] = useState(initialQ)
  const [query, setQuery] = useState(initialQ)
  const [ops, setOps] = useState<OperatorLite[]>([])
  const [hits, setHits] = useState<StorySearchHit[]>([])
  const [matchedGroups, setMatchedGroups] = useState<StoryGroupMatch[]>([])
  const [matchedStories, setMatchedStories] = useState<StoryStageMatch[]>([])
  const [openMatchGroupId, setOpenMatchGroupId] = useState<string | null>(null)
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // 无关键词且选定干员时展示该干员全部登场剧情
  const [opStories, setOpStories] = useState<OperatorStoryGroup[]>([])
  const [opStoriesLoading, setOpStoriesLoading] = useState(false)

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

  const selectedOp = useMemo(
    () => (charId ? ops.find((o) => o.char_id === charId) ?? null : null),
    [ops, charId],
  )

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

  // 关键词综合检索（合集标题/别名 + 关卡编号/标题 + 对话/旁白/说话人）
  useEffect(() => {
    if (!query) {
      setHits([])
      setMatchedGroups([])
      setMatchedStories([])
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
        setMatchedGroups(res.matched_groups ?? [])
        setMatchedStories(res.matched_stories ?? [])
        setOpenMatchGroupId(null)
        setTotal(res.total)
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return
        setError(err instanceof Error ? err.message : '检索剧情失败')
      })
      .finally(() => setLoading(false))
    return () => ac.abort()
  }, [query, entryType, charId])

  // 无关键词但锁定干员时，直接加载该干员的全剧情登场清单
  useEffect(() => {
    if (query || !charId) {
      setOpStories([])
      return
    }
    let alive = true
    setOpStoriesLoading(true)
    api
      .operatorStories(charId)
      .then((data) => {
        if (alive) setOpStories(data)
      })
      .catch(() => {
        if (alive) setOpStories([])
      })
      .finally(() => {
        if (alive) setOpStoriesLoading(false)
      })
    return () => {
      alive = false
    }
  }, [query, charId])

  // 无关键词且未锁定干员时加载剧情目录
  useEffect(() => {
    if (query || charId) return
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
  }, [query, charId, entryType, groupFilter])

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

  const handleSelectOperator = (op: OperatorLite) => {
    setInput('')
    setQuery('')
    setInputFocused(false)
    inputRef.current?.blur()
    syncUrl('', entryType, op.char_id)
  }

  const filteredOpStories = useMemo(() => {
    if (!entryType) return opStories
    return opStories.filter((g) => g.entry_type === entryType)
  }, [opStories, entryType])

  const hasAnySearchHit = matchedGroups.length > 0 || matchedStories.length > 0 || hits.length > 0

  return (
    <div className="stories-page">
      <header className="voices-header">
        <div className="rhine-kicker mono">SCIEN // ARCHIVAL LOGS</div>
        <h1>全剧情全文检索与阅读</h1>
        <div className="rl-callout-rule" aria-hidden="true" />
        <p>覆盖主线、SideStory、故事集与干员密录，支持按台词正文、说话人、活动标题、简称别名及关卡编号（如 CW-10 / 第八章 / 孤星）综合检索。</p>
      </header>

      <div className="story-controls-bar">
        <div className="voices-search-row voices-search-row--compact">
          <div className="op-suggest-anchor">
            <input
              ref={inputRef}
              type="search"
              className="search-input"
              placeholder={
                selectedOp
                  ? `在「${selectedOp.code_name}」登场的剧情中检索台词、活动或关卡…`
                  : '输入台词、活动标题/简称（如「孤星」「第八章」「彩六」）、关卡号（CW-10）或干员昵称…'
              }
              aria-label="剧情综合检索关键词"
              value={input}
              onChange={(e) => {
                setInput(e.target.value)
                setInputFocused(true)
              }}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
            />
            <OperatorQuickSuggest
              ops={ops}
              query={input}
              selectedOp={selectedOp}
              mode="story"
              inputRef={inputRef}
              isFocused={inputFocused}
              onDismiss={() => setInputFocused(false)}
              onSelectOperator={handleSelectOperator}
              onJumpDirect={(op) => navigate(`/operator/${encodeURIComponent(op.char_id)}?tab=story`)}
            />
          </div>
        </div>

        {selectedOp && (
          <TargetedOperatorBanner
            op={selectedOp}
            mode="story"
            onClear={() => syncUrl(query, entryType, '')}
          />
        )}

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

      {/* 有关键词：分区展示合集命中、关卡命中与台词正文命中 */}
      {query && !error && (
        <>
          <div className="search-summary-line">
            {loading && !hasAnySearchHit ? (
              '正在全剧情库中综合检索…'
            ) : (
              <>
                {matchedGroups.length > 0 && (
                  <>
                    合集 <strong className="num search-summary-total">{matchedGroups.length}</strong> ·{' '}
                  </>
                )}
                {matchedStories.length > 0 && (
                  <>
                    关卡 <strong className="num search-summary-total">{matchedStories.length}</strong> ·{' '}
                  </>
                )}
                台词命中 <strong className="num search-summary-total">{total}</strong> 处
              </>
            )}
          </div>

          {!loading && !hasAnySearchHit && (
            <div className="empty-box">
              <span className="mono">[SYS_EMPTY]</span> 未找到与「{query}」匹配的剧情合集、关卡或台词，可尝试更换关键词或放宽干员/类型限制。
            </div>
          )}

          {matchedGroups.length > 0 && (
            <section className="story-match-section" aria-label="命中的剧情合集">
              <div className="story-match-head">
                <h2>命中的剧情合集 / 活动</h2>
                <span className="mono story-match-cnt">{matchedGroups.length} GROUPS</span>
              </div>
              <div className="story-group-grid">
                {matchedGroups.map((g) => {
                  const isOpen = openMatchGroupId === g.group_id
                  return (
                    <div className={`story-group-card${isOpen ? ' is-open' : ''}`} key={g.group_id}>
                      <button
                        type="button"
                        className="story-group-btn"
                        aria-expanded={isOpen}
                        onClick={() => setOpenMatchGroupId(isOpen ? null : g.group_id)}
                      >
                        <span className={`tl-type-tag type-${g.entry_type === 'memory' ? 'mini' : g.entry_type}`}>
                          {TYPE_LABEL[g.entry_type] ?? g.entry_type}
                        </span>
                        <span className="story-group-name">{g.group_name}</span>
                        {g.matched_alias && (
                          <span className="op-suggest-alias">别名 · {g.matched_alias}</span>
                        )}
                        <span className="story-group-cnt num">{g.story_count} 场</span>
                        <span className="facet-caret">{isOpen ? '▾' : '▸'}</span>
                      </button>
                      {isOpen && (
                        <div className="story-stage-list">
                          {g.stories.map((st) => (
                            <Link
                              key={st.story_id}
                              to={`/story/${st.story_id}${selectedPersonId ? `?person=${encodeURIComponent(selectedPersonId)}` : ''}`}
                              className="story-stage-link"
                            >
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

          {matchedStories.length > 0 && (
            <section className="story-match-section" aria-label="命中的关卡或单场剧情">
              <div className="story-match-head">
                <h2>命中的关卡 / 单场剧情</h2>
                <span className="mono story-match-cnt">{matchedStories.length} STAGES</span>
              </div>
              <div className="story-match-grid">
                {matchedStories.map((st) => (
                  <Link
                    key={st.story_id}
                    to={`/story/${st.story_id}${selectedPersonId ? `?person=${encodeURIComponent(selectedPersonId)}` : ''}`}
                    className="story-stage-hit-card"
                  >
                    <div className="story-stage-hit-top">
                      <span className={`tl-type-tag type-${st.entry_type === 'memory' ? 'mini' : st.entry_type}`}>
                        {TYPE_LABEL[st.entry_type] ?? st.entry_type}
                      </span>
                      <span className="story-stage-hit-group">{st.group_name}</span>
                      <span className="story-stage-lines num">{st.line_count} 行</span>
                    </div>
                    <div className="story-stage-hit-title">
                      {st.story_code && <strong className="story-stage-code num">{st.story_code}</strong>}
                      <span>{st.story_name}</span>
                      {st.avg_tag && <span className="story-stage-tag">{st.avg_tag}</span>}
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {hits.length > 0 && (
            <section className="story-match-section" aria-label="台词与旁白正文命中">
              {(matchedGroups.length > 0 || matchedStories.length > 0) && (
                <div className="story-match-head">
                  <h2>台词与旁白正文命中</h2>
                  <span className="mono story-match-cnt">{total} LINES</span>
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
                              <span>
                                {ln.speaker ? (
                                  ln.is_hit ? <HighlightText text={ln.speaker} /> : ln.speaker
                                ) : ln.line_type === 'narration' ? (
                                  '旁白'
                                ) : (
                                  '字幕'
                                )}
                              </span>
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
            </section>
          )}

          {hits.length < total && (
            <div className="list-load-more">
              <button type="button" className="btn-ghost" disabled={loading} onClick={loadMore}>
                {loading ? '正在加载…' : `加载更多（已显示 ${hits.length} / ${total}）`}
              </button>
            </div>
          )}
        </>
      )}

      {/* 无关键词但锁定干员：直接展示该干员登场过的全部剧情 */}
      {!query && charId && (
        <section className="story-dir-section">
          <div className="story-dir-head">
            <h2>{selectedOp ? `${selectedOp.code_name} 登场的全部剧情` : '所选干员登场剧情'}</h2>
          </div>
          {opStoriesLoading && <div className="empty-box">正在载入干员登场剧情…</div>}
          {!opStoriesLoading && filteredOpStories.length === 0 && (
            <div className="empty-box">
              <span className="mono">[SYS_EMPTY]</span> 当前分类下未检索到该干员的登场剧情。
            </div>
          )}
          {!opStoriesLoading && filteredOpStories.length > 0 && (
            <div className="stack-list">
              {filteredOpStories.map((g) => (
                <div className="item-block" key={g.group_id}>
                  <div className="item-head">
                    <div className="item-title-row">
                      <span className={`tl-type-tag type-${g.entry_type === 'memory' ? 'mini' : g.entry_type}`}>
                        {TYPE_LABEL[g.entry_type] ?? g.entry_type}
                      </span>
                      <span className="item-title">{g.group_name}</span>
                    </div>
                    <span className="item-meta num">
                      {g.stories.length} 场 · 共 {g.total_lines} 句台词
                    </span>
                  </div>
                  <div className="story-stage-pills">
                    {g.stories.map((st) => (
                      <Link
                        key={st.story_id}
                        to={`/story/${st.story_id}?person=${encodeURIComponent(selectedPersonId)}`}
                        className="chip"
                      >
                        <span>{[st.story_code, st.story_name, st.avg_tag].filter(Boolean).join(' · ')}</span>
                        <span className="chip-count">{st.line_count}句</span>
                      </Link>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 无关键词且未锁定干员：展示按章节/活动组织的剧情目录浏览器 */}
      {!query && !charId && (
        <section className="story-dir-section">
          <div className="story-dir-head">
            <h2>按章节与活动直接阅读</h2>
            <input
              type="search"
              className="tl-search"
              placeholder="筛选活动名 / 别名 / 关卡号（如 孤星 / CW-10 / 第八章）…"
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
                    {g.matched_alias && (
                      <span className="op-suggest-alias">别名 · {g.matched_alias}</span>
                    )}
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
