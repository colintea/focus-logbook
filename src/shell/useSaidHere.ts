import { useEffect, useRef, useState } from 'react'
import { SAY_AGAIN_MS } from '../components/statusRegion.ts'
import { useTimer } from '../timer/useTimer.ts'

/** What the shell's own region for the timer holds: the words, and how many times it said something. */
interface Said {
  readonly text: string
  readonly count: number
}

export interface SaidHere extends Said {
  readonly say: (text: string) => void
  /** Says again what Today's region only just got, before the page goes behind: it can be too soon for it to have been read. */
  readonly sayLastAgain: () => void
}

/**
 * What is read out in distraction-free (D-188): that it is on or off, and
 * everything the timer says there. Today's own region is out of sight with the
 * page, and one that came with the new layout wouldn't read what it starts
 * with, so this one is in the shell and always there.
 */
export function useSaidHere(on: boolean): SaidHere {
  const { store } = useTimer()
  const [said, setSaid] = useState<Said>({ text: '', count: 0 })
  const say = (text: string): void => setSaid(({ count }) => ({ text, count: count + 1 }))
  const last = useRef({ text: '', at: -Infinity })

  useEffect(() => {
    let before = store.getSnapshot().announcementCount
    return store.subscribe(() => {
      const { announcement, announcementCount } = store.getSnapshot()
      if (announcementCount === before) {
        return
      }
      before = announcementCount
      last.current = { text: announcement, at: performance.now() }
      if (on) {
        setSaid(({ count }) => ({ text: announcement, count: count + 1 }))
      }
    })
  }, [store, on])

  function sayLastAgain(): void {
    const { text, at } = last.current
    if (performance.now() - at < SAY_AGAIN_MS) {
      say(text)
    }
  }

  return { ...said, say, sayLastAgain }
}
