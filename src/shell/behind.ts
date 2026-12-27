import { createContext, useContext, useState } from 'react'
import { useStatusRegion } from '../components/useStatusRegion.ts'

/**
 * Whether the page is behind distraction-free (D-188): still there, so it is
 * as you left it when you come back, but out of sight and out of reach.
 * Provided by the shell around the page.
 */
export const BehindContext = createContext(false)

/** For what on a page listens to the whole window: it hears nothing from behind. */
export function useIsBehind(): boolean {
  return useContext(BehindContext)
}

/**
 * A page's own status region. Behind distraction-free it is empty, and after
 * that it stays empty until there is something new: a region that comes back
 * with words in it could be read out again, and what the timer said meanwhile
 * was read out there (useSaidHere.ts).
 */
export function usePageStatusRegion(text: string, count: number): string {
  const isBehind = useIsBehind()
  const [saidBefore, setSaidBefore] = useState<number | null>(null)
  if (isBehind && saidBefore !== count) {
    setSaidBefore(count)
  }
  return useStatusRegion(isBehind || saidBefore === count ? '' : text, count)
}
