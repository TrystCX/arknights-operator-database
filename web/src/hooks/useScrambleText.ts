import { useEffect, useState } from 'react'

const GLYPHS = '0123456789ABCDEF-/'

/**
 * 轻量终端字符解码 Hook（专用于英文/数字档案号，不用于中文正文）：
 * - prefers-reduced-motion 下直接返回原文
 * - 420ms 内由左至右锁定目标字符
 */
export function useScrambleText(targetText: string, durationMs = 420): string {
  const [display, setDisplay] = useState(targetText)

  useEffect(() => {
    if (!targetText) {
      setDisplay('')
      return
    }
    const reduced =
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced) {
      setDisplay(targetText)
      return
    }

    let rafId = 0
    const start = performance.now()
    const len = targetText.length

    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / durationMs)
      const lockedCount = Math.floor(progress * len)
      let out = ''
      for (let i = 0; i < len; i += 1) {
        const ch = targetText[i]
        if (i < lockedCount || ch === ' ' || ch === '/' || ch === '_') {
          out += ch
        } else {
          out += GLYPHS[(i * 7 + Math.floor(now / 32)) % GLYPHS.length]
        }
      }
      setDisplay(out)
      if (progress < 1) {
        rafId = requestAnimationFrame(tick)
      } else {
        setDisplay(targetText)
      }
    }

    rafId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafId)
  }, [targetText, durationMs])

  return display
}
