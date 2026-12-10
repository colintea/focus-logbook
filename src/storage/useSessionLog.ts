import { createContext, useContext, useSyncExternalStore } from 'react'
import type { SessionLog, SessionLogSnapshot } from './sessionLog.ts'

/** The app's one session log, provided by SessionLogProvider around the whole app. */
export const SessionLogContext = createContext<SessionLog | null>(null)

function useLog(): SessionLog {
  const log = useContext(SessionLogContext)
  if (log === null) {
    throw new Error('useSessionLog must be used inside SessionLogProvider.')
  }
  return log
}

/** Storage as it is now: the status, Today's total, whether a session is waiting to be saved, and which tab runs the timer. */
export function useSessionLog(): SessionLogSnapshot {
  const log = useLog()
  // The server snapshot (the smoke tests' server renders) is the log's current snapshot.
  return useSyncExternalStore(log.subscribe, log.getSnapshot, log.getSnapshot)
}

/** What the page can ask of the session log: Use here (D-81). */
export function useSessionLogActions(): Pick<SessionLog, 'askForTimer'> {
  return { askForTimer: useLog().askForTimer }
}
