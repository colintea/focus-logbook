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

/**
 * The session log's snapshot and change listener, for a screen that must act
 * on a change before it re-renders: the tag picker closes when the tags stop
 * being readable, while focus is still inside it (D-107). And what a finished
 * task name is looked up in at that moment (D-178).
 */
export function useSessionLogSource(): Pick<SessionLog, 'getSnapshot' | 'subscribe' | 'earlierTasks'> {
  const { getSnapshot, subscribe, earlierTasks } = useLog()
  return { getSnapshot, subscribe, earlierTasks }
}

/**
 * What a page can ask of the session log: Use here (D-81), Try again (D-176),
 * a setting change from the old pop-out (D-121), and the mark that the Settings
 * page's Turn on asked for notifications (D-113). The switches in Settings go
 * through settingEdits.ts, tags through tagEdits.ts, and finished sessions
 * through rowEdits.ts.
 */
export function useSessionLogActions(): Pick<SessionLog, 'askForTimer' | 'tryAgain' | 'changeSetting' | 'markNotificationsAsked'> {
  const { askForTimer, tryAgain, changeSetting, markNotificationsAsked } = useLog()
  return { askForTimer, tryAgain, changeSetting, markNotificationsAsked }
}
