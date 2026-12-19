import { type ReactNode, useContext, useEffect, useState } from 'react'
import { TimerStoreContext } from '../timer/useTimer.ts'
import { browserTabs } from './browserTabs.ts'
import { openLogbook } from './db.ts'
import { createSessionLog } from './sessionLog.ts'
import { SessionLogContext } from './useSessionLog.ts'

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
