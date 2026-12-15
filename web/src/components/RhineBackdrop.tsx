/**
 * 全屏柔焦流体贝塞尔曲线 + 2px 半径差双同心光学圆：
 * 使用 CSS 合成层 filter: blur(...) 外扩 inset: -12px，避免 Chrome SVG feGaussianBlur 硬边缘截断。
 */
export function RhineBackdrop() {
  return (
    <svg
      className="rl-curve-backdrop"
      viewBox="0 0 1920 1080"
      preserveAspectRatio="xMidYMid slice"
      fill="none"
      aria-hidden="true"
    >
      <path d="M-210 705 C140 590 290 220 568 -113" stroke="currentColor" strokeWidth="3" />
      <path d="M1560 -80 C1340 280 1760 720 1498 1130" stroke="currentColor" strokeWidth="3" />
      <circle cx="1450" cy="648" r="346" stroke="currentColor" strokeWidth="2.5" />
      <circle cx="1450" cy="648" r="348" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}
