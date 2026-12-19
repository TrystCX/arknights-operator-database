import { useEffect } from 'react'

let lockCount = 0
let savedOverflow = ''
let savedPaddingRight = ''

/**
 * 基于引用计数的 body 滚动锁：支持多层弹层叠加，并补偿滚动条宽度防页面横向抖动。
 */
export function useBodyScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return
    if (lockCount === 0) {
      const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth
      const hasStableGutter = getComputedStyle(document.documentElement).scrollbarGutter === 'stable'
      savedOverflow = document.body.style.overflow
      savedPaddingRight = document.body.style.paddingRight
      document.body.style.overflow = 'hidden'
      // 仅在不支持 scrollbar-gutter: stable 的旧浏览器中补偿滚动条宽度，避免双重补偿导致反向缩窄
      if (!hasStableGutter && scrollbarWidth > 0) {
        const computedPr = parseFloat(getComputedStyle(document.body).paddingRight) || 0
        document.body.style.paddingRight = `${computedPr + scrollbarWidth}px`
      }
    }
    lockCount += 1
    return () => {
      lockCount = Math.max(0, lockCount - 1)
      if (lockCount === 0) {
        document.body.style.overflow = savedOverflow
        document.body.style.paddingRight = savedPaddingRight
      }
    }
  }, [locked])
}
