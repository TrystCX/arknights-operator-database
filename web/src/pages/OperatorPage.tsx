import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, avatarUrl } from '../api/client'
import type { OperatorDetail, VoiceLine } from '../api/types'
import { ExamBars } from '../components/ExamBars'

type TabKey = 'overview' | 'combat' | 'story' | 'voices' | 'archive'

const TABS: { key: TabKey; label: string }[] = [
  { key: 'overview', label: '概览与体检' },
  { key: 'combat', label: '战斗与模组' },
  { key: 'story', label: '主线剧情' },
  { key: 'voices', label: '配音与台词' },
  { key: 'archive', label: '档案原文' },
]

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

export function OperatorPage() {
  const { charId = '' } = useParams()
  const [op, setOp] = useState<OperatorDetail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<TabKey>('overview')
  const [voices, setVoices] = useState<VoiceLine[] | null>(null)
  const [voiceLoading, setVoiceLoading] = useState(false)

  useEffect(() => {
    let alive = true
    setOp(null)
    setError(null)
    setVoices(null)
    setTab('overview')
    api
      .operator(charId)
      .then((data) => {
        if (alive) setOp(data)
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : '加载干员详情失败')
      })
    return () => {
      alive = false
    }
  }, [charId])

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

  if (error) {
    return (
      <div className="detail-page">
        <Link to="/" className="back-link">
          返回检索台
        </Link>
        <div className="error-box" role="alert">
          {error}
        </div>
      </div>
    )
  }

  if (!op) {
    return (
      <div className="detail-page">
        <div className="empty-box">正在载入干员档案…</div>
      </div>
    )
  }

  const src = avatarUrl(op.avatar_path)
  const rarityColor = `var(--rarity-${op.rarity_num})`

  return (
    <div className="detail-page">
      <Link to="/" className="back-link">
        返回干员检索台
      </Link>

      <header className="detail-hero">
        {op.appellation && (
          <div className="hero-ghost-name" aria-hidden="true">
            {op.appellation.toUpperCase()}
          </div>
        )}

        <div className="hero-avatar-frame">
          {src ? (
            <img src={src} alt={op.code_name} width={148} height={148} />
          ) : (
            <div className="op-avatar-fallback">{op.code_name.slice(0, 2)}</div>
          )}
        </div>

        <div className="hero-info">
          {op.appellation && <div className="hero-en">{op.appellation}</div>}
          <div className="hero-title-row">
            <h1 className="hero-name">{op.code_name}</h1>
            <span className="hero-stars" style={{ color: rarityColor }}>
              {'★'.repeat(op.rarity_num)}
            </span>
          </div>

          <div className="hero-meta-grid">
            <span>
              职业<strong>{op.profession} / {op.sub_profession}</strong>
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

          <div className="hero-tags">
            {op.acq_tier2_list.map((t) => (
              <span className="mini-badge" key={t}>
                {t}
              </span>
            ))}
            {op.main_story_appeared && <span className="mini-badge main-story">主线正式登场</span>}
            {op.is_limited && <span className="mini-badge limited">{op.is_collab ? '联动限定' : '限定'}</span>}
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
                <Link key={r.char_id} to={`/operator/${encodeURIComponent(r.char_id)}`} className="related-link">
                  {r.avatar_path && <img src={`/${r.avatar_path}`} alt="" width={22} height={22} />}
                  <span>
                    {r.code_name}（{r.profession}）
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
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
        <section className="panel-box">
          <h2>主线剧情正式登场记录（严格口径：立绘与对话同时命中）</h2>
          {op.story_appearances.length === 0 ? (
            <p style={{ color: 'var(--text-secondary)', margin: 0 }}>
              该干员尚未在主线正篇剧情中有正式立绘与台词登场记录。
            </p>
          ) : (
            <div className="stack-list">
              {op.story_appearances.map((st) => (
                <div className="item-block" key={`${st.story_type}-${st.chapter_id}`}>
                  <div className="item-head">
                    <span className="item-title">{st.chapter_name}</span>
                    <span className="item-meta num">登场 {st.stage_count} 场剧情</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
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
    </div>
  )
}
