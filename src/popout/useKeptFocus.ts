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
  // On its way from one thing to another, when it is on neither: leaving the note draws all of this again.
  const isMoving = useRef(false)

  const keep = useEffectEvent((): void => {
    const page = own.document
    if (root.current === null || last.current === null || isMoving.current) {
      return
    }
    // What had it still shows: you pressed beside it, and it didn't go.
    if (isShown(focusIsLost(page) ? last.current : page.activeElement)) {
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
      isMoving.current = false
      last.current = elementOf(target)
    }
    const onFocusOut = ({ relatedTarget }: FocusEvent): void => {
      isMoving.current = relatedTarget !== null
      // Only after this is it clear why: the browser says so before what had it has gone, too.
      own.setTimeout(() => {
        isMoving.current = false
        keep()
        if (focusIsLost(page)) {
          last.current = null
        }
      })
    }
    const onResize = (): void => keep()
    // Before anything in the page hears of it, and draws.
    page.addEventListener('focusin', onFocusIn, true)
    page.addEventListener('focusout', onFocusOut, true)
    own.addEventListener('resize', onResize)
    return () => {
      page.removeEventListener('focusin', onFocusIn, true)
      page.removeEventListener('focusout', onFocusOut, true)
      own.removeEventListener('resize', onResize)
    }
  }, [own])
}
