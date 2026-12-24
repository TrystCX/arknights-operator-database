import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { loadOperatorsSWR } from '../api/cache'
import { api, avatarUrl } from '../api/client'
import type { OperatorLite, VoiceHit, VoiceTitleFacet } from '../api/types'
import { OperatorQuickSuggest, TargetedOperatorBanner } from '../components/OperatorQuickSuggest'
import { RhineCollapse } from '../components/RhineMotion'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

const VOICE_GROUPS: { label: string; titles: string[] }[] = [
  {
    label: '节日与纪念',
    titles: ['新年祝福', '生日', '周年庆典'],
  },
  {
    label: '日常与信赖',
    titles: [
      '干员报到',
      '问候',
      '交谈1',
      '交谈2',
      '交谈3',
      '晋升后交谈1',
      '晋升后交谈2',
      '信赖提升后交谈1',
      '信赖提升后交谈2',
      '信赖提升后交谈3',
      '戳一下',
      '信赖触摸',
      '闲置',
      '标题',
    ],
  },
  {
    label: '基建与养成',
    titles: ['进驻设施', '任命助理', '观看作战记录', '精英化晋升1', '精英化晋升2'],
  },
  {
    label: '编队与部署',
    titles: ['编入队伍', '任命队长', '选中干员1', '选中干员2', '部署1', '部署2'],
  },
  {
    label: '作战与结算',
    titles: [
      '行动开始',
      '作战中1',
      '作战中2',
      '作战中3',
      '作战中4',
      '作战中',
      '3星结束行动',
      '非3星结束行动',
      '行动失败',
      '完成高难行动',
    ],
  },
]

const GROUPED_TITLE_SET = new Set(VOICE_GROUPS.flatMap((g) => g.titles))

function parseTitlesFromParams(params: URLSearchParams): string[] {
  const raw = params.get('voice_title') ?? ''
  if (!raw) return []
  return [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))]
}

/** 将后端返回的 \u0001...\u0002 高亮标记渲染为安全 React 节点 */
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

function VoiceHitCard({ hit }: { hit: VoiceHit }) {
  const [variantsOpen, setVariantsOpen] = useState(false)
  const src = avatarUrl(hit.avatar_path)
  const variants = hit.variants ?? []
  const listenParams = new URLSearchParams({ tab: 'voices' })
  if (hit.voice_id) listenParams.set('voice', hit.voice_id)
  if (hit.voice_title) listenParams.set('voice_title', hit.voice_title)
  const listenTo = `/operator/${encodeURIComponent(hit.char_id)}?${listenParams.toString()}`

  return (
    <article className="voice-hit-card">
      <Link to={`/operator/${encodeURIComponent(hit.char_id)}`}>
        {src ? (
          <img src={src} alt={hit.code_name} width={48} height={48} loading="lazy" />
        ) : (
          <div className="op-avatar-fallback voice-avatar-fallback">{hit.code_name.slice(0, 2)}</div>
        )}
      </Link>
      <div>
        <div className="voice-hit-head">
          <Link to={`/operator/${encodeURIComponent(hit.char_id)}`} className="voice-hit-op">
            {hit.code_name}
          </Link>
          <span className="voice-hit-title">{hit.voice_title}</span>
          <div className="voice-hit-actions">
            <Link to={listenTo} className="voice-listen-link" title="跳转到该干员详情页试听这句语音">
              去听这句 ↗
            </Link>
            {variants.length > 0 && (
              <button
                type="button"
                className="voice-variant-toggle"
                aria-expanded={variantsOpen}
                onClick={() => setVariantsOpen((v) => !v)}
              >
                {variantsOpen ? '收起变体' : `另有 ${variants.length} 条方言/时装语音 ${'▸'}`}
              </button>
            )}
          </div>
        </div>
        <p className="voice-hit-text">
          <HighlightText text={hit.text} />
        </p>
        <RhineCollapse open={variantsOpen}>
          <div className="voice-variants-list">
            {variants.map((v, idx) => (
              <p className="voice-hit-text voice-variant-item" key={idx}>
                <span className="voice-variant-tag mono">ALT {idx + 1}</span>
                <HighlightText text={v.text} />
              </p>
            ))}
          </div>
        </RhineCollapse>
      </div>
    </article>
  )
}

export function VoiceSearchPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const initialQ = params.get('q') ?? ''
  const initialOp = params.get('op') ?? ''
  const initialTitles = parseTitlesFromParams(params)

  const inputRef = useRef<HTMLInputElement | null>(null)
  const [ops, setOps] = useState<OperatorLite[]>([])
  const [input, setInput] = useState(initialQ)
  const [query, setQuery] = useState(initialQ)
  const [charId, setCharId] = useState(initialOp)
  const [selectedTitles, setSelectedTitles] = useState<string[]>(initialTitles)
  const [filterOpen, setFilterOpen] = useState(initialTitles.length > 0)
  const [inputFocused, setInputFocused] = useState(false)

  const [titleFacets, setTitleFacets] = useState<VoiceTitleFacet[]>([])
  const [items, setItems] = useState<VoiceHit[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const selectedOp = useMemo(
    () => (charId ? ops.find((o) => o.char_id === charId) ?? null : null),
    [ops, charId],
  )

  const hasActiveFilter = Boolean(query) || selectedTitles.length > 0 || Boolean(charId)

  useDocumentTitle(
    selectedOp
      ? `${selectedOp.code_name} 语音检索`
      : query
        ? `语音「${query}」· 语音全文检索`
        : selectedTitles.length > 0
          ? `语音类型（${selectedTitles.join(' / ')}）· 语音全文检索`
          : '语音全文检索',
  )

  // 加载全量轻量干员表（支持代号/英文名/社区昵称定向建议）
  useEffect(() => {
    let alive = true
    loadOperatorsSWR((data) => {
      if (alive) setOps(data)
    }).catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  // 加载全量语音类型分面
  useEffect(() => {
    const ac = new AbortController()
    api
      .voiceTitles(ac.signal)
      .then((list) => setTitleFacets(list))
      .catch(() => {
        /* 静默降级，仍可输入常见类型名称 */
      })
    return () => ac.abort()
  }, [])

  // 300ms 防抖同步查询词、定向干员与语音类型到 URL
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = input.trim()
      setQuery(trimmed)
      const next: Record<string, string> = {}
      if (trimmed) next.q = trimmed
      if (charId) next.op = charId
      if (selectedTitles.length > 0) next.voice_title = selectedTitles.join(',')
      setParams(next, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [input, charId, selectedTitles, setParams])

  useEffect(() => {
    if (!query && selectedTitles.length === 0 && !charId) {
      setItems([])
      setTotal(0)
      setError(null)
      return
    }
    const ac = new AbortController()
    setLoading(true)
    setError(null)
    api
      .searchVoices({ q: query, voiceTitles: selectedTitles, charId: charId || undefined, offset: 0 }, ac.signal)
      .then((res) => {
        setItems(res.items)
        setTotal(res.total)
      })
      .catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return
        setError(err instanceof Error ? err.message : '检索台词失败')
      })
      .finally(() => setLoading(false))
    return () => ac.abort()
  }, [query, selectedTitles, charId])

  const facetMap = useMemo(() => {
    const m = new Map<string, VoiceTitleFacet>()
    for (const f of titleFacets) m.set(f.voice_title, f)
    return m
  }, [titleFacets])

  const renderedGroups = useMemo(() => {
    const groups = VOICE_GROUPS.map((g) => ({
      label: g.label,
      entries: g.titles
        .map((t) => facetMap.get(t) ?? { voice_title: t, operator_count: 0, line_count: 0 })
        .filter((x) => x.operator_count > 0 || selectedTitles.includes(x.voice_title)),
    })).filter((g) => g.entries.length > 0)

    const extra = titleFacets.filter((f) => !GROUPED_TITLE_SET.has(f.voice_title))
    if (extra.length > 0) {
      groups.push({ label: '其他类型', entries: extra })
    }
    return groups
  }, [facetMap, titleFacets, selectedTitles])

  const toggleTitle = (title: string) => {
    setSelectedTitles((prev) =>
      prev.includes(title) ? prev.filter((t) => t !== title) : [...prev, title],
    )
  }

  const clearTitles = () => setSelectedTitles([])

  const loadMore = () => {
    if (loading || items.length >= total) return
    setLoading(true)
    api
      .searchVoices({ q: query, voiceTitles: selectedTitles, charId: charId || undefined, offset: items.length })
      .then((res) => {
        setItems((prev) => [...prev, ...res.items])
        setTotal(res.total)
      })
      .finally(() => setLoading(false))
  }

  const handleSelectOperator = (op: OperatorLite) => {
    setCharId(op.char_id)
    setInput('')
    setQuery('')
    setInputFocused(false)
    inputRef.current?.blur()
    const next: Record<string, string> = { op: op.char_id }
    if (selectedTitles.length > 0) next.voice_title = selectedTitles.join(',')
    setParams(next, { replace: true })
  }

  const handleClearOperator = () => {
    setCharId('')
    const next: Record<string, string> = {}
    if (query) next.q = query
    if (selectedTitles.length > 0) next.voice_title = selectedTitles.join(',')
    setParams(next, { replace: true })
  }

  return (
    <div className="voices-page">
      <header className="voices-header">
        <div className="rhine-kicker mono">SCIEN // AUDIO TELEMETRY</div>
        <h1>全干员语音全文检索</h1>
        <div className="rl-callout-rule" aria-hidden="true" />
        <p>直连本地 SQLite FTS5 全文索引，支持关键词检索、干员昵称定向搜索（如「小羊」「42」「水陈」）及语音类型筛选。</p>
      </header>

      <div className="voices-search-row">
        <div className="op-suggest-anchor">
          <input
            ref={inputRef}
            type="search"
            className="search-input"
            placeholder={
              selectedOp
                ? `在「${selectedOp.code_name}」的语音中检索关键词（留空浏览全部）…`
                : '输入台词关键词，或输入干员名/昵称（如「小羊」「叔叔」「EW」）定向搜索…'
            }
            aria-label="语音关键词或干员昵称"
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
            mode="voice"
            inputRef={inputRef}
            isFocused={inputFocused}
            onDismiss={() => setInputFocused(false)}
            onSelectOperator={handleSelectOperator}
            onJumpDirect={(op) => navigate(`/operator/${encodeURIComponent(op.char_id)}?tab=voices`)}
          />
        </div>
      </div>

      {selectedOp && (
        <TargetedOperatorBanner op={selectedOp} mode="voice" onClear={handleClearOperator} />
      )}

      {/* 默认收折的语音类型筛选面板 */}
      <section className={`voice-type-drawer${filterOpen ? ' is-open' : ''}${selectedTitles.length > 0 ? ' has-active' : ''}`}>
        <div className="voice-type-head">
          <button
            type="button"
            className="voice-type-trigger"
            aria-expanded={filterOpen}
            onClick={() => setFilterOpen((v) => !v)}
          >
            <span className="facet-caret">{filterOpen ? '▾' : '▸'}</span>
            <span className="voice-type-title">按语音类型筛选</span>
            <span className="facet-hint">如新年祝福、生日、周年庆典</span>
            {selectedTitles.length > 0 && (
              <span className="filter-category-badge num">已选 {selectedTitles.length}</span>
            )}
          </button>
          {selectedTitles.length > 0 && (
            <button type="button" className="voice-type-clear" onClick={clearTitles}>
              清空类型
            </button>
          )}
        </div>

        <RhineCollapse open={filterOpen}>
          <div className="voice-type-body">
            {renderedGroups.map((grp) => (
              <div className="voice-type-group" key={grp.label}>
                <div className="voice-type-group-label">{grp.label}</div>
                <div className="voice-type-chips">
                  {grp.entries.map((entry) => {
                    const active = selectedTitles.includes(entry.voice_title)
                    return (
                      <button
                        key={entry.voice_title}
                        type="button"
                        aria-pressed={active}
                        className={`voice-type-chip${active ? ' is-selected' : ''}`}
                        onClick={() => toggleTitle(entry.voice_title)}
                      >
                        <span>{entry.voice_title}</span>
                        {entry.operator_count > 0 && (
                          <span className="chip-count num">{entry.operator_count}</span>
                        )}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </RhineCollapse>
      </section>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      {hasActiveFilter && !error && (
        <div className="search-summary-line">
          {loading && items.length === 0 ? (
            '正在检索…'
          ) : (
            <>
              命中 <strong className="num search-summary-total">{total}</strong> 条语音记录
            </>
          )}
        </div>
      )}

      {!hasActiveFilter && (
        <div className="empty-box">
          <span className="mono">[SYS_STANDBY]</span> 输入关键词或干员昵称（如「小羊」「42」「叔叔」），也可展开下方「按语音类型筛选」。
        </div>
      )}

      {hasActiveFilter && !loading && items.length === 0 && !error && (
        <div className="empty-box">
          <span className="mono">[SYS_EMPTY]</span> 未找到符合当前条件的干员台词记录。
        </div>
      )}

      <div className="stack-list">
        {items.map((hit) => (
          <VoiceHitCard key={`${hit.char_id}::${hit.voice_title}`} hit={hit} />
        ))}
      </div>

      {items.length < total && (
        <div className="list-load-more">
          <button type="button" className="btn-ghost" disabled={loading} onClick={loadMore}>
            {loading ? '正在加载…' : `加载更多（已显示 ${items.length} / ${total}）`}
          </button>
        </div>
      )}
    </div>
  )
}
