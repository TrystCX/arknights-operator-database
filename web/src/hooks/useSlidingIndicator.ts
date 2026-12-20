import { useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'

/**
 * 轻量 GPU 滑动指示器 Hook（替代 motion layoutId）：
 * - 基于同坐标系 offsetLeft / offsetWidth，完全免疫 html { zoom } 缩放误差
 * - 仅驱动 transform: translate3d(...) scaleX(...)（零 Layout / 零第三方包体）
 */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  activeKey: string,
  opts?: { selector?: string; insetX?: number },
): CSSProperties {
  const selector = opts?.selector ?? '.active'
  const insetX = opts?.insetX ?? 0
  const [geom, setGeom] = useState<{ left: number; width: number; ready: boolean; animated: boolean }>({
    left: 0,
    width: 0,
    ready: false,
    animated: false,
  })
  const hasMeasuredRef = useRef(false)

  useLayoutEffect(() => {
    const container = containerRef.current
    if (!container) return

    const measure = (allowAnimate: boolean) => {
      const target = container.querySelector<HTMLElement>(selector)
      if (!target) {
        setGeom((prev) => (prev.ready ? { ...prev, ready: false } : prev))
        return
      }
      const left = target.offsetLeft + insetX
      const width = Math.max(0, target.offsetWidth - insetX * 2)
      const animated = allowAnimate && hasMeasuredRef.current
      hasMeasuredRef.current = true
      setGeom((prev) => {
        if (prev.ready && prev.left === left && prev.width === width && prev.animated === animated) return prev
        return { left, width, ready: true, animated }
      })
    }

    measure(true)

    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measure(false))
    ro.observe(container)
    return () => ro.disconnect()
  }, [containerRef, activeKey, selector, insetX])

  if (!geom.ready) {
    return { opacity: 0, transform: 'translate3d(0, 0, 0) scaleX(0)' }
  }
  return {
    opacity: 1,
    transform: `translate3d(${geom.left}px, 0, 0) scaleX(${geom.width})`,
    transition: geom.animated ? undefined : 'none',
  }
}
