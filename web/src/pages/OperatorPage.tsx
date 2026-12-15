import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, type Location } from 'react-router-dom'
import { api, avatarUrl, illustUrl } from '../api/client'
import type { OperatorDetail, OperatorStoryGroup, SkinItem, VoiceLine } from '../api/types'
import { ClassIcon } from '../components/ClassIcon'
import { ExamBars } from '../components/ExamBars'
import { useBodyScrollLock } from '../hooks/useBodyScrollLock'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useScrambleText } from '../hooks/useScrambleText'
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

const CV_LANG_LABEL: Record<string, string> = {
  CN_MANDARIN: '中文普通话',
  JP: '日语',
  EN: '英语',
  KR: '韩语',
  CN_TOPOLECT: '中文方言',
  ITA: '意大利语',
  GER: '德语',
  RUS: '俄语',
  FRE: '法语',
}

export function OperatorPage({ isModal = false }: { isModal?: boolean }) {
  const { charId = '' } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const backgroundLocation = (location.state as { backgroundLocation?: Location } | null)?.backgroundLocation
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const [op, setOp] = useState<OperatorDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<TabKey>('overview')
  const [voices, setVoices] = useState<VoiceLine[] | null>(null)
  const [voiceLoading, setVoiceLoading] = useState(false)
  const [allStories, setAllStories] = useState<OperatorStoryGroup[] | null>(null)
  const [storyLoading, setStoryLoading] = useState(false)
  const [activePortraitId, setActivePortraitId] = useState<string>('')
  const [illustLoading, setIllustLoading] = useState(false)
  const [lightboxOpen, setLightboxOpen] = useState(false)
  const [lbZoom, setLbZoom] = useState(1)
  const [lbOffset, setLbOffset] = useState({ x: 0, y: 0 })
  const [lbDrag, setLbDrag] = useState<{ startX: number; startY: number; origX: number; origY: number } | null>(null)

  const closeModal = () => navigate(-1)

  useDocumentTitle(op ? `${op.code_name} · 干员档案` : '干员档案')
  useBodyScrollLock(isModal || lightboxOpen)
  const decodedCharId = useScrambleText(op ? op.char_id.toUpperCase() : '')

  useEffect(() => {
    let alive = true
    setOp(null)
    setError(null)
    setVoices(null)
    setAllStories(null)
    setActivePortraitId('')
    setLightboxOpen(false)
    setLbZoom(1)
    setLbOffset({ x: 0, y: 0 })
    setTab('overview')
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
    if (!lightboxOpen && !isModal) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (lightboxOpen) {
        setLightboxOpen(false)
      } else if (isModal) {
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
      skin: null as SkinItem | null,
    }))
    const sks = (op.skins ?? []).map((s) => ({
      key: s.skin_id,
      label: s.skin_name,
      portrait_id: s.portrait_id,
      illustrators: s.illustrators ?? [],
      skin: s,
    }))
    return [...defs, ...sks]
  }, [op])

  const activeGalleryItem = useMemo(
    () => galleryItems.find((x) => x.portrait_id === activePortraitId) ?? galleryItems[0] ?? null,
    [galleryItems, activePortraitId],
  )

  const selectPortrait = (pid: string) => {
    if (!pid || pid === activePortraitId) return
    setIllustLoading(true)
    setActivePortraitId(pid)
    setLbZoom(1)
    setLbOffset({ x: 0, y: 0 })
  }

  const openLightbox = () => {
    if (!activeIllustSrc) return
    setLbZoom(1)
    setLbOffset({ x: 0, y: 0 })
    setLightboxOpen(true)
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
          ref={sheetRef}
          className="detail-modal-sheet"
          role="dialog"
          aria-modal="true"
          aria-label={op ? `${op.code_name} 干员档案` : '干员档案'}
          onClick={(e) => e.stopPropagation()}
        >
          {content}
        </div>
      </div>
    )
  }

  const topNavBar = isModal ? (
    <div className="detail-modal-topbar">
      <button type="button" className="back-link" onClick={closeModal}>
        ← 返回干员检索台
      </button>
      <span className="rhine-kicker mono rhine-auth-reveal">HR // ARCHIVE CHANNEL</span>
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
  const activeIllustSrc = illustUrl(activeGalleryItem?.portrait_id)
  const rarityColor = `var(--rarity-${op.rarity_num})`
  const hasGallery = galleryItems.length > 0
  const isWideArt = Boolean(activeGalleryItem?.skin || activeGalleryItem?.label === '精英二立绘')
  const illustModeClass = isWideArt ? 'is-focus-wide' : 'is-focus-std'

  return wrapShell(
    <div className="detail-page">
      {topNavBar}

      <header className={`detail-hero rl-reticle${hasGallery ? ' hero-immersive' : ''}`}>
        <svg className="hero-datum-svg" viewBox="0 0 260 44" fill="none" aria-hidden="true">
          <path className="rl-datum-draw" pathLength="1" d="M2 38 L34 8 H258" stroke="currentColor" strokeWidth="1" />
          <circle cx="34" cy="8" r="2.5" fill="currentColor" />
        </svg>
        {op.appellation && (
          <div className="hero-ghost-name" aria-hidden="true">
            {op.appellation.toUpperCase()}
          </div>
        )}

        {hasGallery && (
          <>
            <div
              className="hero-art-backdrop"
              role="button"
              tabIndex={0}
              title="点击图片全屏欣赏高清全景"
              onClick={openLightbox}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  openLightbox()
                }
              }}
            >
              {illustLoading && <div className="hero-illust-loading">正在缓存立绘…</div>}
              {activeIllustSrc && (
                <img
                  key={activeIllustSrc}
                  src={activeIllustSrc}
                  alt={`${op.code_name} - ${activeGalleryItem?.label ?? ''}`}
                  className={`${illustModeClass}${illustLoading ? ' is-loading' : ' is-ready'}`}
                  onLoad={() => setIllustLoading(false)}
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
            <div className="rhine-kicker mono">HR // SPECIMEN · {decodedCharId}</div>
            {op.appellation && <div className="hero-en">{op.appellation}</div>}
            <div key={op.char_id} className="hero-title-row rl-redaction-wrap is-revealing">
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

      <nav className="tabs-bar" role="tablist" aria-label="干员详情分类">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={`tab-btn${tab === t.key ? ' active' : ''}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {t.key === 'voices' ? ` (${op.voice_count})` : ''}
            {t.key === 'skins' ? ` (${op.skin_count})` : ''}
          </button>
        ))}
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

      {tab === 'combat' && (
        <div>
          <div className="stat-strip">
            <div className="stat-cell">
              <div className="stat-label">满级满潜生命</div>
              <div className="stat-value">{op.max_hp}</div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">满级满潜攻击</div>
              <div className="stat-value">{op.max_atk}</div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">满级满潜防御</div>
              <div className="stat-value">{op.max_def}</div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">法术抗性</div>
              <div className="stat-value">{op.max_res}</div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">满潜费用</div>
              <div className="stat-value">{op.max_pot_dp_cost}</div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">常态阻挡</div>
              <div className="stat-value">{op.max_pot_block}</div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">攻击间隔</div>
              <div className="stat-value">{op.base_attack_time}s</div>
            </div>
            <div className="stat-cell">
              <div className="stat-label">再部署时间</div>
              <div className="stat-value">{op.respawn_time}s</div>
            </div>
          </div>

          <div className="combat-mech-strip">
            <div className="combat-mech-item">
              <span className="combat-mech-label">输出伤害</span>
              <div className="combat-mech-pills">
                {(op.damage_types ?? []).map((d) => (
                  <span className="mini-badge" key={d}>
                    {d}
                  </span>
                ))}
              </div>
            </div>
            <div className="combat-mech-item">
              <span className="combat-mech-label">对空能力</span>
              <span
                className={`mini-badge${
                  op.anti_air_type === '常态对空索敌'
                    ? ' main-story'
                    : op.anti_air_type === '条件对空索敌' || op.anti_air_type === '仅对空造成伤害（非直接索敌）'
                      ? ' limited'
                      : ''
                }`}
              >
                {op.anti_air_type || '无法对空'}
              </span>
            </div>
            <span className="combat-mech-note">规则自动提取 · 持续校对中</span>
          </div>

          <div className="stack-list">
            <section className="panel-box">
              <h2>分支特性与天赋</h2>
              <div className="stack-list">
                <div className="item-block">
                  <div className="item-head">
                    <span className="item-title">职业分支特性（{op.sub_profession}）</span>
                  </div>
                  <p className="item-body">{op.trait_text || '无'}</p>
                </div>
                {op.talents.map((t, idx) => (
                  <div className="item-block" key={`${t.name}-${idx}`}>
                    <div className="item-head">
                      <span className="item-title">{t.name || `天赋 ${idx + 1}`}</span>
                    </div>
                    <p className="item-body">{t.description}</p>
                  </div>
                ))}
              </div>
            </section>

            {op.skills.length > 0 && (
              <section className="panel-box">
                <h2>技能（满级数值）</h2>
                <div className="stack-list">
                  {op.skills.map((sk) => (
                    <div className="item-block" key={sk.skill_id}>
                      <div className="item-head">
                        <span className="item-title">
                          技能 {sk.slot}：{sk.name}
                        </span>
                        <span className="item-meta num">
                          初始技力 {sk.init_sp} / 消耗 {sk.sp_cost}
                          {sk.duration > 0 ? ` / 持续 ${sk.duration}s` : ''}
                        </span>
                      </div>
                      <p className="item-body">{sk.description}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {op.modules.length > 0 && (
              <section className="panel-box">
                <h2>专属模组</h2>
                <div className="stack-list">
                  {op.modules.map((m) => (
                    <div className="item-block" key={m.equip_id}>
                      <div className="item-head">
                        <span className="item-title">{m.name}</span>
                        <span className="item-meta num">{m.type_name}</span>
                      </div>
                      <p className="item-body">{m.description}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      )}

      {tab === 'story' && (
        <div className="stack-list">
          <section className="panel-box">
            <h2>主线正式登场章节（严格口径：同剧本立绘与对话双命中，本体与异格共享）</h2>
            {op.story_appearances.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
                该角色尚未在主线正篇剧情中有正式立绘与台词登场记录。
              </p>
            ) : (
              <div className="facet-chips" style={{ marginTop: 4 }}>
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
            {storyLoading && <p style={{ color: 'var(--text-secondary)' }}>正在载入全剧情登场记录…</p>}
            {!storyLoading && allStories && allStories.length === 0 && (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>暂未在剧情库中检索到该角色的对话记录。</p>
            )}
            {!storyLoading && allStories && allStories.length > 0 && (
              <div className="stack-list">
                {allStories.map((g) => (
                  <div className="item-block" key={g.group_id}>
                    <div className="item-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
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
        <div className="stack-list">
          <section className="panel-box">
            <h2>各语种配音演员</h2>
            {Object.keys(op.cv).length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>暂无配音数据。</p>
            ) : (
              <dl className="kv-list">
                {Object.entries(op.cv).map(([lang, names]) => (
                  <div key={lang} style={{ display: 'contents' }}>
                    <dt>{CV_LANG_LABEL[lang] ?? lang}</dt>
                    <dd>{names.join(' / ')}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>

          <section className="panel-box">
            <h2>语音台词</h2>
            {voiceLoading && <p style={{ color: 'var(--text-secondary)' }}>正在载入台词…</p>}
            {!voiceLoading && voices && (
              <div className="stack-list">
                {voices.map((v) => (
                  <div className="item-block" key={v.voice_id}>
                    <div className="item-head">
                      <span className="item-title">{v.voice_title}</span>
                    </div>
                    <p className="item-body">{v.voice_text}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === 'skins' && (
        <div className="stack-list">
          {op.skins.length === 0 ? (
            <section className="panel-box">
              <h2>时装资料</h2>
              <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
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
                        onClick={() => {
                          selectPortrait(sk.portrait_id)
                          setLightboxOpen(true)
                        }}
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

      {lightboxOpen && activeIllustSrc && (
        <div
          className="illust-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={`${op.code_name} 立绘全屏预览`}
          onClick={() => setLightboxOpen(false)}
        >
          <div className="illust-lightbox-inner" onClick={(e) => e.stopPropagation()}>
            <div className="illust-lightbox-bar">
              <span>
                <strong>{op.code_name}</strong> · {activeGalleryItem?.label}
                {activeGalleryItem?.skin ? `（${activeGalleryItem.skin.brand_name}）` : ''}
              </span>
              <div className="illust-lightbox-controls">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setLbZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                >
                  缩小 -
                </button>
                <span className="num" style={{ minWidth: 48, textAlign: 'center', fontSize: 13 }}>
                  {Math.round(lbZoom * 100)}%
                </span>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setLbZoom((z) => Math.min(3.5, Number((z + 0.25).toFixed(2))))}
                >
                  放大 +
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => {
                    setLbZoom(1)
                    setLbOffset({ x: 0, y: 0 })
                  }}
                >
                  重置
                </button>
                <button type="button" className="btn-ghost" onClick={() => setLightboxOpen(false)}>
                  关闭 (Esc)
                </button>
              </div>
            </div>

            <div
              className={`illust-lightbox-viewport${lbDrag ? ' is-dragging' : ''}`}
              onWheel={(e) => {
                e.preventDefault()
                const delta = e.deltaY < 0 ? 0.15 : -0.15
                setLbZoom((z) => Math.min(3.5, Math.max(0.5, Number((z + delta).toFixed(2)))))
              }}
              onMouseDown={(e) => {
                e.preventDefault()
                setLbDrag({ startX: e.clientX, startY: e.clientY, origX: lbOffset.x, origY: lbOffset.y })
              }}
              onMouseMove={(e) => {
                if (!lbDrag) return
                setLbOffset({
                  x: lbDrag.origX + (e.clientX - lbDrag.startX),
                  y: lbDrag.origY + (e.clientY - lbDrag.startY),
                })
              }}
              onMouseUp={() => setLbDrag(null)}
              onMouseLeave={() => setLbDrag(null)}
              onDoubleClick={() => {
                if (lbZoom > 1.1) {
                  setLbZoom(1)
                  setLbOffset({ x: 0, y: 0 })
                } else {
                  setLbZoom(1.8)
                }
              }}
            >
              <img
                src={activeIllustSrc}
                alt={`${op.code_name} - ${activeGalleryItem?.label ?? ''}`}
                draggable={false}
                style={{
                  transform: `translate(${lbOffset.x}px, ${lbOffset.y}px) scale(${lbZoom})`,
                }}
              />
            </div>

            {galleryItems.length > 1 && (
              <div className="hero-illust-tabs" style={{ justifyContent: 'center' }}>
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
            )}
          </div>
        </div>
      )}
    </div>,
  )
}
