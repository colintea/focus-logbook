import { useContext, useSyncExternalStore } from 'react'
import type { TimerStore } from '../timer/timerStore.ts'
import { TimerStoreContext } from '../timer/useTimer.ts'
import { createRowEdits, type RowEdits, type RowEditsSnapshot } from './rowEdits.ts'
import type { SessionLog } from './sessionLog.ts'
import { SessionLogContext } from './useSessionLog.ts'

/** One for each session log, and so one for the app: what you typed in a row outlives the page it was typed on. */
const edits = new WeakMap<SessionLog, RowEdits>()

function editsFor(log: SessionLog, timer: TimerStore): RowEdits {
  const known = edits.get(log)
  if (known !== undefined) {
    return known
  }
  const made = createRowEdits(log, timer)
  edits.set(log, made)
  return made
}

/** What is done in the finished rows (rowEdits.ts), without following it: the message at the bottom listens itself. */
export function useRowEditsSource(): RowEdits {
  const log = useContext(SessionLogContext)
  const timer = useContext(TimerStoreContext)
  if (log === null || timer === null) {
    throw new Error('useRowEdits must be used inside TimerProvider and SessionLogProvider.')
  }
  return editsFor(log, timer)
}

/** The same, with what is typed and not saved yet, and the row you are typing in, as they are now. */
export function useRowEdits(): { readonly snapshot: RowEditsSnapshot; readonly rows: RowEdits } {
  const rows = useRowEditsSource()
  const snapshot = useSyncExternalStore(rows.subscribe, rows.getSnapshot, rows.getSnapshot)
  return { snapshot, rows }
}
