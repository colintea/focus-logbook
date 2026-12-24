import { type RefObject, useEffectEvent, useLayoutEffect } from 'react'
import { swallowNextClick } from './swallowNextClick.ts'

/**
 * The tag picker's popover (D-78, D-107): `root`, a popover="manual" element,
 * is shown in the top layer before the first paint, and a press outside it
 * calls `onDismiss` and swallows the click it makes, so the press does nothing
 * else. The page renders the popover only while it is open. Not for "Just this
 * once", where that press does what it is on (D-177).
 */
export function useTopLayerPopover(root: RefObject<HTMLElement | null>, onDismiss: () => void): void {
  const dismiss = useEffectEvent(() => onDismiss())

  useLayoutEffect(() => {
    const element = root.current
    if (element === null) {
      return
    }
    // Before the first paint, so it never shows in the page's flow. Strict
    // mode runs this twice; taking it out of the page hides it again.
    if (!element.matches(':popover-open')) {
      element.showPopover()
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && element.contains(event.target)) {
        return
      }
      swallowNextClick()
      dismiss()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    return () => window.removeEventListener('pointerdown', onPointerDown, true)
  }, [root])
}
