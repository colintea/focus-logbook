import { type RefObject, useEffectEvent, useLayoutEffect } from 'react'

/**
 * Swallows the click that ends a press outside the popover, so the press only
 * closes it: a click on Start doesn't start the timer, and a click on a link
 * doesn't follow it. Focus still moves where the press put it (D-77, D-78).
 * A press that ends without a click (a drag, a right click) leaves nothing
 * behind: the next press or key clears it.
 */
function swallowNextClick(): void {
  const swallow = (event: Event): void => {
    event.preventDefault()
    event.stopPropagation()
    clear()
  }
  const clear = (): void => {
    window.removeEventListener('click', swallow, true)
    window.removeEventListener('auxclick', swallow, true)
    window.removeEventListener('pointerdown', clear, true)
    window.removeEventListener('keydown', clear, true)
  }
  // Listeners added during this press's own pointerdown don't hear it.
  window.addEventListener('click', swallow, true)
  window.addEventListener('auxclick', swallow, true)
  window.addEventListener('pointerdown', clear, true)
  window.addEventListener('keydown', clear, true)
}

/**
 * The popover shell's part that every popover shares (D-78): `root`, a
 * popover="manual" element, is shown in the top layer before the first paint,
 * and a press outside it calls `onDismiss` and swallows the click it makes,
 * so the press does nothing else. The page renders the popover only while it
 * is open. The tag picker uses this alone, with its own keys (D-107).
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
