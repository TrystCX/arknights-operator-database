import { useEffect, useRef, useState, type ReactNode } from 'react'

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * 独立滚动数字滚轮（纯 CSS GPU translate3d，零外部动效库开销）
 * - 仅变动的数位以莱茵机械阻尼纵向滚转到位
 * - 严格 tabular-nums 等宽对齐，响应 prefers-reduced-motion
 */
export function RollingNumber({ value, className }: { value: number; className?: string }) {
  const str = String(Math.max(0, Math.round(value)))

  if (prefersReducedMotion()) {
    return <span className={`num ${className ?? ''}`.trim()}>{str}</span>
  }

  return (
    <span className={`rl-rolling-num num ${className ?? ''}`.trim()} aria-label={str}>
      {str.split('').map((ch, idx) => {
        const digit = Number(ch)
        // 从右往左锚定位权，确保 443 -> 18 时个位/十位连续滚转而不跳位
        const placeKey = str.length - 1 - idx
        if (Number.isNaN(digit)) {
          return (
            <span key={`sep-${placeKey}`} className="rl-rolling-sep" aria-hidden="true">
              {ch}
            </span>
          )
        }
        return (
          <span key={`d-${placeKey}`} className="rl-rolling-col" aria-hidden="true">
            <span
              className="rl-rolling-track"
              style={{ transform: `translate3d(0, ${-digit * 10}%, 0)` }}
            >
              {DIGITS.map((d) => (
                <span key={d} className="rl-rolling-digit">
                  {d}
                </span>
              ))}
            </span>
          </span>
        )
      })}
    </span>
  )
}

/**
 * 莱茵平滑折叠容器（纯 CSS grid-template-rows: 0fr -> 1fr + @starting-style）
 * - 告别 JS 逐帧改 height，展开首帧即由浏览器原生过渡
 * - 收起完成后自动卸载子树，保持 DOM 轻量，过程可随时打断
 */
export function RhineCollapse({
  open,
  contentKey,
  className,
  children,
}: {
  open: boolean
  contentKey?: string
  className?: string
  children: ReactNode
}) {
  const [rendered, setRendered] = useState(open)
  const [prevOpen, setPrevOpen] = useState(open)
  const [animateEnter, setAnimateEnter] = useState(false)
  const closeTimerRef = useRef<number | null>(null)

  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setRendered(true)
      setAnimateEnter(true)
    } else if (prefersReducedMotion()) {
      setRendered(false)
    }
  }

  useEffect(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (!open && rendered) {
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null
        setRendered(false)
      }, 230)
    }
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current)
        closeTimerRef.current = null
      }
    }
  }, [open, rendered])

  if (!rendered) return null

  return (
    <div
      className={`rl-collapse-grid${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}
      data-open={open ? 'true' : 'false'}
      data-animate-in={animateEnter ? 'true' : 'false'}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && !open) {
          if (closeTimerRef.current !== null) {
            window.clearTimeout(closeTimerRef.current)
            closeTimerRef.current = null
          }
          setRendered(false)
        }
      }}
    >
      <div className="rl-collapse-inner" key={contentKey}>
        {children}
      </div>
    </div>
  )
}

/**
 * 干员详情观察窗精密基准标尺线（纯 CSS stroke-dashoffset 硬件加速描边，落定静止零发光）
 */
export function HeroCalibratorSvg() {
  return (
    <svg
      className="hero-calibrator-svg"
      viewBox="0 0 640 120"
      fill="none"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      {/* 顶部水平精密标尺折线 */}
      <path
        className="hero-cal-line hero-cal-main"
        d="M 12 14 H 196 L 208 26 H 628"
        stroke="currentColor"
        strokeWidth="1"
        pathLength={1}
      />
      {/* 左侧刻度锚点 */}
      <path
        className="hero-cal-line hero-cal-tick-l"
        d="M 12 8 V 20 M 6 14 H 18"
        stroke="currentColor"
        strokeWidth="1"
        pathLength={1}
      />
      {/* 右侧终点刻度 */}
      <path
        className="hero-cal-line hero-cal-tick-r"
        d="M 628 20 V 32 M 616 26 H 628"
        stroke="currentColor"
        strokeWidth="1"
        pathLength={1}
      />
      {/* 橙色锚点方块 */}
      <rect
        className="hero-cal-dot"
        x="194"
        y="12"
        width="4"
        height="4"
        fill="var(--rl-accent-signal)"
      />
    </svg>
  )
}
