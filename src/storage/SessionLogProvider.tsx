import { type ReactNode, useContext, useEffect, useState } from 'react'
import { TAB_CHANNEL, type TabDevice } from '../tabs/tabCoordinator.ts'
import { TimerStoreContext } from '../timer/useTimer.ts'
import { DB_VERSION, openLogbook } from './db.ts'
import { createSessionLog } from './sessionLog.ts'
import { SessionLogContext } from './useSessionLog.ts'

/**
 * The browser's parts for the one-tab rule (D-81), and the database version
 * this code opens, which Use here carries (D-95). Web Locks exist only in
 * secure contexts (HTTPS, or localhost): elsewhere navigator.locks is
 * missing, and the tab runs the timer without coordination (D-88).
 */
function browserTabs(): TabDevice {
  const hasNavigator = typeof navigator !== 'undefined'
  return {
    locks: hasNavigator && 'locks' in navigator ? navigator.locks : undefined,
    openChannel: () => (typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(TAB_CHANNEL)),
    databaseVersion: DB_VERSION,
  }
}

/**
 * Keeps the timer and its counted sessions in this browser for the whole app
 * (D-85, D-86), and decides whether this tab runs the timer (D-81, D-88).
 * Sits inside TimerProvider and follows its timer store; the timer itself
 * knows nothing about storage. The database opens after the first render.
 */
export function SessionLogProvider({ children }: { children: ReactNode }) {
  const timer = useContext(TimerStoreContext)
  if (timer === null) {
    throw new Error('SessionLogProvider must be used inside TimerProvider.')
  }
  const [log] = useState(() =>
    createSessionLog({
      timer,
      open: ({ onClosed, onBlocked }) => openLogbook({ onClosed, onBlocked }),
      // Missing in insecure contexts and some browsers; then persistent storage is never requested (D-83).
      storageManager: typeof navigator === 'undefined' ? undefined : navigator.storage,
      now: () => Date.now(),
      tabs: browserTabs(),
    }),
  )

  useEffect(() => log.start(), [log])

  return <SessionLogContext value={log}>{children}</SessionLogContext>
}
