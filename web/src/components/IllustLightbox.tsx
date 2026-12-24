import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { illustUrl } from '../api/client'
import type { SkinItem } from '../api/types'

export type LightboxTone = 'dark' | 'light'

export interface LightboxGalleryItem {
  key: string
  label: string
  portrait_id: string
  illustrators: string[]
  skin: SkinItem | null
}

export interface IllustLightboxProps {
  open: boolean
  codeName: string
  defaultIllustrator: string
  items: LightboxGalleryItem[]
  activePortraitId: string
  onSelectPortrait: (pid: string) => void
  onClose: () => void
}

const GRID_STORAGE_KEY = 'rl_lb_grid'
const MIN_ZOOM = 0.5
const MAX_ZOOM = 5

function getSiteTone(): LightboxTone {
  if (typeof document !== 'undefined' && document.documentElement.dataset.rhineMode === 'dark') {
    return 'dark'
  }
  return 'light'
}

function readSavedGrid(): boolean {
  try {
    const val = window.localStorage.getItem(GRID_STORAGE_KEY)
    if (val === '0') return false
  } catch {
    // 忽略隐私模式或存储不可用异常
  }
  return true
}

function saveGrid(on: boolean) {
  try {
    window.localStorage.setItem(GRID_STORAGE_KEY, on ? '1' : '0')
  } catch {
    // 忽略存储写入异常
  }
}

/** 换算 html { zoom } 造成的 CSS 布局像素与视觉像素比例，保证宽屏缩放下拖拽与锚点 1:1 跟手 */
function getCssScale(el: HTMLElement | null): number {
  if (!el || el.clientWidth <= 0) return 1
  const ratio = el.getBoundingClientRect().width / el.clientWidth
  return Number.isFinite(ratio) && ratio > 0.1 ? ratio : 1
}

function formatCounter(index: number, total: number): string {
  const pad = total >= 10 ? 2 : 2
  return `${String(index + 1).padStart(pad, '0')} / ${String(total).padStart(pad, '0')}`
}

export function IllustLightbox({
  open,
  codeName,
  defaultIllustrator,
  items,
  activePortraitId,
  onSelectPortrait,
  onClose,
}: IllustLightboxProps) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const backdropPointerDownRef = useRef(false)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const imgRef = useRef<HTMLImageElement | null>(null)
  const filmstripRef = useRef<HTMLDivElement | null>(null)
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null)
  const transformRef = useRef<{ zoom: number; offset: { x: number; y: number } }>({
    zoom: 1,
    offset: { x: 0, y: 0 },
  })

  const [tone, setTone] = useState<LightboxTone>(getSiteTone)
  const [showGrid, setShowGrid] = useState<boolean>(() =>
    typeof window !== 'undefined' ? readSavedGrid() : true,
  )
  const [imgError, setImgError] = useState(false)
  const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 })
  const [naturalSize, setNaturalSize] = useState<{ src: string; w: number; h: number } | null>(null)
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)
  const [animateTransform, setAnimateTransform] = useState(false)
  const baseSizeRef = useRef<{ w: number; h: number } | null>(null)

  transformRef.current = { zoom, offset }

  const activeIndex = useMemo(() => {
    if (items.length === 0) return 0
    const idx = items.findIndex((x) => x.portrait_id === activePortraitId)
    return idx >= 0 ? idx : 0
  }, [items, activePortraitId])

  const activeItem = items[activeIndex] ?? null
  const activePid = activeItem?.portrait_id ?? ''
  const hasMultiple = items.length > 1

  const imgSrc = illustUrl(activePid)
  const imgMetaReady = Boolean(imgSrc && naturalSize && naturalSize.src === imgSrc)

  const baseSize = useMemo(() => {
    if (!naturalSize || naturalSize.src !== imgSrc || viewportSize.w <= 0 || viewportSize.h <= 0) {
      return null
    }
    const availW = Math.max(64, viewportSize.w - 48)
    const availH = Math.max(64, viewportSize.h - 36)
    const fit = Math.min(availW / naturalSize.w, availH / naturalSize.h)
    if (!Number.isFinite(fit) || fit <= 0) return null
    return {
      w: naturalSize.w * fit,
      h: naturalSize.h * fit,
    }
  }, [naturalSize, imgSrc, viewportSize])
  baseSizeRef.current = baseSize

  const downloadFilename = `${codeName}_${activeItem?.label ?? '立绘'}.png`
  const downloadUrl = illustUrl(activePid, {
    download: true,
    filename: downloadFilename,
  })

  const illustratorText = useMemo(() => {
    if (!activeItem) return ''
    if (activeItem.skin?.illustrators?.length) {
      return activeItem.skin.illustrators.join(' / ')
    }
    if (activeItem.illustrators.length) {
      return activeItem.illustrators.join(' / ')
    }
    return defaultIllustrator
  }, [activeItem, defaultIllustrator])

  const clampOffset = useCallback((ox: number, oy: number, z: number) => {
    if (z <= 1.001) return { x: 0, y: 0 }
    const vp = viewportRef.current
    const img = imgRef.current
    const vw = vp?.clientWidth ?? 0
    const vh = vp?.clientHeight ?? 0
    const iw = baseSizeRef.current?.w ?? img?.clientWidth ?? vw
    const ih = baseSizeRef.current?.h ?? img?.clientHeight ?? vh
    const maxX = Math.max(vw * 0.4, (iw * z - vw) / 2 + vw * 0.22)
    const maxY = Math.max(vh * 0.4, (ih * z - vh) / 2 + vh * 0.22)
    return {
      x: Math.min(maxX, Math.max(-maxX, ox)),
      y: Math.min(maxY, Math.max(-maxY, oy)),
    }
  }, [])

  const applyTransform = useCallback(
    (nextZoom: number, nextOffset: { x: number; y: number }, smooth: boolean) => {
      transformRef.current = { zoom: nextZoom, offset: nextOffset }
      setAnimateTransform(smooth)
      setZoom(nextZoom)
      setOffset(nextOffset)
    },
    [],
  )

  const resetView = useCallback(
    (smooth = true) => {
      applyTransform(1, { x: 0, y: 0 }, smooth)
    },
    [applyTransform],
  )

  const zoomAtPoint = useCallback(
    (nextZoomRaw: number, clientX?: number, clientY?: number, smooth = false) => {
      const { zoom: prevZ, offset: prevOffset } = transformRef.current
      const nextZ = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(nextZoomRaw.toFixed(3))))
      if (nextZ <= 1.001 && clientX === undefined) {
        applyTransform(nextZ, { x: 0, y: 0 }, smooth)
        return
      }
      const vp = viewportRef.current
      const ratio = prevZ > 0 ? nextZ / prevZ : 1
      let rawOx = prevOffset.x * ratio
      let rawOy = prevOffset.y * ratio

      if (vp && clientX !== undefined && clientY !== undefined) {
        const rect = vp.getBoundingClientRect()
        const scale = getCssScale(vp)
        const cx = (clientX - (rect.left + rect.width / 2)) / scale
        const cy = (clientY - (rect.top + rect.height / 2)) / scale
        rawOx = cx - (cx - prevOffset.x) * ratio
        rawOy = cy - (cy - prevOffset.y) * ratio
      }

      const clamped = clampOffset(rawOx, rawOy, nextZ)
      applyTransform(nextZ, clamped, smooth)
    },
    [applyTransform, clampOffset],
  )

  const stepPortrait = useCallback(
    (delta: number) => {
      if (items.length <= 1) return
      const nextIdx = (activeIndex + delta + items.length) % items.length
      const next = items[nextIdx]
      if (next?.portrait_id) {
        onSelectPortrait(next.portrait_id)
      }
    },
    [items, activeIndex, onSelectPortrait],
  )

  const toggleGrid = () => {
    setShowGrid((prev) => {
      const next = !prev
      saveGrid(next)
      return next
    })
  }

  // 每次打开时默认跟随站点当前明暗主题
  useEffect(() => {
    if (!open) return
    setTone(getSiteTone())
  }, [open])

  // 监听视口尺寸变化，便于按真实原图像素动态计算 100% 适配基准尺寸
  useEffect(() => {
    if (!open) return
    const vp = viewportRef.current
    if (!vp) return
    const update = () => {
      setViewportSize((prev) =>
        prev.w === vp.clientWidth && prev.h === vp.clientHeight
          ? prev
          : { w: vp.clientWidth, h: vp.clientHeight },
      )
    }
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const ro = new ResizeObserver(update)
    ro.observe(vp)
    return () => ro.disconnect()
  }, [open, imgSrc])

  // 兼容浏览器缓存直接命中时未触发 onLoad 的情况，同步记录真实自然宽高
  useEffect(() => {
    if (!open || !imgSrc) return
    const img = imgRef.current
    if (img && img.complete && img.naturalWidth > 0 && img.naturalHeight > 0) {
      setImgError(false)
      setNaturalSize((prev) =>
        prev && prev.src === imgSrc && prev.w === img.naturalWidth && prev.h === img.naturalHeight
          ? prev
          : { src: imgSrc, w: img.naturalWidth, h: img.naturalHeight },
      )
    }
  }, [open, imgSrc])

  // 打开或切换立绘时重置视口状态
  useEffect(() => {
    if (!open) return
    pointersRef.current.clear()
    pinchStartRef.current = null
    setIsDragging(false)
    setImgError(false)
    applyTransform(1, { x: 0, y: 0 }, false)
  }, [open, activePid, applyTransform])

  // 打开时聚焦根容器，便于键盘快捷键即时生效
  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      rootRef.current?.focus({ preventScroll: true })
    }, 0)
    return () => window.clearTimeout(timer)
  }, [open])

  // 底部切换条自动居中当前高亮项
  useEffect(() => {
    if (!open || !hasMultiple) return
    const activeBtn = filmstripRef.current?.querySelector<HTMLButtonElement>('.lb-filmstrip-btn.is-active')
    activeBtn?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  }, [open, hasMultiple, activePid])

  // 原生非 passive 滚轮拦截：彻底隔离缩放与底层弹窗/页面滚动
  useEffect(() => {
    const root = rootRef.current
    if (!open || !root) return

    const onRootWheel = (e: WheelEvent) => {
      const target = e.target as Node | null
      const filmstrip = filmstripRef.current
      if (filmstrip && target && filmstrip.contains(target)) {
        if (filmstrip.scrollWidth > filmstrip.clientWidth) {
          e.preventDefault()
          e.stopPropagation()
          filmstrip.scrollLeft += e.deltaY !== 0 ? e.deltaY : e.deltaX
          return
        }
      }

      e.preventDefault()
      e.stopPropagation()

      const vp = viewportRef.current
      if (vp && target && vp.contains(target)) {
        const factor = Math.max(0.82, Math.min(1.22, Math.exp(-e.deltaY * 0.0018)))
        zoomAtPoint(transformRef.current.zoom * factor, e.clientX, e.clientY, false)
      }
    }

    root.addEventListener('wheel', onRootWheel, { passive: false })
    return () => {
      root.removeEventListener('wheel', onRootWheel)
    }
  }, [open, zoomAtPoint])

  // 键盘快捷键：Esc 关闭 / ←→ 切图 / +- 缩放 / 0 复位
  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      } else if (e.key === 'ArrowLeft' && hasMultiple) {
        e.preventDefault()
        stepPortrait(-1)
      } else if (e.key === 'ArrowRight' && hasMultiple) {
        e.preventDefault()
        stepPortrait(1)
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        zoomAtPoint(transformRef.current.zoom * 1.25, undefined, undefined, true)
      } else if (e.key === '-' || e.key === '_') {
        e.preventDefault()
        zoomAtPoint(transformRef.current.zoom / 1.25, undefined, undefined, true)
      } else if (e.key === '0') {
        e.preventDefault()
        resetView(true)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [open, hasMultiple, onClose, stepPortrait, zoomAtPoint, resetView])

  const onViewportPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

    if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values())
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y)
      pinchStartRef.current = { dist, zoom: transformRef.current.zoom }
      setIsDragging(false)
      setAnimateTransform(false)
    } else if (pointersRef.current.size === 1 && transformRef.current.zoom > 1.001) {
      setIsDragging(true)
      setAnimateTransform(false)
    }
  }

  const onViewportPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const prev = pointersRef.current.get(e.pointerId)
    if (!prev) return
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const [p1, p2] = Array.from(pointersRef.current.values())
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y)
      if (pinchStartRef.current.dist > 1) {
        const nextZ = pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist)
        const midX = (p1.x + p2.x) / 2
        const midY = (p1.y + p2.y) / 2
        zoomAtPoint(nextZ, midX, midY, false)
      }
      return
    }

    if (pointersRef.current.size === 1 && transformRef.current.zoom > 1.001) {
      const scale = getCssScale(viewportRef.current)
      const dx = (e.clientX - prev.x) / scale
      const dy = (e.clientY - prev.y) / scale
      const cur = transformRef.current
      const clamped = clampOffset(cur.offset.x + dx, cur.offset.y + dy, cur.zoom)
      applyTransform(cur.zoom, clamped, false)
    }
  }

  const onViewportPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId)
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null
    }
    if (pointersRef.current.size === 0) {
      setIsDragging(false)
    }
  }

  if (!open || !activeItem || !imgSrc) return null

  const zoomPercent = Math.round(zoom * 100)
  const isZoomed = zoom > 1.001

  return createPortal(
    <div
      ref={rootRef}
      className="illust-lightbox"
      data-tone={tone}
      data-grid={showGrid ? 'on' : 'off'}
      role="dialog"
      aria-modal="true"
      aria-label={`${codeName} 立绘全屏预览`}
      tabIndex={-1}
      onPointerDown={(e) => {
        backdropPointerDownRef.current = e.target === e.currentTarget
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && backdropPointerDownRef.current) {
          onClose()
        }
        backdropPointerDownRef.current = false
      }}
    >
      <div className="lb-sheet" onClick={(e) => e.stopPropagation()}>
      <header className="lb-topbar">
        <div className="lb-identity">
          <span className="lb-accent-bar" aria-hidden="true" />
          <div className="lb-title-wrap">
            <div className="lb-title">
              <strong>{codeName}</strong>
              <span className="lb-sep" aria-hidden="true">
                /
              </span>
              <span className="lb-label">{activeItem.label}</span>
              <span className={`lb-quality-tag mono${imgMetaReady ? ' is-raw' : imgError ? ' is-warn' : ''}`}>
                {imgMetaReady && naturalSize
                  ? `RAW ${naturalSize.w}×${naturalSize.h}`
                  : imgError
                    ? '加载失败'
                    : '原图加载中…'}
              </span>
            </div>
            {(activeItem.skin?.brand_name || illustratorText) && (
              <div className="lb-meta">
                {activeItem.skin?.brand_name && (
                  <span className="lb-meta-brand">{activeItem.skin.brand_name}</span>
                )}
                {illustratorText && <span>画师：{illustratorText}</span>}
              </div>
            )}
          </div>
        </div>

        <div className="lb-tools">
          <div className="lb-tools-theme">
            <div className="lb-seg-group" role="group" aria-label="观察室明暗主题">
              <button
                type="button"
                className={`lb-seg-btn${tone === 'dark' ? ' is-active' : ''}`}
                aria-pressed={tone === 'dark'}
                title="深色观察室"
                onClick={() => setTone('dark')}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <rect x="2.5" y="2.5" width="11" height="11" rx="2" fill="#181b1f" stroke="currentColor" strokeWidth="1.25" />
                </svg>
                <span className="lb-seg-text">深</span>
              </button>
              <button
                type="button"
                className={`lb-seg-btn${tone === 'light' ? ' is-active' : ''}`}
                aria-pressed={tone === 'light'}
                title="浅色观察室"
                onClick={() => setTone('light')}
              >
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                  <rect x="2.5" y="2.5" width="11" height="11" rx="2" fill="#f4f5f6" stroke="currentColor" strokeWidth="1.25" />
                </svg>
                <span className="lb-seg-text">浅</span>
              </button>
            </div>

            <button
              type="button"
              className={`lb-grid-toggle${showGrid ? ' is-on' : ''}`}
              aria-pressed={showGrid}
              title={showGrid ? '关闭背景网格（切换为纯色底）' : '开启背景网格（透明棋盘格）'}
              onClick={toggleGrid}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <rect x="2.5" y="2.5" width="11" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.25" />
                <rect x="3" y="3" width="5" height="5" fill="currentColor" fillOpacity="0.45" />
                <rect x="8" y="8" width="5" height="5" fill="currentColor" fillOpacity="0.45" />
              </svg>
              <span className="lb-seg-text">网格</span>
              <i className="lb-grid-led" aria-hidden="true" />
            </button>
          </div>

          <div className="lb-seg-group" role="group" aria-label="缩放控制">
            <button
              type="button"
              className="lb-seg-btn lb-icon-btn"
              title="缩小 (-)"
              aria-label="缩小立绘"
              disabled={zoom <= MIN_ZOOM + 0.001}
              onClick={() => zoomAtPoint(zoom / 1.25, undefined, undefined, true)}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
                <line x1="3.5" y1="8" x2="12.5" y2="8" />
              </svg>
            </button>
            <button
              type="button"
              className="lb-zoom-btn mono"
              title="点击复位至 100% (0)"
              aria-label={`当前缩放 ${zoomPercent}%，点击复位`}
              onClick={() => resetView(true)}
            >
              {zoomPercent}%
            </button>
            <button
              type="button"
              className="lb-seg-btn lb-icon-btn"
              title="放大 (+)"
              aria-label="放大立绘"
              disabled={zoom >= MAX_ZOOM - 0.001}
              onClick={() => zoomAtPoint(zoom * 1.25, undefined, undefined, true)}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
                <line x1="3.5" y1="8" x2="12.5" y2="8" />
                <line x1="8" y1="3.5" x2="8" y2="12.5" />
              </svg>
            </button>
            <button
              type="button"
              className="lb-seg-btn lb-icon-btn"
              title="适应屏幕 (0)"
              aria-label="重置缩放与位置"
              onClick={() => resetView(true)}
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2.5 6V3.5a1 1 0 0 1 1-1H6" />
                <path d="M10 2.5h2.5a1 1 0 0 1 1 1V6" />
                <path d="M13.5 10v2.5a1 1 0 0 1-1 1H10" />
                <path d="M6 13.5H3.5a1 1 0 0 1-1-1V10" />
              </svg>
            </button>
          </div>
        </div>

        <div className="lb-actions">
          {downloadUrl && (
            <a
              className="lb-btn lb-btn-download"
              href={downloadUrl}
              download={downloadFilename}
              title="下载官方高清原图"
            >
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M8 2.5v7.5" />
                <path d="M5 7.5 8 10.5l3-3" />
                <path d="M3 13h10" />
              </svg>
              <span className="lb-btn-label">下载原图</span>
            </a>
          )}
          <button
            type="button"
            className="lb-btn lb-btn-close"
            title="关闭 (Esc)"
            aria-label="关闭立绘预览 (Esc)"
            onClick={onClose}
          >
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
              <line x1="3.5" y1="3.5" x2="12.5" y2="12.5" />
              <line x1="12.5" y1="3.5" x2="3.5" y2="12.5" />
            </svg>
          </button>
        </div>
      </header>

      <div
        ref={viewportRef}
        className={`lb-viewport${isZoomed ? ' is-zoomed' : ''}${isDragging ? ' is-dragging' : ''}`}
        onPointerDown={onViewportPointerDown}
        onPointerMove={onViewportPointerMove}
        onPointerUp={onViewportPointerUp}
        onPointerCancel={onViewportPointerUp}
        onDoubleClick={(e) => {
          if (transformRef.current.zoom > 1.15) {
            resetView(true)
          } else {
            zoomAtPoint(2.2, e.clientX, e.clientY, true)
          }
        }}
      >
        <span className="lb-reticle lb-reticle-tl" aria-hidden="true" />
        <span className="lb-reticle lb-reticle-tr" aria-hidden="true" />
        <span className="lb-reticle lb-reticle-bl" aria-hidden="true" />
        <span className="lb-reticle lb-reticle-br" aria-hidden="true" />

        <img
          ref={imgRef}
          src={imgSrc}
          alt={`${codeName} - ${activeItem.label}`}
          className={`lb-img${baseSize ? ' is-sized' : ''}${animateTransform ? ' is-smooth' : ''}`}
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget
            if (imgSrc && img.naturalWidth > 0 && img.naturalHeight > 0) {
              setImgError(false)
              setNaturalSize({ src: imgSrc, w: img.naturalWidth, h: img.naturalHeight })
            }
          }}
          onError={() => setImgError(true)}
          style={
            baseSize
              ? {
                  width: `${Math.round(baseSize.w * zoom)}px`,
                  height: `${Math.round(baseSize.h * zoom)}px`,
                  transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
                }
              : {
                  transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${zoom})`,
                }
          }
        />

        {hasMultiple && (
          <>
            <button
              type="button"
              className="lb-nav-arrow is-prev"
              aria-label="上一张立绘"
              title="上一张 (←)"
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={() => stepPortrait(-1)}
            >
              <svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="10 3.5 5.5 8 10 12.5" />
              </svg>
            </button>
            <button
              type="button"
              className="lb-nav-arrow is-next"
              aria-label="下一张立绘"
              title="下一张 (→)"
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={() => stepPortrait(1)}
            >
              <svg viewBox="0 0 16 16" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="6 3.5 10.5 8 6 12.5" />
              </svg>
            </button>
          </>
        )}

        <div className="lb-hint mono" aria-hidden="true">
          滚轮缩放 · 双击放大{isZoomed ? ' · 拖拽平移' : ''}{hasMultiple ? ' · ←/→ 切换' : ''} · ESC 退出
        </div>
      </div>

      {hasMultiple && (
        <footer className="lb-footer">
          <div ref={filmstripRef} className="lb-filmstrip" role="group" aria-label="切换立绘与时装">
            {items.map((item) => {
              const isActive = item.portrait_id === activePid
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`lb-filmstrip-btn${isActive ? ' is-active' : ''}${item.skin ? ' is-skin' : ''}`}
                  aria-pressed={isActive}
                  onClick={() => onSelectPortrait(item.portrait_id)}
                >
                  {item.skin && <span className="lb-skin-dot" aria-hidden="true" />}
                  <span>{item.label}</span>
                </button>
              )
            })}
          </div>
          <span className="lb-counter mono" aria-live="polite">
            {formatCounter(activeIndex, items.length)}
          </span>
        </footer>
      )}
      </div>
    </div>,
    document.body,
  )
}
