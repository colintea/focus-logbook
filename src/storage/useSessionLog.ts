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
 * What a page can ask of the session log: Use here (D-81), the tag changes
 * from the tag picker and the Tags page (D-101, D-102), the saved timer
 * record's session tag for the Tags page's delete confirmation (D-102), and
 * a setting change from the Settings page (D-114), and the mark that the
 * Settings page's Turn on asked for notifications (D-113).
 */
export function useSessionLogActions(): Pick<
  SessionLog,
  'askForTimer' | 'tryAgain' | 'addTag' | 'renameTag' | 'deleteTag' | 'readSessionTag' | 'changeSetting' | 'markNotificationsAsked'
> {
  const { askForTimer, tryAgain, addTag, renameTag, deleteTag, readSessionTag, changeSetting, markNotificationsAsked } = useLog()
  return { askForTimer, tryAgain, addTag, renameTag, deleteTag, readSessionTag, changeSetting, markNotificationsAsked }
}
