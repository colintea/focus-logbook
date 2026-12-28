import { useCallback, useEffect, useRef, useState } from 'react'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { useTimer } from '../timer/useTimer.ts'
import { LINE_WAIT_MS, saidAtStart, saidStep, timerSays } from './timerSays.ts'

export interface SaidHere {
  /** For the shell's region. */
  readonly text: string
  /** Says something of the shell's own there. The same function each time. */
  readonly say: (text: string) => void
}

/**
 * Follows the timer for the one region that reads out what it says in this
 * window (timerSays.ts; D-190). `isPauseLineShown`: the line about an hour on
 * pause shows, and is read out from the region for trouble.
 */
export function useSaidHere(isPauseLineShown: boolean): SaidHere {
  const { store } = useTimer()
  const [said, setSaid] = useState(() => saidAtStart(store.getSnapshot()))
  if (isPauseLineShown && said.waits !== null) {
    setSaid(saidStep(said, { type: 'line_shows' })) // Worked out while rendering, so its time can't be up in between.
  }

  // What the timer last said that was taken in, from the first render on: nothing in between is missed.
  const seen = useRef(store.getSnapshot())
  useEffect(() => {
    const follow = (): void => {
      const after = store.getSnapshot()
      const event = timerSays(seen.current, after)
      seen.current = after
      if (event !== null) {
        setSaid((last) => saidStep(last, event))
      }
    }
    follow()
    return store.subscribe(follow)
  }, [store])

  const { waits } = said
  useEffect(() => {
    if (waits === null) {
      return undefined
    }
    const timeout = window.setTimeout(() => setSaid((last) => saidStep(last, { type: 'time_up' })), LINE_WAIT_MS)
    return () => window.clearTimeout(timeout)
  }, [waits])

  const say = useCallback((text: string): void => setSaid((last) => saidStep(last, { type: 'say', text })), [])
  return { text: useStatusRegion(said.text, said.count), say }
}
