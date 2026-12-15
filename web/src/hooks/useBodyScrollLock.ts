import { useEffect } from 'react'

let lockCount = 0
let savedOverflow = ''

/**
 * 基于引用计数的 body 滚动锁：支持多层弹层叠加而不互相踩踏解锁。
 */
export function useBodyScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return
    if (lockCount === 0) {
      savedOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
    }
    lockCount += 1
    return () => {
      lockCount = Math.max(0, lockCount - 1)
      if (lockCount === 0) {
        document.body.style.overflow = savedOverflow
      }
    }
  }, [locked])
}
