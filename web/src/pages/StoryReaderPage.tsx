import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api, avatarUrl } from '../api/client'
import type { StoryReaderData } from '../api/types'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

const TYPE_LABEL: Record<string, string> = {
  main: '主线',
  ss: 'SideStory',
  mini: '故事集',
  memory: '干员密录',
}

export function StoryReaderPage() {
  const { '*': storyId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const targetLine = Number(searchParams.get('line') || 0)
  const personParam = searchParams.get('person') || ''
  const opParam = searchParams.get('op') || ''

  const [data, setData] = useState<StoryReaderData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [focusCursor, setFocusCursor] = useState(0)

  useDocumentTitle(data ? `${data.story_name} · ${data.group_name}` : '剧情阅读')

  useEffect(() => {
    let alive = true
    setData(null)
    setError(null)
    setFocusCursor(0)
    api
      .storyReader(storyId)
      .then((res) => {
        if (alive) setData(res)
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : '加载剧情失败')
      })
    return () => {
      alive = false
    }
  }, [storyId])

  // 解析当前聚焦高亮的角色 person_id（优先 ?person=，兼容 ?op=）
  const activePersonId = useMemo(() => {
    if (personParam) return personParam
    if (opParam && data) {
      const hit = data.cast.find((c) => c.char_id === opParam || c.person_id === opParam)
      if (hit) return hit.person_id
    }
    return ''
  }, [personParam, opParam, data])

  const activeCast = useMemo(
    () => (data && activePersonId ? data.cast.find((c) => c.person_id === activePersonId) ?? null : null),
    [data, activePersonId],
  )

  const focusLines = useMemo(() => {
    if (!data || !activePersonId) return []
    return data.lines.filter((ln) => ln.person_id === activePersonId)
  }, [data, activePersonId])

  const focusLineNos = useMemo(() => focusLines.map((ln) => ln.line_no), [focusLines])

  const usedSpeakerNames = useMemo(() => {
    const names: string[] = []
    const seen = new Set<string>()
    for (const ln of focusLines) {
      const sp = ln.speaker?.trim()
      if (sp && !seen.has(sp)) {
        seen.add(sp)
        names.push(sp)
      }
    }
    return names
  }, [focusLines])

  const setActivePerson = (nextPersonId: string) => {
    const next = new URLSearchParams(searchParams)
    next.delete('op')
    if (nextPersonId) next.set('person', nextPersonId)
    else next.delete('person')
    setFocusCursor(0)
    setSearchParams(next, { replace: true })
  }

  // 初次加载滚动定位：优先 ?line=N；否则若有高亮干员，自动定位到其在本场的首句台词
  useEffect(() => {
    if (!data) return
    const lineToScroll = targetLine > 0 ? targetLine : focusLineNos[0] || 0
    if (!lineToScroll) return
    if (targetLine > 0 && focusLineNos.length > 0) {
      const idx = focusLineNos.indexOf(targetLine)
      if (idx >= 0) setFocusCursor(idx)
    }
    const timer = window.setTimeout(() => {
      document.getElementById(`line-${lineToScroll}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [data, targetLine, activePersonId, focusLineNos])

  const jumpFocusLine = (delta: number) => {
    if (focusLineNos.length === 0) return
    const nextIdx = (focusCursor + delta + focusLineNos.length) % focusLineNos.length
    setFocusCursor(nextIdx)
    const lnNo = focusLineNos[nextIdx]
    document.getElementById(`line-${lnNo}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const cursorLineNo = activePersonId && focusLineNos.length > 0 ? focusLineNos[focusCursor] ?? 0 : 0

  if (error) {
    return (
      <div className="reader-page">
        <Link to="/stories" className="back-link">
          返回剧情全文检索
        </Link>
        <div className="error-box" role="alert">
          {error}
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div className="reader-page">
        <div className="empty-box">正在载入剧情文本…</div>
      </div>
    )
  }

  const personQuery = activePersonId ? `?person=${encodeURIComponent(activePersonId)}` : ''

  return (
    <div className={`reader-page${activePersonId ? ' has-focus-op' : ''}`}>
      <div className="reader-top-nav">
        <Link to="/stories" className="back-link" style={{ marginBottom: 0 }}>
          返回剧情检索与目录
        </Link>
        <span className="num" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          共 {data.line_count} 条文本
        </span>
      </div>

      <header className="reader-header">
        <div className="reader-header-meta">
          <span className="rhine-kicker mono">SCIEN // TRANSCRIPT</span>
          <span className={`tl-type-tag type-${data.entry_type === 'memory' ? 'mini' : data.entry_type}`}>
            {TYPE_LABEL[data.entry_type] ?? data.entry_type}
          </span>
          <span className="reader-group-name">{data.group_name}</span>
          {data.story_code && <span className="num reader-code">{data.story_code}</span>}
          {data.avg_tag && <span className="mini-badge">{data.avg_tag}</span>}
        </div>
        <h1 className="reader-title">{data.story_name}</h1>

        {data.cast.length > 0 && (
          <div className="reader-cast">
            <span className="reader-cast-label">本场登场干员（点击可高亮对话）：</span>
            {data.cast.map((c) => {
              const src = avatarUrl(c.avatar_path)
              const isActive = activePersonId === c.person_id
              return (
                <div key={c.person_id} className={`reader-cast-item${isActive ? ' is-active' : ''}`}>
                  <button
                    type="button"
                    className="reader-cast-focus-btn"
                    aria-pressed={isActive}
                    onClick={() => setActivePerson(isActive ? '' : c.person_id)}
                    title={isActive ? `取消高亮「${c.code_name}」的对话` : `高亮显示「${c.code_name}」在本场的全部对话`}
                  >
                    {src && <img src={src} alt="" width={24} height={24} />}
                    <span>{c.code_name}</span>
                    <span className="num" style={{ fontSize: 12, color: isActive ? 'var(--rl-ink-inverse)' : 'var(--text-muted)' }}>
                      {c.line_count}
                    </span>
                  </button>
                  <Link
                    to={`/operator/${encodeURIComponent(c.char_id)}`}
                    className="reader-cast-ext"
                    title={`查看干员「${c.code_name}」档案`}
                    aria-label={`查看干员 ${c.code_name} 档案`}
                  >
                    档案
                  </Link>
                </div>
              )
            })}
          </div>
        )}
      </header>

      {activePersonId && (
        <div className="reader-focus-bar" role="status" aria-live="polite">
          <div className="reader-focus-info">
            {activeCast?.avatar_path && (
              <img src={avatarUrl(activeCast.avatar_path) ?? undefined} alt="" width={26} height={26} />
            )}
            <span>
              已高亮突出 <strong>{activeCast?.code_name ?? '所选干员'}</strong> 的{' '}
              <strong className="num">{focusLines.length}</strong> 句对话
              {usedSpeakerNames.length > 0 && (
                <span className="reader-focus-names">（本场用名：{usedSpeakerNames.join(' / ')}）</span>
              )}
            </span>
          </div>
          <div className="reader-focus-actions">
            {focusLineNos.length > 0 && (
              <>
                <span className="num reader-focus-counter">
                  {focusCursor + 1} / {focusLineNos.length}
                </span>
                <button type="button" className="btn-ghost" onClick={() => jumpFocusLine(-1)}>
                  上一句
                </button>
                <button type="button" className="btn-ghost" onClick={() => jumpFocusLine(1)}>
                  下一句
                </button>
              </>
            )}
            <button type="button" className="sub-drawer-close" onClick={() => setActivePerson('')}>
              取消高亮
            </button>
          </div>
        </div>
      )}

      <article className="reader-stream" aria-label="条状剧情正文">
        {data.lines.map((ln) => {
          const isTarget = targetLine > 0 && ln.line_no === targetLine
          const isFocusOp = Boolean(activePersonId && ln.person_id === activePersonId)
          const isCursor = cursorLineNo > 0 && ln.line_no === cursorLineNo && !isTarget
          const src = avatarUrl(ln.avatar_path)

          if (ln.line_type === 'narration') {
            return (
              <div key={ln.line_no} id={`line-${ln.line_no}`} className={`r-line r-narration${isTarget ? ' is-target' : ''}`}>
                <span className="r-lineno num">{ln.line_no}</span>
                <p className="r-text">{ln.text}</p>
              </div>
            )
          }

          if (ln.line_type === 'decision') {
            return (
              <div key={ln.line_no} id={`line-${ln.line_no}`} className={`r-line r-decision${isTarget ? ' is-target' : ''}`}>
                <span className="r-lineno num">{ln.line_no}</span>
                {src && (
                  <div className="r-avatar">
                    <img src={src} alt="博士" width={42} height={42} loading="lazy" />
                  </div>
                )}
                <div className="r-decision-box">
                  <span className="r-decision-tag">博士选项</span>
                  <p className="r-text">{ln.text}</p>
                </div>
              </div>
            )
          }

          if (ln.line_type === 'subtitle') {
            return (
              <div key={ln.line_no} id={`line-${ln.line_no}`} className={`r-line r-subtitle${isTarget ? ' is-target' : ''}`}>
                <span className="r-lineno num">{ln.line_no}</span>
                <p className="r-text">{ln.text}</p>
              </div>
            )
          }

          return (
            <div
              key={ln.line_no}
              id={`line-${ln.line_no}`}
              className={`r-line r-dialogue${isTarget ? ' is-target' : ''}${isFocusOp ? ' is-focus-op' : ''}${
                isCursor ? ' is-cursor' : ''
              }`}
            >
              <span className="r-lineno num">{ln.line_no}</span>
              <div className="r-avatar">
                {src && ln.char_id ? (
                  <Link
                    to={`/operator/${encodeURIComponent(ln.char_id)}`}
                    title={
                      ln.code_name && ln.speaker && ln.code_name !== ln.speaker
                        ? `查看对应干员：${ln.code_name}（剧情用名：${ln.speaker}）`
                        : `查看干员「${ln.code_name ?? ln.speaker ?? ''}」档案`
                    }
                  >
                    <img src={src} alt={ln.speaker ?? ''} width={42} height={42} loading="lazy" />
                  </Link>
                ) : src ? (
                  <img
                    src={src}
                    alt={ln.speaker ?? ''}
                    title={ln.speaker ?? undefined}
                    width={42}
                    height={42}
                    loading="lazy"
                  />
                ) : (
                  <div className="r-npc-badge">{(ln.speaker || '？').slice(0, 1)}</div>
                )}
              </div>
              <div className="r-dialogue-body">
                <div className="r-speaker">
                  {ln.char_id ? (
                    <Link
                      to={`/operator/${encodeURIComponent(ln.char_id)}`}
                      className="r-speaker-link"
                      title={
                        ln.code_name && ln.speaker && ln.code_name !== ln.speaker
                          ? `干员：${ln.code_name}`
                          : undefined
                      }
                    >
                      {ln.speaker}
                    </Link>
                  ) : (
                    <span>{ln.speaker}</span>
                  )}
                  {isFocusOp && <span className="r-focus-badge">所选干员对话</span>}
                </div>
                <p className="r-text">{ln.text}</p>
              </div>
            </div>
          )
        })}
      </article>

      <footer className="reader-footer-nav">
        {data.prev_story ? (
          <Link to={`/story/${data.prev_story.story_id}${personQuery}`} className="reader-pager">
            <span className="reader-pager-dir">上一场</span>
            <strong>
              {[data.prev_story.story_code, data.prev_story.story_name, data.prev_story.avg_tag]
                .filter(Boolean)
                .join(' · ')}
            </strong>
          </Link>
        ) : (
          <span />
        )}
        {data.next_story ? (
          <Link to={`/story/${data.next_story.story_id}${personQuery}`} className="reader-pager is-next">
            <span className="reader-pager-dir">下一场</span>
            <strong>
              {[data.next_story.story_code, data.next_story.story_name, data.next_story.avg_tag]
                .filter(Boolean)
                .join(' · ')}
            </strong>
          </Link>
        ) : (
          <span />
        )}
      </footer>
    </div>
  )
}
