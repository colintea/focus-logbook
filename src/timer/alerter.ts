/**
 * Runs the end-of-session alert in the tab (spec 6.2; D-111 to D-113). Plain
 * TypeScript that follows the timer store, like the session log, so tests
 * drive it with a store on their own clock and fake devices.
 *
 * - Each run end the store reports is put to the alert rule (alertFor) once,
 *   with the Chime setting, the notification permission, whether the tab
 *   has focus and whether the pop-out is open at that moment (D-120); then the chime plays and the notification
 *   shows as it says. Only the tab running the timer has run ends to report
 *   (D-81), so only it alerts.
 * - A Start or a Resume (runStartedBy) unlocks the audio, from inside that
 *   click or key press. A Start also closes the last notification and, the
 *   first time on this device, asks for the notification permission
 *   (shouldAskAtStart): synchronously, so the browser still sees the press.
 * - The first click or key press after the page loads unlocks the audio too,
 *   so the chime can play after a reload with a timer running (D-112).
 * - Coming back to the tab (focus, or visible again) closes the notification.
 */

import { alertFor, endingKind, notificationText, runStartedBy, shouldAskAtStart } from './alerts.ts'
import type { ChimePlayer, Notifier } from './alertDevice.ts'
import { chimeTones } from './chime.ts'
import type { TimerSnapshot, TimerStore } from './timerStore.ts'

/** The page around the alerter (window and document in the app). */
export interface AlertPage {
  /** document.hasFocus(): the Logbook tab is the one you are using. */
  readonly hasFocus: () => boolean
  /** Calls `listener` when you come back to the tab: it gets focus, or becomes visible. Returns the function that stops it. */
  readonly onReturn: (listener: () => void) => () => void
  /** Calls `listener` once, at the first click, tap or key press on the page. Returns the function that stops it. */
  readonly onFirstPress: (listener: () => void) => () => void
}

export interface AlerterOptions {
  readonly timer: Pick<TimerStore, 'getSnapshot' | 'subscribe'>
  /** The Chime setting in effect now (D-114): off is mute. */
  readonly chimeOn: () => boolean
  /** Has Logbook asked for the notification permission on this device? Null while that isn't known (D-113). */
  readonly notificationsAsked: () => boolean | null
  /** Records that it asked, at once in memory and then in the meta store (D-113). */
  readonly markNotificationsAsked: () => void
  /** Is the pop-out mini timer open now (D-120)? While it is, no notification is shown; the chime still plays. */
  readonly popOutOpen: () => boolean
  readonly player: ChimePlayer
  readonly notifier: Notifier
  readonly page: AlertPage
}

/** Starts the alerter. Returns the function that stops it. */
export function startAlerter({
  timer,
  chimeOn,
  notificationsAsked,
  markNotificationsAsked,
  popOutOpen,
  player,
  notifier,
  page,
}: AlerterOptions): () => void {
  let before: TimerSnapshot = timer.getSnapshot()

  function onRunEnd(snapshot: TimerSnapshot): void {
    const end = snapshot.lastEnd
    if (end === null) {
      return
    }
    const alert = alertFor({
      kind: endingKind(end.ended),
      endedAt: end.endedAt,
      noticedAt: end.noticedAt,
      replayed: end.replayed,
      chimeOn: chimeOn(),
      permission: notifier.permission(),
      tabFocused: page.hasFocus(),
      popOutOpen: popOutOpen(),
    })
    if (alert.chime) {
      player.play(chimeTones(end.ended.type === 'break_ended' ? 'break_over' : 'focus_done'))
    }
    const text = alert.notify ? notificationText(end) : null
    if (text !== null) {
      notifier.show(text)
    }
  }

  function onStart(): void {
    notifier.close()
    if (shouldAskAtStart(notifier.permission(), notificationsAsked())) {
      // Marked first and in memory, so a second Start never asks again, even before the answer.
      markNotificationsAsked()
      void notifier.request()
    }
  }

  const unsubscribe = timer.subscribe(() => {
    const after = timer.getSnapshot()
    const started = runStartedBy(before, after)
    const ended = after.endCount !== before.endCount
    before = after
    if (started !== null) {
      player.unlock()
      if (started === 'start') {
        onStart()
      }
    }
    if (ended) {
      onRunEnd(after)
    }
  })
  const stopReturn = page.onReturn(() => notifier.close())
  const stopFirstPress = page.onFirstPress(() => player.unlock())

  return () => {
    unsubscribe()
    stopReturn()
    stopFirstPress()
  }
}

/** The app's page: window and document. */
export function browserAlertPage(): AlertPage {
  return {
    hasFocus: () => document.hasFocus(),
    onReturn: (listener) => {
      const onVisibility = (): void => {
        if (document.visibilityState === 'visible') {
          listener()
        }
      }
      window.addEventListener('focus', listener)
      document.addEventListener('visibilitychange', onVisibility)
      return () => {
        window.removeEventListener('focus', listener)
        document.removeEventListener('visibilitychange', onVisibility)
      }
    },
    onFirstPress: (listener) => {
      // pointerup rather than pointerdown: a tap starts a "user activation" only when the finger lifts.
      const events = ['pointerup', 'keydown'] as const
      const stop = (): void => {
        for (const type of events) {
          window.removeEventListener(type, onPress, true)
        }
      }
      function onPress(): void {
        stop()
        listener()
      }
      for (const type of events) {
        window.addEventListener(type, onPress, true)
      }
      return stop
    },
  }
}
