import { TAB_CHANNEL, type TabDevice } from '../tabs/tabCoordinator.ts'
import { DB_VERSION } from './db.ts'

/**
 * The browser's parts for the one-tab rule (D-81), and the database version
 * this code opens, which Use here carries (D-95): DB_VERSION, so each
 * upgrade (version 5 in slice 10a, D-114) turns the tabs before it away.
 * Web Locks exist only in secure contexts (HTTPS, or localhost): elsewhere
 * navigator.locks is missing, and the tab runs the timer without
 * coordination (D-88).
 */
export function browserTabs(): TabDevice {
  const hasNavigator = typeof navigator !== 'undefined'
  return {
    locks: hasNavigator && 'locks' in navigator ? navigator.locks : undefined,
    openChannel: () => (typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(TAB_CHANNEL)),
    databaseVersion: DB_VERSION,
  }
}
