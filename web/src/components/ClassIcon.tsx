/** 8 大职业极简几何图标（无外链，单色随上下文继承） */
export function ClassIcon({ profession, size = 14 }: { profession: string; size?: number }) {
  const paths: Record<string, string> = {
    先锋: 'M4 13L12 3L10 13H4ZM11 13L14 7L14 13H11Z',
    近卫: 'M3 13L12 2L14 4L6 13H3ZM9 10L13 14L11 14L8 11',
    重装: 'M3 3H13V8.5C13 11.4 10.6 13.4 8 14.5C5.4 13.4 3 11.4 3 8.5V3Z',
    狙击: 'M8 2V5M8 11V14M2 8H5M11 8H14M8 5.2A2.8 2.8 0 1 0 8 10.8A2.8 2.8 0 1 0 8 5.2Z',
    术师: 'M8 2L14 8L8 14L2 8L8 2ZM8 5.5L10.5 8L8 10.5L5.5 8L8 5.5Z',
    医疗: 'M6 2H10V6H14V10H10V14H6V10H2V6H6V2Z',
    辅助: 'M8 2L13.5 12H2.5L8 2ZM8 6.5L5.6 10.5H10.4L8 6.5Z',
    特种: 'M2 5L8 2L14 5L8 8L2 5ZM2 9.5L8 12.5L14 9.5',
  }
  const d = paths[profession] ?? 'M4 4H12V12H4Z'
  const isStroke = profession === '狙击' || profession === '特种'
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      aria-hidden="true"
      fill={isStroke ? 'none' : 'currentColor'}
      stroke={isStroke ? 'currentColor' : 'none'}
      strokeWidth={isStroke ? 1.5 : 0}
    >
      <path d={d} />
    </svg>
  )
}
