/**
 * 莱茵生命断裂 ∞ +/- 主徽标（原创几何矢量重构）：
 * - 右上交叉处保留 2.75% 结构断口
 * - 外环与内符号线宽比严格为 26 : 15
 */
export function RhineEmblem({ width = 34, className }: { width?: number; className?: string }) {
  const height = Math.round((width * 185) / 310)
  return (
    <svg
      className={className}
      width={width}
      height={height}
      viewBox="0 0 310 185"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <path
        d="M84 42 C45 42 22 66 22 92.5 C22 119 45 143 84 143 C119 143 139 116 155 92.5 C171 69 191 42 226 42 C265 42 288 66 288 92.5 C288 119 265 143 226 143 C191 143 171 116 155 92.5 C139 69 119 42 84 42 Z"
        stroke="currentColor"
        strokeWidth="26"
        strokeLinecap="butt"
        pathLength="1"
        strokeDasharray="0.9725 0.0275"
        strokeDashoffset="-0.211"
      />
      <path d="M84 72 V113 M63.5 92.5 H104.5" stroke="currentColor" strokeWidth="15" strokeLinecap="square" />
      <path d="M205.5 92.5 H246.5" stroke="currentColor" strokeWidth="15" strokeLinecap="square" />
    </svg>
  )
}
