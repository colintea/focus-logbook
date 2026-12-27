import { type RefCallback, useCallback, useLayoutEffect, useRef } from 'react'
import { focusIsLost, focusPageTitle } from './focus.ts'

/** The ref of what can leave the page with focus in it (useFocusHeld): its cleanup runs while it is still there. */
export type HoldFocus = RefCallback<HTMLElement>

/**
 * Keeps focus from being lost with what had it (spec 6.8, D-182): what can go
 * gets the ref this returns, and focus that went with it moves to the page's
 * title.
 */
export function useFocusHeld(): HoldFocus {
  const wentAway = useRef(false)
  useLayoutEffect(() => {
    if (wentAway.current) {
      wentAway.current = false
      if (focusIsLost()) {
        focusPageTitle()
      }
    }
  })
  return useCallback(
    (element: HTMLElement) => () => {
      if (element.contains(document.activeElement)) {
        wentAway.current = true
      }
    },
    [],
  )
}
