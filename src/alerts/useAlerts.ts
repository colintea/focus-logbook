import { createContext, useContext, useSyncExternalStore } from 'react'
import type { NotificationState } from '../timer/alerts.ts'
import type { ChimePlayer, Notifier } from '../timer/alertDevice.ts'

/** This tab's chime player and notifier (D-112, D-113), provided by AlertsProvider around the whole app. */
export interface AlertDevices {
  readonly player: ChimePlayer
  readonly notifier: Notifier
}

export const AlertsContext = createContext<AlertDevices | null>(null)

/** The chime player and the notifier, for the Settings page's Play the chime and Turn on. */
export function useAlerts(): AlertDevices {
  const devices = useContext(AlertsContext)
  if (devices === null) {
    throw new Error('useAlerts must be used inside AlertsProvider.')
  }
  return devices
}

/**
 * The notification permission as it is now, following a change made in the
 * browser's site settings without a reload (D-113).
 */
export function useNotificationPermission(notifier: Notifier): NotificationState {
  // The server snapshot (the smoke tests' server renders) is the same: 'unsupported' there.
  return useSyncExternalStore(notifier.watchPermission, notifier.permission, notifier.permission)
}
