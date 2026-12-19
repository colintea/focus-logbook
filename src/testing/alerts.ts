/**
 * For tests only (the app never imports it): stand-ins for the chime player,
 * the notifier and the page around the alerter, which record what was asked
 * of them, so tests check the alert without a browser.
 */

import type { AlertPage } from '../timer/alerter.ts'
import type { ChimePlayer, Notifier } from '../timer/alertDevice.ts'
import type { NotificationState, NotificationText } from '../timer/alerts.ts'
import type { ChimeTone } from '../timer/chime.ts'

/** A chime player that keeps every unlock and every chime played. */
export class FakePlayer implements ChimePlayer {
  unlocks = 0
  readonly played: (readonly ChimeTone[])[] = []

  readonly unlock = (): void => {
    this.unlocks += 1
  }

  readonly play = (tones: readonly ChimeTone[]): void => {
    this.played.push(tones)
  }
}

/**
 * A notifier with a permission the test sets, which keeps every request,
 * notification shown and close. A request settles with `answer` (the
 * permission it leaves); 'default' is a dismissed prompt.
 */
export class FakeNotifier implements Notifier {
  requests = 0
  closes = 0
  readonly shown: NotificationText[] = []
  answer: NotificationState = 'granted'
  private readonly listeners = new Set<() => void>()

  state: NotificationState

  constructor(state: NotificationState = 'default') {
    this.state = state
  }

  readonly permission = (): NotificationState => this.state

  readonly request = async (): Promise<NotificationState> => {
    this.requests += 1
    this.state = this.answer
    this.changed()
    return this.state
  }

  readonly show = (text: NotificationText): void => {
    if (this.state === 'granted') {
      this.shown.push(text)
    }
  }

  readonly close = (): void => {
    this.closes += 1
  }

  readonly watchPermission = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  /** The permission changed in the browser's site settings. */
  set(state: NotificationState): void {
    this.state = state
    this.changed()
  }

  private changed(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }
}

/** The page around the alerter: focus the test sets, and a way to come back to the tab or press a key. */
export class FakePage implements AlertPage {
  focused = true
  private readonly returnListeners = new Set<() => void>()
  private readonly pressListeners = new Set<() => void>()

  readonly hasFocus = (): boolean => this.focused

  readonly onReturn = (listener: () => void): (() => void) => {
    this.returnListeners.add(listener)
    return () => {
      this.returnListeners.delete(listener)
    }
  }

  readonly onFirstPress = (listener: () => void): (() => void) => {
    this.pressListeners.add(listener)
    return () => {
      this.pressListeners.delete(listener)
    }
  }

  /** You come back to the tab. */
  comeBack(): void {
    this.focused = true
    for (const listener of this.returnListeners) {
      listener()
    }
  }

  /** A click or key press on the page: the first one reaches the listener, which then stops. */
  press(): void {
    const listeners = [...this.pressListeners]
    this.pressListeners.clear()
    for (const listener of listeners) {
      listener()
    }
  }
}
