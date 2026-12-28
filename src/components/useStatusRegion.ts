import { useEffect, useState } from 'react'
import { SAY_AGAIN_MS, statusRegionNext, statusRegionSaid, statusRegionStart } from './statusRegion.ts'

/**
 * The text to put in a status region that is always in the page, for the
 * latest announcement and its count (statusRegion.ts): new words at once, and
 * words that repeat the last ones after the region has been empty for
 * SAY_AGAIN_MS, so they are read out again (D-107). `own` is the region's
 * window, if it isn't this one: this one's timeouts run late while it is out
 * of sight.
 */
export function useStatusRegion(text: string, count: number, own?: Window): string {
  const [region, setRegion] = useState(() => statusRegionStart({ text, count }))
  // Follows each new announcement during the render, as React advises for state that follows props.
  const next = statusRegionNext(region, { text, count })
  if (next !== region) {
    setRegion(next)
  }

  useEffect(() => {
    if (region.pending === null) {
      return undefined
    }
    // A newer announcement replaces this region, which clears the timeout and starts the wait again.
    const its = own ?? window
    const timeout = its.setTimeout(() => setRegion(statusRegionSaid), SAY_AGAIN_MS)
    return () => its.clearTimeout(timeout)
  }, [region, own])

  return next.text
}
