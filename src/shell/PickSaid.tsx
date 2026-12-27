import { useSyncExternalStore } from 'react'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { useRowEditsSource } from '../storage/useRowEdits.ts'

/**
 * Reads out a pick in a finished session's tag list: "Reading chosen" (D-186).
 * In the shell, so it is there before the list opens and after it closes, on
 * every page, and in a tab without the timer, whose own status region speaks
 * for the card. A pick that says something at the bottom isn't read out here.
 */
export function PickSaid() {
  const { subscribe, getSnapshot } = useRowEditsSource()
  const saidNow = (): { readonly text: string; readonly count: number } => getSnapshot().said
  const { text, count } = useSyncExternalStore(subscribe, saidNow, saidNow)
  return (
    <p className="visually-hidden" role="status">
      {useStatusRegion(text, count)}
    </p>
  )
}
