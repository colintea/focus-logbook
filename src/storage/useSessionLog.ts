import { createContext, useContext, useSyncExternalStore } from 'react'
import type { SessionLog, SessionLogSnapshot } from './sessionLog.ts'

/** The app's one session log, provided by SessionLogProvider around the whole app. */
export const SessionLogContext = createContext<SessionLog | null>(null)

/** Storage as it is now: the status, Today's total and whether a session is waiting to be saved. */
export function useSessionLog(): SessionLogSnapshot {
  const log = useContext(SessionLogContext)
  if (log === null) {
    throw new Error('useSessionLog must be used inside SessionLogProvider.')
  }
  // The server snapshot (the smoke tests' server renders) is the log's current snapshot.
  return useSyncExternalStore(log.subscribe, log.getSnapshot, log.getSnapshot)
}
