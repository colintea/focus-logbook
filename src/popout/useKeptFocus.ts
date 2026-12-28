import { type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react'
import { elementOf } from '../components/elementOf.ts'
import { focusIsLost } from '../components/focus.ts'

/** It takes up room on the screen, and can be reached. */
function isShown(element: Element | null): element is HTMLElement {
  return element !== null && element.isConnected && element.getClientRects().length > 0 && element.closest('[inert]') === null
}

/**
 * Keeps keyboard focus in the pop-out on something that shows (spec 6.8,
 * D-189). There more than on the card goes while it has focus: Undo when its
 * time is up or it was pressed in the other window, and in a small window half
 * of the timer. Then focus goes to the main button, or, where that has no
 * room, to the timer as a whole, where every key still works.
 *
 * Focus that was nowhere stays there: after a press beside everything, say.
 */
export function useKeptFocus(own: Window, root: RefObject<HTMLElement | null>): void {
  const last = useRef<Element | null>(null)

  const keep = useEffectEvent((): void => {
    const page = own.document
    if (root.current === null || last.current === null || (!focusIsLost(page) && isShown(page.activeElement))) {
      return
    }
    const primary = root.current.querySelector('[data-timer-primary]')
    ;(isShown(primary) ? primary : root.current).focus({ preventScroll: true })
  })

  // What had it may have gone with this render. TimerScreen, which this is a part of, still has the last word.
  useLayoutEffect(() => keep())

  useEffect(() => {
    const page = own.document
    const onFocusIn = ({ target }: FocusEvent): void => {
      last.current = elementOf(target)
    }
    const onFocusOut = ({ target, relatedTarget }: FocusEvent): void => {
      // Let go of, by a press beside it, and not because it went. In a window behind another one it still is the active element.
      if (relatedTarget === null && page.activeElement !== target && isShown(elementOf(target))) {
        last.current = null
      }
    }
    const onResize = (): void => keep()
    page.addEventListener('focusin', onFocusIn)
    page.addEventListener('focusout', onFocusOut)
    own.addEventListener('resize', onResize)
    return () => {
      page.removeEventListener('focusin', onFocusIn)
      page.removeEventListener('focusout', onFocusOut)
      own.removeEventListener('resize', onResize)
    }
  }, [own])
}
