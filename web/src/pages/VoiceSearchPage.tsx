import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, avatarUrl } from '../api/client'
import type { VoiceHit } from '../api/types'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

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

export function VoiceSearchPage() {
  const [params, setParams] = useSearchParams()
  const initialQ = params.get('q') ?? ''
  const [input, setInput] = useState(initialQ)
  const [query, setQuery] = useState(initialQ)
  const [items, setItems] = useState<VoiceHit[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useDocumentTitle(query ? `语音「${query}」· 语音全文检索` : '语音全文检索')

  // 300ms 防抖同步查询词与 URL
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = input.trim()
      setQuery(trimmed)
      if (trimmed) setParams({ q: trimmed }, { replace: true })
      else setParams({}, { replace: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [input, setParams])

  useEffect(() => {
    if (!query) {
      setItems([])
      setTotal(0)
      setError(null)
      return
    }
    const ac = new AbortController()
    setLoading(true)
    setError(null)
    api
      .searchVoices(query, 0, ac.signal)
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
  }, [query])

  const loadMore = () => {
    if (loading || items.length >= total) return
    setLoading(true)
    api
      .searchVoices(query, items.length)
      .then((res) => {
        setItems((prev) => [...prev, ...res.items])
        setTotal(res.total)
      })
      .finally(() => setLoading(false))
  }

  return (
    <div className="voices-page">
      <header className="voices-header">
        <div className="rhine-kicker mono">SCIEN // AUDIO TELEMETRY</div>
        <h1>全干员语音全文检索</h1>
        <div className="rl-callout-rule" aria-hidden="true" />
        <p>直连本地 SQLite FTS5 全文索引，跨全部 443 条干员记录毫秒级检索干员语音原句。</p>
      </header>

      <div className="voices-search-row">
        <input
          type="search"
          className="search-input"
          placeholder="输入语音关键词，例如「罗德岛」「源石」「博士」「回家」…"
          aria-label="语音关键词"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}

      {query && !error && (
        <div style={{ marginBottom: 14, fontSize: 13, color: 'var(--text-secondary)' }}>
          {loading && items.length === 0 ? (
            '正在检索…'
          ) : (
            <>
              命中 <strong className="num" style={{ color: 'var(--rl-ink)', fontSize: 16 }}>{total}</strong> 条语音
            </>
          )}
        </div>
      )}

      {!query && (
        <div className="empty-box">
          <span className="mono">[SYS_STANDBY]</span> 输入任意关键词开始检索。支持 3 字及以上走 FTS5 高速索引，1–2 字自动回退精确子串匹配。
        </div>
      )}

      {query && !loading && items.length === 0 && !error && (
        <div className="empty-box">
          <span className="mono">[SYS_EMPTY]</span> 未找到包含「{query}」的干员台词记录。
        </div>
      )}

      <div className="stack-list">
        {items.map((hit, idx) => {
          const src = avatarUrl(hit.avatar_path)
          return (
            <article className="voice-hit-card" key={`${hit.char_id}-${hit.voice_title}-${idx}`}>
              <Link to={`/operator/${encodeURIComponent(hit.char_id)}`}>
                {src ? (
                  <img src={src} alt={hit.code_name} width={48} height={48} loading="lazy" />
                ) : (
                  <div className="op-avatar-fallback" style={{ width: 48, height: 48, fontSize: 13 }}>
                    {hit.code_name.slice(0, 2)}
                  </div>
                )}
              </Link>
              <div>
                <div className="voice-hit-head">
                  <Link to={`/operator/${encodeURIComponent(hit.char_id)}`} className="voice-hit-op">
                    {hit.code_name}
                  </Link>
                  <span className="voice-hit-title">{hit.voice_title}</span>
                </div>
                <p className="voice-hit-text">
                  <HighlightText text={hit.text} />
                </p>
              </div>
            </article>
          )
        })}
      </div>

      {items.length < total && (
        <div style={{ marginTop: 18, textAlign: 'center' }}>
          <button type="button" className="btn-ghost" disabled={loading} onClick={loadMore}>
            {loading ? '正在加载…' : `加载更多（已显示 ${items.length} / ${total}）`}
          </button>
        </div>
      )}
    </div>
  )
}
