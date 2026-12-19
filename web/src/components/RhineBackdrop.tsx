/**
 * 全屏现代平面精密矢量装饰：
 * 1px–1.25px 清晰几何圆弧、双同心轨道圆与细十字标尺锚点（无模糊柔焦，极低不透明度不干扰正文阅读）。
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
      {/* 精密大跨度几何圆弧 */}
      <path d="M-180 740 C160 610 310 230 590 -90" stroke="currentColor" strokeWidth="1.25" />
      <path d="M1580 -80 C1370 290 1750 720 1510 1140" stroke="currentColor" strokeWidth="1.25" />

      {/* 右下双同心精密轨道圆 */}
      <circle cx="1460" cy="660" r="340" stroke="currentColor" strokeWidth="1" />
      <circle cx="1460" cy="660" r="356" stroke="currentColor" strokeWidth="1" strokeDasharray="4 6" />
      <circle cx="1460" cy="660" r="196" stroke="currentColor" strokeWidth="1" />

      {/* 细十字标尺锚点 */}
      <g stroke="currentColor" strokeWidth="1">
        <line x1="1450" y1="660" x2="1470" y2="660" />
        <line x1="1460" y1="650" x2="1460" y2="670" />
        <line x1="252" y1="168" x2="268" y2="168" />
        <line x1="260" y1="160" x2="260" y2="176" />
        <line x1="1112" y1="660" x2="1128" y2="660" />
        <line x1="1120" y1="652" x2="1120" y2="668" />
        <line x1="1460" y1="312" x2="1460" y2="328" />
        <line x1="1452" y1="320" x2="1468" y2="320" />
      </g>
    </svg>
  )
}
