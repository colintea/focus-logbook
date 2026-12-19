import { type ReactNode, useContext, useEffect, useState } from 'react'
import { PopOutContext } from '../popout/usePopOut.ts'
import { SessionLogContext } from '../storage/useSessionLog.ts'
import { browserAlertPage, startAlerter } from '../timer/alerter.ts'
import { pageNotifier, webAudioPlayer } from '../timer/alertDevice.ts'
import { settingsInEffect } from '../timer/settings.ts'
import { TimerStoreContext } from '../timer/useTimer.ts'
import { AlertsContext, type AlertDevices } from './useAlerts.ts'

/**
 * The end-of-session alert for the whole app (spec 6.2; D-111 to D-113):
 * the chime and the desktop notification, run by the alerter (alerter.ts)
 * against the timer store, with the Chime setting and whether notifications
 * were asked for from the session log, and whether the pop-out is open
 * (D-120). Sits inside SessionLogProvider and PopOutProvider. The
 * chime player and the notifier are also given to the Settings page.
 */
export function AlertsProvider({ children }: { children: ReactNode }) {
  const timer = useContext(TimerStoreContext)
  const log = useContext(SessionLogContext)
  // Without a PopOutProvider there is no pop-out, so it is never open.
  const popOut = useContext(PopOutContext)
  const popOutOpen = popOut?.isOpen
  if (timer === null || log === null) {
    throw new Error('AlertsProvider must be used inside TimerProvider and SessionLogProvider.')
  }
  const [devices] = useState<AlertDevices>(() => ({ player: webAudioPlayer(), notifier: pageNotifier() }))

  useEffect(
    () =>
      startAlerter({
        timer,
        chimeOn: () => settingsInEffect(log.getSnapshot()).chime,
        notificationsAsked: () => log.getSnapshot().notificationsAsked,
        markNotificationsAsked: () => log.markNotificationsAsked(),
        popOutOpen: () => popOutOpen?.() ?? false,
        player: devices.player,
        notifier: devices.notifier,
        page: browserAlertPage(),
      }),
    [timer, log, devices, popOutOpen],
  )

  return <AlertsContext value={devices}>{children}</AlertsContext>
}
