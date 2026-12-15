import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'

interface Options {
  disabled?: boolean
  delayMs?: number
  moveThresholdPx?: number
  onInclude: () => void
  onExclude: () => void
}

/**
 * 触屏长按触发排除 + 桌面端左键包含/右键排除统一处理器：
 * - 触屏按住 450ms（位移 <= 10px）触发排除，并阻止抬手后补发的 click/contextmenu 误取消
 * - 桌面端鼠标走标准 onClick / onContextMenu，零延迟、零干扰
 */
export function useLongPressExclude({
  disabled = false,
  delayMs = 450,
  moveThresholdPx = 10,
  onInclude,
  onExclude,
}: Options) {
  const timerRef = useRef<number | null>(null)
  const startPosRef = useRef<{ x: number; y: number } | null>(null)
  const triggeredRef = useRef(false)
  const lastTouchExcludeAtRef = useRef(0)

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    startPosRef.current = null
  }

  useEffect(() => clearTimer, [])

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (disabled || e.pointerType === 'mouse') return
    clearTimer()
    triggeredRef.current = false
    startPosRef.current = { x: e.clientX, y: e.clientY }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      startPosRef.current = null
      triggeredRef.current = true
      lastTouchExcludeAtRef.current = Date.now()
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(15)
      }
      onExclude()
    }, delayMs)
  }

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    if (!startPosRef.current || timerRef.current === null) return
    const dx = e.clientX - startPosRef.current.x
    const dy = e.clientY - startPosRef.current.y
    if (dx * dx + dy * dy > moveThresholdPx * moveThresholdPx) {
      clearTimer()
    }
  }

  const onPointerUp = () => {
    clearTimer()
  }

  const onPointerCancel = () => {
    triggeredRef.current = false
    clearTimer()
  }

  const onClick = (e: MouseEvent<HTMLElement>) => {
    if (triggeredRef.current) {
      triggeredRef.current = false
      e.preventDefault()
      e.stopPropagation()
      return
    }
    if (!disabled) onInclude()
  }

  const onContextMenu = (e: MouseEvent<HTMLElement>) => {
    e.preventDefault()
    if (Date.now() - lastTouchExcludeAtRef.current < 800) return
    if (!disabled) onExclude()
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onClick,
    onContextMenu,
  }
}
