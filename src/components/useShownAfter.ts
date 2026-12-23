import { useEffect, useState } from 'react'

/** True once `active` has stayed true for `delayMs`, and false again as soon as it isn't. */
export function useShownAfter(active: boolean, delayMs: number): boolean {
  const [elapsed, setElapsed] = useState(false)
  useEffect(() => {
    if (!active) {
      return undefined
    }
    const timeout = window.setTimeout(() => setElapsed(true), delayMs)
    return () => {
      window.clearTimeout(timeout)
      setElapsed(false)
    }
  }, [active, delayMs])
  return active && elapsed
}
