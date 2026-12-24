import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { voiceAudioUrl } from '../api/client'
import type { OperatorDetail, VoiceLangOption, VoiceLine, VoicePack } from '../api/types'
import { RhineCollapse } from './RhineMotion'

const LANG_STORAGE_KEY = 'rl_voice_lang'
const VOL_STORAGE_KEY = 'rl_voice_vol'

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
  SPA: '西班牙语',
  LINKAGE: '联动语音',
}

const CV_LANG_SHORT: Record<string, string> = {
  CN_MANDARIN: '普通话',
  JP: '日语',
  EN: '英语',
  KR: '韩语',
  CN_TOPOLECT: '方言',
  ITA: '意语',
  GER: '德语',
  RUS: '俄语',
  FRE: '法语',
  SPA: '西语',
  LINKAGE: '联动',
}

type AudioStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error'
type PlaybackMode = 'single' | 'sequential' | 'loop'

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00'
  const whole = Math.floor(sec)
  const m = Math.floor(whole / 60)
  const s = whole % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function readStoredLang(): string {
  try {
    return localStorage.getItem(LANG_STORAGE_KEY) ?? ''
  } catch {
    return ''
  }
}

function writeStoredLang(lang: string): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang)
  } catch {
    /* 忽略隐私模式异常 */
  }
}

function readStoredVol(): number {
  try {
    const str = localStorage.getItem(VOL_STORAGE_KEY)
    if (str === null || str.trim() === '') return 0.85
    const raw = Number(str)
    if (Number.isFinite(raw) && raw > 0 && raw <= 1) return raw
  } catch {
    /* ignore */
  }
  return 0.85
}

function writeStoredVol(v: number): void {
  try {
    localStorage.setItem(VOL_STORAGE_KEY, String(v))
  } catch {
    /* ignore */
  }
}

function buildFallbackPacks(op: OperatorDetail): VoicePack[] {
  const entries = Object.entries(op.cv ?? {})
  if (entries.length === 0) return []
  const order = ['CN_MANDARIN', 'JP', 'EN', 'KR', 'CN_TOPOLECT', 'ITA', 'RUS', 'GER', 'FRE', 'SPA', 'LINKAGE']
  const langs: VoiceLangOption[] = entries
    .map(([lang, cvNames]) => {
      const folder =
        lang === 'CN_MANDARIN'
          ? 'voice_cn'
          : lang === 'JP'
            ? 'voice'
            : lang === 'EN'
              ? 'voice_en'
              : lang === 'KR'
                ? 'voice_kr'
                : lang === 'LINKAGE'
                  ? 'voice'
                  : 'voice_custom'
      const wk = ['CN_TOPOLECT', 'ITA', 'RUS', 'GER', 'FRE', 'SPA'].includes(lang)
        ? `${op.char_id}_${lang}`
        : op.char_id
      return {
        lang,
        label: CV_LANG_LABEL[lang] ?? lang,
        cv_names: cvNames,
        word_key: wk,
        text_word_key: lang === 'CN_TOPOLECT' ? wk : op.char_id,
        audio_folder: folder,
      }
    })
    .sort((a, b) => {
      const ia = order.indexOf(a.lang)
      const ib = order.indexOf(b.lang)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
  return [{ word_key: op.char_id, label: '默认语音', is_default: true, langs }]
}

function PlayGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M4 2.75a.5.5 0 0 1 .76-.42l8.5 5.25a.5.5 0 0 1 0 .84l-8.5 5.25A.5.5 0 0 1 4 13.25V2.75Z" />
    </svg>
  )
}

function PauseGlyph() {
  return (
    <svg width="11" height="11" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <rect x="3.5" y="2.5" width="3.2" height="11" rx="0.8" />
      <rect x="9.3" y="2.5" width="3.2" height="11" rx="0.8" />
    </svg>
  )
}

function VolumeIcon({ muted, level }: { muted: boolean; level: number }) {
  if (muted || level <= 0.01) {
    return (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M2.5 6h2.7L8.5 3.2v9.6L5.2 10H2.5V6Z" fill="currentColor" stroke="none" />
        <path d="m11 6 3 4m0-4-3 4" strokeLinecap="round" />
      </svg>
    )
  }
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M2.5 6h2.7L8.5 3.2v9.6L5.2 10H2.5V6Z" fill="currentColor" stroke="none" />
      <path d="M10.8 5.6a3.4 3.4 0 0 1 0 4.8" strokeLinecap="round" />
      {level > 0.5 && <path d="M12.6 3.8a6 6 0 0 1 0 8.4" strokeLinecap="round" />}
    </svg>
  )
}

export interface OperatorVoicesPanelProps {
  op: OperatorDetail
  voices: VoiceLine[] | null
  loading: boolean
  highlightVoiceId?: string
  highlightVoiceTitle?: string
}

/**
 * 莱茵生命 v3.0 风格多语种语音试听面板：
 * - 单行紧凑吸顶工具条（语种 / 版本 / CV / 播放模式 / 音量），随列表滚动始终触手可及
 * - 整张台词卡片即为播放/暂停热区（拖选文本自动避让，不误触）
 * - 进度条一体化平滑展开于当前播放卡片底部（无多余嵌套框，禁用键盘微调，仅支持鼠标/触控点击拖动）
 * - 连播切到下一句时自动平滑滚动居中；单句循环不强拽滚动
 */
export function OperatorVoicesPanel({
  op,
  voices,
  loading,
  highlightVoiceId,
  highlightVoiceTitle,
}: OperatorVoicesPanelProps) {
  const voicePacks = useMemo<VoicePack[]>(() => {
    const raw = op.voice_packs && op.voice_packs.length > 0 ? op.voice_packs : buildFallbackPacks(op)
    return raw
  }, [op])

  const [packKey, setPackKey] = useState<string>(() => voicePacks[0]?.word_key ?? op.char_id)
  const [selectedLang, setSelectedLang] = useState<string>(() => {
    const stored = readStoredLang()
    const firstPack = voicePacks[0]
    if (!firstPack) return 'CN_MANDARIN'
    if (stored && firstPack.langs.some((l) => l.lang === stored)) return stored
    return firstPack.langs[0]?.lang ?? 'CN_MANDARIN'
  })

  const [activeVoiceId, setActiveVoiceId] = useState<string | null>(null)
  const [status, setStatus] = useState<AudioStatus>('idle')
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [bufferedRatio, setBufferedRatio] = useState(0)
  const [seeking, setSeeking] = useState(false)
  const [seekPreview, setSeekPreview] = useState(0)
  const [volume, setVolume] = useState<number>(() => readStoredVol())
  const [muted, setMuted] = useState(false)
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>('single')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [locatedVoiceId, setLocatedVoiceId] = useState<string | null>(null)

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const statusRef = useRef<AudioStatus>('idle')
  const seekingRef = useRef(false)
  const seekPreviewRef = useRef(0)
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const scrolledRef = useRef<string>('')
  statusRef.current = status
  seekingRef.current = seeking

  // 干员切换时重置选择与音频状态
  useEffect(() => {
    const firstPack = voicePacks[0]
    setPackKey(firstPack?.word_key ?? op.char_id)
    const stored = readStoredLang()
    if (firstPack && stored && firstPack.langs.some((l) => l.lang === stored)) {
      setSelectedLang(stored)
    } else {
      setSelectedLang(firstPack?.langs[0]?.lang ?? 'CN_MANDARIN')
    }
    setActiveVoiceId(null)
    setStatus('idle')
    setCurrentTime(0)
    setDuration(0)
    setBufferedRatio(0)
    setErrorMsg(null)
    scrolledRef.current = ''
    const el = audioRef.current
    if (el) {
      el.pause()
      el.removeAttribute('src')
      el.load()
    }
  }, [op.char_id, voicePacks])

  const activePack = useMemo<VoicePack | null>(
    () => voicePacks.find((p) => p.word_key === packKey) ?? voicePacks[0] ?? null,
    [voicePacks, packKey],
  )

  const activeLang = useMemo<VoiceLangOption | null>(() => {
    if (!activePack) return null
    return activePack.langs.find((l) => l.lang === selectedLang) ?? activePack.langs[0] ?? null
  }, [activePack, selectedLang])

  // 按当前所选语音包与语种精准过滤台词，避免普通话与方言/时装重复混排
  const visibleVoices = useMemo<VoiceLine[]>(() => {
    if (!voices || voices.length === 0) return []
    const targetWk = activeLang?.text_word_key ?? activePack?.word_key ?? op.char_id
    let list = voices.filter((v) => (v.word_key || op.char_id) === targetWk)
    if (list.length === 0 && activePack) {
      list = voices.filter((v) => (v.word_key || op.char_id) === activePack.word_key)
    }
    if (list.length === 0) {
      list = voices.filter((v) => (v.word_key || op.char_id) === op.char_id)
    }
    if (list.length === 0) {
      list = voices
    }
    const seen = new Set<string>()
    const deduped: VoiceLine[] = []
    for (const v of list) {
      if (seen.has(v.voice_id)) continue
      seen.add(v.voice_id)
      deduped.push(v)
    }
    return deduped
  }, [voices, activeLang, activePack, op.char_id])

  // 同步音量
  useEffect(() => {
    const el = audioRef.current
    if (!el) return
    el.volume = muted ? 0 : volume
    el.muted = muted
  }, [volume, muted])

  const loadAndPlay = useCallback(
    (voiceId: string, langOpt: VoiceLangOption | null, autoPlay: boolean) => {
      const el = audioRef.current
      if (!el || !langOpt) return
      const url = voiceAudioUrl(langOpt.audio_folder, langOpt.word_key, voiceId)
      setActiveVoiceId(voiceId)
      setErrorMsg(null)
      setCurrentTime(0)
      setDuration(0)
      setBufferedRatio(0)
      setStatus(autoPlay ? 'loading' : 'paused')
      el.pause()
      el.volume = muted ? 0 : volume
      el.muted = muted
      el.src = url
      el.load()
      if (autoPlay) {
        const promise = el.play()
        if (promise && typeof promise.catch === 'function') {
          promise.catch((err: unknown) => {
            if (err instanceof DOMException && err.name === 'AbortError') return
            setStatus('error')
            setErrorMsg('无法播放音频，请点击重试')
          })
        }
      }
    },
    [muted, volume],
  )

  // 组件卸载清理音频资源
  useEffect(() => {
    const el = audioRef.current
    return () => {
      if (el) {
        el.pause()
        el.removeAttribute('src')
        el.load()
      }
    }
  }, [])

  // 来自检索页跳转时的自动定位与高亮
  useEffect(() => {
    if (!voices || voices.length === 0) return
    if (!highlightVoiceId && !highlightVoiceTitle) {
      setLocatedVoiceId(null)
      return
    }
    const targetKey = `${op.char_id}::${highlightVoiceId ?? ''}::${highlightVoiceTitle ?? ''}`
    if (scrolledRef.current === targetKey) return

    let matched = highlightVoiceId
      ? visibleVoices.find((v) => v.voice_id === highlightVoiceId)
      : undefined
    if (!matched && highlightVoiceTitle) {
      matched = visibleVoices.find((v) => v.voice_title === highlightVoiceTitle)
    }
    if (!matched) return

    scrolledRef.current = targetKey
    setLocatedVoiceId(matched.voice_id)
    window.setTimeout(() => {
      const node = rowRefs.current.get(matched.voice_id)
      node?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 120)
  }, [voices, visibleVoices, highlightVoiceId, highlightVoiceTitle, op.char_id])

  const handleSelectPack = (nextPackKey: string) => {
    if (nextPackKey === packKey) return
    const targetPack = voicePacks.find((p) => p.word_key === nextPackKey)
    if (!targetPack) return
    setPackKey(nextPackKey)
    const nextLang =
      targetPack.langs.find((l) => l.lang === selectedLang) ?? targetPack.langs[0] ?? null
    if (nextLang) {
      setSelectedLang(nextLang.lang)
    }
    if (activeVoiceId && nextLang) {
      const shouldResume = statusRef.current === 'playing' || statusRef.current === 'loading'
      loadAndPlay(activeVoiceId, nextLang, shouldResume)
    }
  }

  const handleSelectLang = (nextLangCode: string) => {
    if (nextLangCode === activeLang?.lang) return
    setSelectedLang(nextLangCode)
    writeStoredLang(nextLangCode)
    const nextLang = activePack?.langs.find((l) => l.lang === nextLangCode) ?? null
    if (activeVoiceId && nextLang) {
      const shouldResume = statusRef.current === 'playing' || statusRef.current === 'loading'
      loadAndPlay(activeVoiceId, nextLang, shouldResume)
    }
  }

  const handleTogglePlay = (voiceId: string) => {
    const el = audioRef.current
    if (!el || !activeLang) return
    if (activeVoiceId === voiceId && status !== 'error') {
      if (status === 'playing' || status === 'loading') {
        el.pause()
        setStatus('paused')
      } else {
        if (el.ended || (Number.isFinite(el.duration) && el.duration > 0 && el.currentTime >= el.duration - 0.08)) {
          el.currentTime = 0
          setCurrentTime(0)
        }
        el.volume = muted ? 0 : volume
        el.muted = muted
        setStatus('loading')
        el.play().catch((err: unknown) => {
          if (err instanceof DOMException && err.name === 'AbortError') return
          setStatus('error')
          setErrorMsg('播放失败，请重试')
        })
      }
      return
    }
    loadAndPlay(voiceId, activeLang, true)
  }

  const handleCardClick = (voiceId: string) => {
    if (!activeLang) return
    // 用户划词复制台词时不误触发播放/暂停
    const sel = window.getSelection?.()
    if (sel && sel.type === 'Range' && sel.toString().trim().length > 0) return
    handleTogglePlay(voiceId)
  }

  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, voiceId: string) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      handleTogglePlay(voiceId)
    }
  }

  const handleEnded = () => {
    const el = audioRef.current
    if (playbackMode === 'loop' && el && activeVoiceId) {
      // 单句循环不强拽滚动，避免打断用户浏览其他台词
      el.currentTime = 0
      el.play().catch(() => setStatus('paused'))
      return
    }
    if (playbackMode === 'sequential' && activeVoiceId) {
      const idx = visibleVoices.findIndex((v) => v.voice_id === activeVoiceId)
      if (idx >= 0 && idx + 1 < visibleVoices.length) {
        const nextId = visibleVoices[idx + 1].voice_id
        loadAndPlay(nextId, activeLang, true)
        window.setTimeout(() => {
          rowRefs.current.get(nextId)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }, 60)
        return
      }
    }
    setStatus('paused')
    setCurrentTime(duration)
  }

  const handleSeekCommit = (value: number) => {
    const el = audioRef.current
    seekingRef.current = false
    setSeeking(false)
    const clamped = Number.isFinite(value) ? Math.max(0, Math.min(duration > 0 ? duration : value, value)) : 0
    setCurrentTime(clamped)
    if (el && Number.isFinite(clamped)) {
      el.currentTime = clamped
    }
  }

  const finishDragIfActive = () => {
    if (seekingRef.current) {
      handleSeekCommit(seekPreviewRef.current)
    }
  }

  const cyclePlaybackMode = () => {
    setPlaybackMode((m) => (m === 'single' ? 'sequential' : m === 'sequential' ? 'loop' : 'single'))
  }

  const playbackModeLabel =
    playbackMode === 'single' ? '单句' : playbackMode === 'sequential' ? '连播' : '循环'

  const updateBuffered = (el: HTMLAudioElement) => {
    if (!Number.isFinite(el.duration) || el.duration <= 0 || el.buffered.length === 0) {
      setBufferedRatio(0)
      return
    }
    const end = el.buffered.end(el.buffered.length - 1)
    setBufferedRatio(Math.max(0, Math.min(1, end / el.duration)))
  }

  const displayTime = seeking ? seekPreview : currentTime
  const progressPct = duration > 0 ? Math.max(0, Math.min(100, (displayTime / duration) * 100)) : 0
  const bufferedPct = Math.max(0, Math.min(100, bufferedRatio * 100))
  const canPlayAudio = Boolean(activeLang) && visibleVoices.length > 0

  return (
    <div className="voice-console">
      <audio
        ref={audioRef}
        preload="none"
        onLoadStart={() => {
          if (activeVoiceId) setStatus('loading')
        }}
        onLoadedMetadata={(e) => {
          const el = e.currentTarget
          if (Number.isFinite(el.duration)) setDuration(el.duration)
          updateBuffered(el)
        }}
        onCanPlay={() => {
          setErrorMsg(null)
          if (statusRef.current === 'loading') {
            setStatus(audioRef.current?.paused ? 'paused' : 'playing')
          }
        }}
        onPlay={() => setStatus('playing')}
        onPause={() => {
          if (statusRef.current === 'playing' || statusRef.current === 'loading') {
            setStatus('paused')
          }
        }}
        onWaiting={() => {
          if (statusRef.current === 'playing') setStatus('loading')
        }}
        onTimeUpdate={(e) => {
          if (seekingRef.current) return
          const el = e.currentTarget
          setCurrentTime(el.currentTime)
          if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration)
          updateBuffered(el)
        }}
        onProgress={(e) => updateBuffered(e.currentTarget)}
        onEnded={handleEnded}
        onError={() => {
          if (!activeVoiceId) return
          setStatus('error')
          setErrorMsg('该条语音音频加载失败')
        }}
      />

      {/* 单行紧凑吸顶条：语种 / 版本 / CV / 播放模式 / 音量 */}
      <div className="voice-sticky-bar" role="toolbar" aria-label="配音语种与音量控制">
        <div className="voice-bar-left">
          {voicePacks.length > 1 && (
            <div className="voice-pack-group" role="group" aria-label="切换语音版本">
              {voicePacks.map((pack) => {
                const active = pack.word_key === activePack?.word_key
                return (
                  <button
                    key={pack.word_key}
                    type="button"
                    aria-pressed={active}
                    className={`voice-lang-btn voice-pack-btn${active ? ' is-active' : ''}`}
                    title={pack.label}
                    onClick={() => handleSelectPack(pack.word_key)}
                  >
                    {pack.is_default ? '默认' : pack.label.replace(/^时装：/, '')}
                  </button>
                )
              })}
            </div>
          )}

          {activePack && activePack.langs.length > 0 && (
            <div className="voice-lang-bar" role="group" aria-label="切换配音语言">
              {activePack.langs.map((l) => {
                const active = l.lang === activeLang?.lang
                return (
                  <button
                    key={l.lang}
                    type="button"
                    aria-pressed={active}
                    className={`voice-lang-btn${active ? ' is-active' : ''}`}
                    title={`${l.label}${l.cv_names.length ? ` · CV：${l.cv_names.join(' / ')}` : ''}`}
                    onClick={() => handleSelectLang(l.lang)}
                  >
                    {CV_LANG_SHORT[l.lang] ?? l.label}
                  </button>
                )
              })}
            </div>
          )}

          {activeLang && (
            <span className="voice-bar-cv" title={`CV：${activeLang.cv_names.join(' / ') || '未知'}`}>
              CV：{activeLang.cv_names.join(' / ') || '未知'}
            </span>
          )}
        </div>

        <div className="voice-bar-right">
          <button
            type="button"
            className={`voice-mode-chip${playbackMode !== 'single' ? ' is-active' : ''}`}
            onClick={cyclePlaybackMode}
            title="切换播放模式：单句 / 连播 / 循环"
          >
            <span className="mono">{playbackMode === 'loop' ? 'LOOP' : playbackMode === 'sequential' ? 'SEQ' : 'ONE'}</span>
            <span>{playbackModeLabel}</span>
          </button>

          <div className="voice-volume-wrap" aria-label="音量控制">
            <button
              type="button"
              className="voice-icon-btn"
              aria-label={muted ? '取消静音' : '静音'}
              onClick={() => setMuted((m) => !m)}
            >
              <VolumeIcon muted={muted} level={volume} />
            </button>
            <div
              className="rl-audio-slider-wrap rl-audio-slider-wrap--vol"
              style={{ '--rl-progress': `${muted ? 0 : volume * 100}%` } as CSSProperties}
            >
              <div className="rl-audio-track" aria-hidden="true">
                <div className="rl-audio-fill" />
              </div>
              <input
                type="range"
                className="rl-audio-slider"
                min={0}
                max={1}
                step={0.01}
                value={muted ? 0 : volume}
                aria-label="音量"
                onChange={(e) => {
                  const next = Number(e.target.value)
                  setMuted(next <= 0)
                  setVolume(next)
                  writeStoredVol(next)
                }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 整张卡片即可点击播放/暂停；进度条平滑展开于当前激活卡片下方 */}
      <section className="panel-box voice-list-panel">
        <div className="voice-list-head">
          <h2>
            语音台词 <span className="voice-list-count num">{visibleVoices.length} 条</span>
          </h2>
          <span className="voice-list-hint">点击任意卡片播放或暂停</span>
        </div>

        {loading && <p className="panel-muted-msg">正在载入台词…</p>}
        {!loading && visibleVoices.length === 0 && (
          <p className="panel-muted-msg">暂无台词记录。</p>
        )}

        {!loading && visibleVoices.length > 0 && (
          <div className="stack-list voice-cards-list">
            {visibleVoices.map((v) => {
              const isCurrent = activeVoiceId === v.voice_id
              const isPlaying = isCurrent && status === 'playing'
              const isLoading = isCurrent && status === 'loading'
              const isPaused = isCurrent && status === 'paused'
              const isError = isCurrent && status === 'error'
              const isLocated = locatedVoiceId === v.voice_id

              return (
                <div
                  key={`${activeLang?.text_word_key ?? op.char_id}::${v.voice_id}`}
                  ref={(el) => {
                    if (el) rowRefs.current.set(v.voice_id, el)
                    else rowRefs.current.delete(v.voice_id)
                  }}
                  role="button"
                  tabIndex={canPlayAudio ? 0 : -1}
                  aria-pressed={isPlaying}
                  aria-label={`${isPlaying ? '暂停' : '播放'}「${v.voice_title}」`}
                  className={`voice-line-card${isCurrent ? ' is-current' : ''}${isPlaying ? ' is-playing' : ''}${
                    isLocated ? ' is-located' : ''
                  }${!canPlayAudio ? ' is-disabled' : ''}`}
                  onClick={() => handleCardClick(v.voice_id)}
                  onKeyDown={(e) => handleCardKeyDown(e, v.voice_id)}
                >
                  <div className="voice-line-head">
                    <span
                      className={`voice-status-icon${isPlaying ? ' is-playing' : ''}${isLoading ? ' is-loading' : ''}${
                        isPaused ? ' is-paused' : ''
                      }${isError ? ' is-error' : ''}`}
                      aria-hidden="true"
                    >
                      {isLoading ? (
                        <span className="voice-spinner" />
                      ) : isPlaying ? (
                        <>
                          <span className="voice-eq">
                            <i />
                            <i />
                            <i />
                          </span>
                          <span className="voice-hover-pause">
                            <PauseGlyph />
                          </span>
                        </>
                      ) : (
                        <PlayGlyph />
                      )}
                    </span>
                    <span className="item-title">{v.voice_title}</span>
                    <span className="voice-line-id mono">{v.voice_id}</span>
                    {isPlaying && <span className="voice-state-badge is-playing">播放中</span>}
                    {isLoading && <span className="voice-state-badge">缓冲中</span>}
                    {isPaused && <span className="voice-state-badge">已暂停</span>}
                    {isError && <span className="voice-state-badge is-error">失败</span>}
                    {isLocated && <span className="voice-located-pill">已定位</span>}
                  </div>

                  <p className="item-body voice-line-text">{v.voice_text}</p>

                  <RhineCollapse open={isCurrent}>
                    <div
                      className="voice-inline-scrubber"
                      onClick={(e) => e.stopPropagation()}
                      onPointerDown={(e) => e.stopPropagation()}
                      onTouchStart={(e) => e.stopPropagation()}
                      onKeyDown={(e) => e.stopPropagation()}
                    >
                      <span className="rl-voice-time mono">{formatTime(displayTime)}</span>
                      <div
                        className="rl-audio-slider-wrap"
                        style={
                          {
                            '--rl-progress': `${progressPct}%`,
                            '--rl-buffered': `${bufferedPct}%`,
                          } as CSSProperties
                        }
                      >
                        <div className="rl-audio-track" aria-hidden="true">
                          <div className="rl-audio-buffered" />
                          <div className="rl-audio-fill" />
                        </div>
                        <input
                          type="range"
                          className="rl-audio-slider"
                          min={0}
                          max={duration > 0 ? duration : 1}
                          step={0.01}
                          tabIndex={-1}
                          disabled={duration <= 0}
                          value={Math.min(displayTime, duration > 0 ? duration : 1)}
                          aria-label={`「${v.voice_title}」播放进度`}
                          onKeyDown={(e) => {
                            if (
                              e.key === 'ArrowLeft' ||
                              e.key === 'ArrowRight' ||
                              e.key === 'ArrowUp' ||
                              e.key === 'ArrowDown' ||
                              e.key === 'Home' ||
                              e.key === 'End' ||
                              e.key === 'PageUp' ||
                              e.key === 'PageDown'
                            ) {
                              e.preventDefault()
                            }
                            e.stopPropagation()
                          }}
                          onPointerDown={(e) => {
                            e.stopPropagation()
                            seekingRef.current = true
                            setSeeking(true)
                            e.currentTarget.setPointerCapture?.(e.pointerId)
                          }}
                          onTouchStart={(e) => {
                            e.stopPropagation()
                            seekingRef.current = true
                            setSeeking(true)
                          }}
                          onChange={(e) => {
                            const next = Number(e.target.value)
                            seekPreviewRef.current = next
                            setSeekPreview(next)
                            if (!seekingRef.current) {
                              handleSeekCommit(next)
                            }
                          }}
                          onPointerUp={finishDragIfActive}
                          onPointerCancel={finishDragIfActive}
                          onLostPointerCapture={finishDragIfActive}
                          onTouchEnd={finishDragIfActive}
                          onBlur={finishDragIfActive}
                        />
                      </div>
                      <span className="rl-voice-time mono rl-voice-time--total">{formatTime(duration)}</span>

                      {isError && (
                        <>
                          {errorMsg && (
                            <span className="voice-inline-error" role="alert">
                              {errorMsg}
                            </span>
                          )}
                          <button
                            type="button"
                            className="voice-retry-btn"
                            onClick={(e) => {
                              e.stopPropagation()
                              loadAndPlay(v.voice_id, activeLang, true)
                            }}
                          >
                            重试
                          </button>
                        </>
                      )}
                    </div>
                  </RhineCollapse>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
