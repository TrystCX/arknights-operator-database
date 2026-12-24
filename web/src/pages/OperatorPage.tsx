import '@fontsource/oswald/latin-700.css'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams, type Location } from 'react-router-dom'
import { api, avatarUrl, illustUrl } from '../api/client'
import type { IllustFocus, OperatorDetail, OperatorStoryGroup, SkinItem, VoiceLine } from '../api/types'
import { ClassIcon } from '../components/ClassIcon'
import { CombatPanel } from '../components/CombatPanel'
import { ExamBars } from '../components/ExamBars'
import { IllustLightbox } from '../components/IllustLightbox'
import { OperatorVoicesPanel } from '../components/OperatorVoicesPanel'
import { HeroCalibratorSvg } from '../components/RhineMotion'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useSlidingIndicator } from '../hooks/useSlidingIndicator'
import { loadLastSearch } from '../state/filters'

type TabKey = 'overview' | 'combat' | 'skins' | 'story' | 'voices' | 'archive'

const TABS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: '概览与体检' },
  { key: 'combat', label: '战斗与模组' },
  { key: 'skins', label: '时装资料' },
  { key: 'story', label: '全剧情登场' },
  { key: 'voices', label: '配音与台词' },
  { key: 'archive', label: '档案原文' },
]

const STORY_TYPE_LABEL: Record<string, string> = {
  main: '主线',
  ss: 'SideStory',
  mini: '故事集',
  memory: '干员密录',
}

const VALID_TABS = new Set<TabKey>(['overview', 'combat', 'skins', 'story', 'voices', 'archive'])

export function OperatorPage({ isModal = false }: { isModal?: boolean }) {
  const { charId = '' } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const backgroundLocation = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation
  const urlTabRaw = searchParams.get('tab') as TabKey | null
  const initialTab: TabKey = urlTabRaw && VALID_TABS.has(urlTabRaw) ? urlTabRaw : 'overview'
  const highlightVoiceId = searchParams.get('voice') ?? ''
  const highlightVoiceTitle = searchParams.get('voice_title') ?? ''
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const tabsRef = useRef<HTMLElement | null>(null)
  const backdropRef = useRef<HTMLDivElement | null>(null)
  const heroImgRef = useRef<HTMLImageElement | null>(null)
  const [op, setOp] = useState<OperatorDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<TabKey>(initialTab)
  const tabIndicatorStyle = useSlidingIndicator(tabsRef, `${op?.char_id ?? ''}:${tab}`, { insetX: 12 })
  const [voices, setVoices] = useState<VoiceLine[] | null>(null)
  const [voiceLoading, setVoiceLoading] = useState(false)
  const [allStories, setAllStories] = useState<OperatorStoryGroup[] | null>(null)
  const [storyLoading, setStoryLoading] = useState(false)
  const [activePortraitId, setActivePortraitId] = useState<string>('')
  const [illustLoading, setIllustLoading] = useState(false)
  const [backdropSize, setBackdropSize] = useState({ width: 0, height: 0 })
  const [imgNatural, setImgNatural] = useState<{ pid: string; width: number; height: number } | null>(null)
  const [lightboxOpen, setLightboxOpen] = useState(false)

  const closeModal = () => navigate(-1)

  useDocumentTitle(op ? `${op.code_name} · 干员档案` : '干员档案')
  useBodyScrollLock(isModal || lightboxOpen)

  useEffect(() => {
    let alive = true
    setOp(null)
    setError(null)
    setVoices(null)
    setAllStories(null)
    setActivePortraitId('')
    setImgNatural(null)
    setLightboxOpen(false)
    const nextUrlTab = new URLSearchParams(location.search).get('tab') as TabKey | null
    setTab(nextUrlTab && VALID_TABS.has(nextUrlTab) ? nextUrlTab : 'overview')
    sheetRef.current?.scrollTo({ top: 0 })
    api
      .operator(charId)
      .then((data) => {
        if (!alive) return
        setOp(data)
        const e2 = data.default_illusts?.find((x) => x.label === '精英二立绘')
        const first = e2 || data.default_illusts?.[0] || data.skins?.[0]
        if (first?.portrait_id) {
          setActivePortraitId(first.portrait_id)
          setIllustLoading(true)
        }
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : '加载干员详情失败')
      })
    return () => {
      alive = false
    }
  }, [charId])

  useEffect(() => {
    if (!isModal || lightboxOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        navigate(-1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightboxOpen, isModal, navigate])

  const galleryItems = useMemo(() => {
    if (!op) return []
    const defs = (op.default_illusts ?? []).map((d) => ({
      key: d.skin_id || d.portrait_id,
      label: d.label,
      portrait_id: d.portrait_id,
      illustrators: d.illustrators ?? [],
      focus: d.focus ?? null,
      skin: null as SkinItem | null,
    }))
    const sks = (op.skins ?? []).map((s) => ({
      key: s.skin_id,
      label: s.skin_name,
      portrait_id: s.portrait_id,
      illustrators: s.illustrators ?? [],
      focus: s.focus ?? null,
      skin: s,
    }))
    return [...defs, ...sks]
  }, [op])

  const activeGalleryItem = useMemo(
    () => galleryItems.find((x) => x.portrait_id === activePortraitId) ?? galleryItems[0] ?? null,
    [galleryItems, activePortraitId],
  )

  const hasGallery = galleryItems.length > 0
  const activePid = activeGalleryItem?.portrait_id ?? ''
  const activeIllustSrc = illustUrl(activePid)

  // 兼容浏览器缓存直命中时未触发 onLoad，避免展台卡在加载态
  useEffect(() => {
    if (!activePid || !activeIllustSrc) return
    const img = heroImgRef.current
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      setImgNatural((prev) =>
        prev && prev.pid === activePid && prev.width === img.naturalWidth && prev.height === img.naturalHeight
          ? prev
          : { pid: activePid, width: img.naturalWidth, height: img.naturalHeight },
      )
      setIllustLoading(false)
    }
  }, [activePid, activeIllustSrc])

  useEffect(() => {
    const el = backdropRef.current
    if (!el) return
    const update = () => {
      const rect = el.getBoundingClientRect()
      setBackdropSize((prev) =>
        Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.height - rect.height) < 1
          ? prev
          : { width: rect.width, height: rect.height },
      )
    }
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [op?.char_id, hasGallery])

  const selectPortrait = (pid: string) => {
    if (!pid || pid === activePortraitId) return
    setIllustLoading(true)
    setActivePortraitId(pid)
    setImgNatural(null)
  }

  const openLightbox = (pid?: string) => {
    if (pid && pid !== activePortraitId) {
      selectPortrait(pid)
    }
    if (pid || activeIllustSrc) {
      setLightboxOpen(true)
    }
  }

  // URL ?tab= 变化时同步当前 Tab（例如从搜索页直接跳转到 ?tab=voices）
  useEffect(() => {
    if (urlTabRaw && VALID_TABS.has(urlTabRaw)) {
      setTab(urlTabRaw)
    }
  }, [urlTabRaw])

  const switchTab = (next: TabKey) => {
    setTab(next)
    const nextParams = new URLSearchParams(searchParams)
    if (next === 'overview') nextParams.delete('tab')
    else nextParams.set('tab', next)
    if (next !== 'voices') {
      nextParams.delete('voice')
      nextParams.delete('voice_title')
    }
    setSearchParams(nextParams, { replace: true, state: location.state })
  }

  useEffect(() => {
    if (tab !== 'voices' || !op || voices !== null) return
    let alive = true
    setVoiceLoading(true)
    api
      .voices(op.char_id)
      .then((list) => {
        if (alive) setVoices(list)
      })
      .catch(() => {
        if (alive) setVoices([])
      })
      .finally(() => {
        if (alive) setVoiceLoading(false)
      })
    return () => {
      alive = false
    }
  }, [tab, op, voices])

  useEffect(() => {
    if (tab !== 'story' || !op || allStories !== null) return
    let alive = true
    setStoryLoading(true)
    api
      .operatorStories(op.char_id)
      .then((list) => {
        if (alive) setAllStories(list)
      })
      .catch(() => {
        if (alive) setAllStories([])
      })
      .finally(() => {
        if (alive) setStoryLoading(false)
      })
    return () => {
      alive = false
    }
  }, [tab, op, allStories])

  const backTo = `/${loadLastSearch()}`

  const wrapShell = (content: ReactNode) => {
    if (!isModal) return content
    return (
      <div className="detail-modal-backdrop" onClick={closeModal} role="presentation">
        <div
          className="detail-modal-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={op ? `${op.code_name} 干员档案` : '干员档案'}
          onClick={(e) => e.stopPropagation()}
        >
          <div ref={sheetRef} className="detail-modal-scroll">
            {content}
          </div>
        </div>
      </div>
    )
  }

  const topNavBar = isModal ? (
    <div className="detail-modal-topbar">
      <button type="button" className="back-link" onClick={closeModal}>
        ← 返回干员检索台
      </button>
      <span className="rhine-kicker mono">HR // ARCHIVE CHANNEL</span>
      <button type="button" className="detail-modal-close" aria-label="关闭干员详情弹窗" onClick={closeModal}>
        关闭 ×
      </button>
    </div>
  ) : (
    <Link to={backTo} className="back-link">
      ← 返回干员检索台
    </Link>
  )

  if (error) {
    return wrapShell(
      <div className="detail-page">
        {topNavBar}
        <div className="error-box" role="alert">
          {error}
        </div>
      </div>,
    )
  }

  if (!op) {
    return wrapShell(
      <div className="detail-page">
        {isModal && topNavBar}
        <div className="empty-box">正在载入干员档案…</div>
      </div>,
    )
  }

  const src = avatarUrl(op.avatar_path)
  const rarityColor = `var(--rarity-${op.rarity_num})`
  const isWideArt = Boolean(activeGalleryItem?.skin || activeGalleryItem?.label === '精英二立绘')
  const illustModeClass = isWideArt ? 'is-focus-wide' : 'is-focus-std'

  const activeFocus: IllustFocus | null = activeGalleryItem?.focus ?? null
  const heroArtStyle: CSSProperties | undefined = (() => {
    if (!activeFocus || !imgNatural || imgNatural.pid !== activePid) return undefined
    if (backdropSize.width <= 0 || backdropSize.height <= 0) return undefined
    if (imgNatural.width <= 0 || imgNatural.height <= 0) return undefined
    const portraitPxW = activeFocus.w * imgNatural.width
    const portraitPxH = activeFocus.h * imgNatural.height
    if (portraitPxW <= 1 || portraitPxH <= 1) return undefined

    const isCompact = backdropSize.height <= 340
    const cy0 = activeFocus.cy0 ?? 0
    const cy1 = activeFocus.cy1 ?? 1
    const contentH = Math.max(0.05, cy1 - cy0)
    const relY = (activeFocus.y - cy0) / contentH
    const hasTopBg = relY >= 0.04
    const targetCx = isCompact ? 0.5 : 0.46
    const targetTop = hasTopBg ? 0.05 : 0.02
    const targetH = isCompact ? (hasTopBg ? 0.44 : 0.4) : hasTopBg ? 0.36 : 0.33

    let scale = (targetH * backdropSize.height) / portraitPxH
    const maxScaleByWidth = (backdropSize.width * 0.42) / portraitPxW
    if (scale > maxScaleByWidth) scale = maxScaleByWidth
    const minScale = (0.26 * backdropSize.height) / portraitPxH
    const maxScaleByClarity = 1.0
    scale = Math.max(minScale, Math.min(scale, maxScaleByClarity))

    // 无顶背景的纯人物竖图：若当前缩放刚好只切掉极少脚部，温和收齐至完整贴合展台高度
    if (!hasTopBg) {
      const padV = isCompact ? 12 : 16
      const contentPxH = contentH * imgNatural.height
      const fitScale = (backdropSize.height - padV) / contentPxH
      if (fitScale > 0 && scale > fitScale && scale <= fitScale * 1.18) {
        scale = Math.max(minScale, Math.min(fitScale, maxScaleByClarity))
      }
    }

    const dispW = imgNatural.width * scale
    const dispH = imgNatural.height * scale
    const anchorCenterX = (activeFocus.x + activeFocus.w / 2) * dispW
    const anchorTopY = activeFocus.y * dispH
    const left = targetCx * backdropSize.width - anchorCenterX
    let top = targetTop * backdropSize.height - anchorTopY
    if (!hasTopBg) {
      const minTop = (isCompact ? 6 : 8) - cy0 * dispH
      if (top < minTop) top = minTop
    }

    return {
      width: `${dispW}px`,
      height: `${dispH}px`,
      transform: `translate3d(${left}px, ${top}px, 0)`,
    }
  })()
  const useExactFocus = Boolean(heroArtStyle)

  return wrapShell(
    <div className="detail-page">
      {topNavBar}

      <header className={`detail-hero${hasGallery ? ' hero-immersive' : ''}`}>
        <HeroCalibratorSvg key={op.char_id} />
        {op.appellation && (
          <div className="hero-ghost-name" aria-hidden="true">
            {op.appellation.toUpperCase()}
          </div>
        )}

        {hasGallery && (
          <>
            <div
              ref={backdropRef}
              className="hero-art-backdrop"
              role="button"
              tabIndex={0}
              title="点击图片全屏欣赏高清原图"
              onClick={() => openLightbox()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  openLightbox()
                }
              }}
            >
              {illustLoading && <div className="hero-illust-loading">正在加载原图…</div>}
              {activeIllustSrc && (
                <img
                  ref={heroImgRef}
                  key={activeIllustSrc}
                  src={activeIllustSrc}
                  alt={`${op.code_name} - ${activeGalleryItem?.label ?? ''}`}
                  className={`${useExactFocus ? 'is-focused-exact' : illustModeClass}${illustLoading ? ' is-loading' : ' is-ready'}`}
                  style={heroArtStyle}
                  onLoad={(e) => {
                    const img = e.currentTarget
                    if (activePid && img.naturalWidth > 0 && img.naturalHeight > 0) {
                      setImgNatural({ pid: activePid, width: img.naturalWidth, height: img.naturalHeight })
                    }
                    setIllustLoading(false)
                  }}
                  onError={() => setIllustLoading(false)}
                />
              )}
            </div>

            <div className="hero-scrim" aria-hidden="true" />
          </>
        )}

        {!hasGallery && (
          <div className="hero-avatar-frame">
            {src ? (
              <img src={src} alt={op.code_name} width={148} height={148} />
            ) : (
              <div className="op-avatar-fallback">{op.code_name.slice(0, 2)}</div>
            )}
          </div>
        )}

        <div className="hero-foreground">
          <div className="hero-info">
            <div className="rhine-kicker mono">HR // SPECIMEN · {op.char_id.toUpperCase()}</div>
            {op.appellation && <div className="hero-en">{op.appellation}</div>}
            <div key={op.char_id} className="hero-title-row">
              <h1 className="hero-name">{op.code_name}</h1>
              <span className="hero-stars" style={{ color: rarityColor }}>
                {'★'.repeat(op.rarity_num)}
              </span>
            </div>

            <div className="hero-meta-grid">
              <span className="hero-meta-prof">
                职业
                <strong className="hero-prof-val">
                  <ClassIcon profession={op.profession} size={16} />
                  <span>
                    {op.profession} / {op.sub_profession}
                  </span>
                </strong>
              </span>
              <span>
                部署位<strong>{op.position}</strong>
              </span>
              <span>
                阵营<strong>{op.faction}</strong>
              </span>
              <span>
                实装<strong className="num">{op.cn_release_date ?? '未知'}</strong>
              </span>
              <span>
                画师<strong>{op.illustrator}</strong>
              </span>
            </div>
          </div>

          <div className="hero-tags">
            {op.acq_tier2_list.map((t) => (
              <span className="mini-badge" key={t}>
                {t}
              </span>
            ))}
            {op.main_story_appeared && <span className="mini-badge main-story">主线正式登场</span>}
            {op.garrison_appeared && <span className="mini-badge garrison">卫戍协议</span>}
            {op.is_limited && (
              <span className="mini-badge limited">{op.limited_series || '限定'}</span>
            )}
            {op.is_limited_companion && (
              <span className="mini-badge companion">
                {op.limited_series ? `${op.limited_series}陪跑` : '限定陪跑'}
              </span>
            )}
            {op.is_collab && <span className="mini-badge collab">联动</span>}
            {op.tags.map((tag) => (
              <span className="mini-badge" key={tag}>
                {tag}
              </span>
            ))}
          </div>

          {op.related.length > 0 && (
            <div className="related-strip">
              <span>关联形态 / 异格：</span>
              {op.related.map((r) => (
                <Link
                  key={r.char_id}
                  to={`/operator/${encodeURIComponent(r.char_id)}`}
                  state={isModal && backgroundLocation ? { backgroundLocation } : undefined}
                  replace={isModal}
                  className="related-link"
                >
                  {r.avatar_path && <img src={`/${r.avatar_path}`} alt="" width={22} height={22} />}
                  <span>
                    {r.code_name}（{r.profession}）
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>

        {hasGallery && (
          <div className="hero-switcher-dock">
            <div className="hero-illust-tabs" role="group" aria-label="切换立绘与时装">
              {galleryItems.map((item) => {
                const isActive = item.portrait_id === activeGalleryItem?.portrait_id
                return (
                  <button
                    key={item.key}
                    type="button"
                    className={`illust-tab-btn${isActive ? ' active' : ''}${item.skin ? ' is-skin' : ''}`}
                    onClick={() => selectPortrait(item.portrait_id)}
                  >
                    {item.label}
                  </button>
                )
              })}
            </div>

            {activeGalleryItem && (
              <div className="hero-skin-caption">
                {activeGalleryItem.skin ? (
                  <>
                    <span className="skin-brand-pill">{activeGalleryItem.skin.brand_name}</span>
                    <span>{activeGalleryItem.skin.obtain_approach || activeGalleryItem.skin.group_name}</span>
                    {activeGalleryItem.skin.illustrators.length > 0 && (
                      <span>画师：{activeGalleryItem.skin.illustrators.join(' / ')}</span>
                    )}
                  </>
                ) : (
                  <>
                    <span className="skin-brand-pill is-default">默认立绘</span>
                    <span>{activeGalleryItem.label}</span>
                    <span>
                      画师：
                      {(activeGalleryItem.illustrators.length
                        ? activeGalleryItem.illustrators.join(' / ')
                        : op.illustrator) || '未知'}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </header>

      <nav ref={tabsRef} className="tabs-bar" role="tablist" aria-label="干员详情分类">
        {TABS.map((t) => {
          const isActive = tab === t.key
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`tab-btn${isActive ? ' active' : ''}`}
              onClick={() => switchTab(t.key)}
            >
              <span>
                {t.label}
                {t.key === 'combat' && op.modules.length > 0 ? ` (${op.modules.length})` : ''}
                {t.key === 'voices' ? ` (${op.voice_count})` : ''}
                {t.key === 'skins' ? ` (${op.skin_count})` : ''}
              </span>
            </button>
          )
        })}
        <span className="tab-active-bar" style={tabIndicatorStyle} aria-hidden="true" />
      </nav>

      {tab === 'overview' && (
        <div className="detail-grid-2">
          <section className="panel-box">
            <h2>基础履历</h2>
            <dl className="kv-list">
              <dt>性别</dt>
              <dd>{op.gender}</dd>
              <dt>种族</dt>
              <dd>{op.race}</dd>
              <dt>出身地</dt>
              <dd>{op.birthplace}</dd>
              <dt>身高</dt>
              <dd>{op.height_raw}</dd>
              <dt>生日</dt>
              <dd className="num">{op.birthday}</dd>
              <dt>战斗经验</dt>
              <dd>{op.combat_experience}</dd>
              <dt>矿石病</dt>
              <dd>{op.is_infected}</dd>
              <dt>获取分类</dt>
              <dd>{op.acq_tier1}</dd>
              <dt>首发途径</dt>
              <dd>{op.initial_release_source}</dd>
              <dt>实装活动</dt>
              <dd>
                {op.release_activity_type}
                {op.release_activity_name ? ` · ${op.release_activity_name}` : ''}
              </dd>
              <dt>剧情登场</dt>
              <dd>{op.story_types?.length ? op.story_types.join(' / ') : '暂无记录'}</dd>
              <dt>卫戍协议</dt>
              <dd>{op.garrison_phases?.length ? op.garrison_phases.join(' / ') : '未在固定池登场'}</dd>
              <dt>拥有时装</dt>
              <dd>
                {op.skin_count > 0
                  ? `${op.skin_count} 套（${op.skin_brands.join(' / ')}）`
                  : '暂无时装'}
              </dd>
            </dl>
          </section>

          <section className="panel-box">
            <h2>综合体检测试</h2>
            <ExamBars op={op} />
          </section>
        </div>
      )}

      {tab === 'combat' && <CombatPanel key={op.char_id} op={op} />}

      {tab === 'story' && (
        <div className="stack-list">
          <section className="panel-box">
            <h2>主线正式登场章节（严格口径：同剧本立绘与对话双命中，本体与异格共享）</h2>
            {op.story_appearances.length === 0 ? (
              <p className="panel-muted-msg">
                该角色尚未在主线正篇剧情中有正式立绘与台词登场记录。
              </p>
            ) : (
              <div className="facet-chips facet-chips--tight">
                {op.story_appearances.map((st) => (
                  <span className="mini-badge main-story" key={`${st.story_type}-${st.chapter_id}`}>
                    {st.chapter_name}（{st.stage_count} 场）
                  </span>
                ))}
              </div>
            )}
          </section>

          <section className="panel-box">
            <h2>全剧情登场目录（主线 / SideStory / 故事集 / 干员密录，点击直达阅读器）</h2>
            {storyLoading && <p className="panel-muted-msg">正在载入全剧情登场记录…</p>}
            {!storyLoading && allStories && allStories.length === 0 && (
              <p className="panel-muted-msg">暂未在剧情库中检索到该角色的对话记录。</p>
            )}
            {!storyLoading && allStories && allStories.length > 0 && (
              <div className="stack-list">
                {allStories.map((g) => (
                  <div className="item-block" key={g.group_id}>
                    <div className="item-head">
                      <div className="item-title-row">
                        <span className={`tl-type-tag type-${g.entry_type === 'memory' ? 'mini' : g.entry_type}`}>
                          {STORY_TYPE_LABEL[g.entry_type] ?? g.entry_type}
                        </span>
                        <span className="item-title">{g.group_name}</span>
                      </div>
                      <span className="item-meta num">
                        {g.stories.length} 场 · 共 {g.total_lines} 句台词
                      </span>
                    </div>
                    <div className="story-stage-pills">
                      {g.stories.map((st) => {
                        const personId = op.alter_base_char_id || op.canonical_operator_id
                        return (
                          <Link
                            key={st.story_id}
                            to={`/story/${st.story_id}?person=${encodeURIComponent(personId)}`}
                            className="chip"
                            title={`阅读并高亮「${op.code_name}」在本场的全部对话`}
                          >
                            <span>{[st.story_code, st.story_name, st.avg_tag].filter(Boolean).join(' · ')}</span>
                            <span className="chip-count">{st.line_count}句</span>
                          </Link>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'voices' && (
        <OperatorVoicesPanel
          op={op}
          voices={voices}
          loading={voiceLoading}
          highlightVoiceId={highlightVoiceId}
          highlightVoiceTitle={highlightVoiceTitle}
        />
      )}

      {tab === 'skins' && (
        <div className="stack-list">
          {op.skins.length === 0 ? (
            <section className="panel-box">
              <h2>时装资料</h2>
              <p className="panel-muted-msg">
                该干员暂未实装换装皮肤，可在页面顶部立绘展台查看默认立绘。
              </p>
            </section>
          ) : (
            <div className="skins-grid">
              {op.skins.map((sk) => {
                const isSelected = activeGalleryItem?.portrait_id === sk.portrait_id
                const skUrl = illustUrl(sk.portrait_id)
                return (
                  <article key={sk.skin_id} className={`skin-card${isSelected ? ' is-selected' : ''}`}>
                    <div className="skin-card-head">
                      <div>
                        <span className="skin-brand-pill">{sk.brand_name}</span>
                        {sk.group_name && <span className="skin-group-tag">{sk.group_name}</span>}
                      </div>
                      <button
                        type="button"
                        className="btn-ghost"
                        onClick={() => {
                          selectPortrait(sk.portrait_id)
                          if (sheetRef.current) {
                            sheetRef.current.scrollTo({ top: 0, behavior: 'smooth' })
                          } else {
                            window.scrollTo({ top: 0, behavior: 'smooth' })
                          }
                        }}
                      >
                        {isSelected ? '正在展台预览' : '在展台预览'}
                      </button>
                    </div>
                    <h3 className="skin-card-title">{sk.skin_name}</h3>
                    <div className="skin-card-meta">
                      <span>画师：{sk.illustrators.join(' / ') || '未知'}</span>
                      <span>获取：{sk.obtain_approach || '商店/活动'}</span>
                    </div>
                    {sk.description && <p className="item-body">{sk.description}</p>}
                    {sk.dialog && <p className="skin-dialog">「{sk.dialog}」</p>}
                    {skUrl && (
                      <button
                        type="button"
                        className="skin-preview-link"
                        onClick={() => openLightbox(sk.portrait_id)}
                      >
                        查看大图立绘 ↗
                      </button>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}

      {tab === 'archive' && (
        <div className="stack-list">
          {op.profile_stories.map((st, idx) => (
            <section className="panel-box" key={`${st.title}-${idx}`}>
              <h2>{st.title}</h2>
              <p className="item-body">{st.text}</p>
            </section>
          ))}
        </div>
      )}

      <IllustLightbox
        open={lightboxOpen && Boolean(activeIllustSrc)}
        codeName={op.code_name}
        defaultIllustrator={op.illustrator || '未知'}
        items={galleryItems}
        activePortraitId={activePid}
        onSelectPortrait={selectPortrait}
        onClose={() => setLightboxOpen(false)}
      />
    </div>,
  )
}
