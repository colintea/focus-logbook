/**
 * The browser side of the end-of-session alert (D-112, D-113): the chime
 * player (Web Audio) and the notifier (the Notification API). Like
 * device.ts, these are the device inputs and outputs, passed into the
 * alerter and the Settings page so tests use fakes; every rule about when
 * they are used is in alerts.ts and alerter.ts.
 *
 * Nothing here touches the browser until it is called, so the smoke test's
 * server render can create them.
 */

import type { NotificationState, NotificationText } from './alerts.ts'
import type { ChimeTone } from './chime.ts'

/** Plays the chime's tones. */
export interface ChimePlayer {
  /**
   * From a click or key press only (Start, Resume, Play the chime, or the
   * first one after the page loads): creates this tab's one audio context,
   * or resumes it. Browsers let a page start sound only after such a press,
   * and a context created before one stays suspended, with a console warning.
   */
  readonly unlock: () => void
  /** Plays the tones now. Before the first unlock there is no audio context, and nothing plays (D-112). */
  readonly play: (tones: readonly ChimeTone[]) => void
}

/** Shows the end-of-session notification and asks for its permission. */
export interface Notifier {
  /** The permission now, or 'unsupported' where there is no Notification API or the page isn't a secure context. */
  readonly permission: () => NotificationState
  /** Asks the browser. Call it inside a click or key press: browsers ignore or quiet a request outside one. */
  readonly request: () => Promise<NotificationState>
  /** Shows the notification, replacing the last one. Does nothing unless the permission is granted. */
  readonly show: (text: NotificationText) => void
  /** Closes the notification shown last, if it is still open. */
  readonly close: () => void
  /** Calls `listener` when the permission may have changed, including in the browser's site settings. Returns the function that stops it. */
  readonly watchPermission: (listener: () => void) => () => void
}

/** Every Logbook notification has this tag, so a new one replaces the last (D-113). */
export const NOTIFICATION_TAG = 'logbook-alert'

/** Scheduling starts this far ahead, so the first note's start isn't in the past by the time the audio thread sees it. */
const LEAD_SECONDS = 0.05
/** An exponential fade can't reach zero, so it ends at this gain. */
const SILENT_GAIN = 0.0001

/** The browser's AudioContext constructor, or undefined where there is none. */
function audioContextClass(): typeof AudioContext | undefined {
  return typeof window === 'undefined' ? undefined : window.AudioContext
}

/** The Web Audio player: one audio context per tab, created on the first unlock. */
export function webAudioPlayer(): ChimePlayer {
  let context: AudioContext | null = null

  function resumeIfSuspended(audio: AudioContext): void {
    if (audio.state === 'suspended') {
      audio.resume().catch(() => {
        // Still not allowed to play: nothing to do until the next press.
      })
    }
  }

  return {
    unlock: () => {
      if (context === null) {
        const AudioContextClass = audioContextClass()
        if (AudioContextClass === undefined) {
          return
        }
        context = new AudioContextClass()
      }
      resumeIfSuspended(context)
    },
    play: (tones) => {
      const audio = context
      if (audio === null || audio.state === 'closed') {
        return
      }
      resumeIfSuspended(audio)
      const start = audio.currentTime + LEAD_SECONDS
      for (const tone of tones) {
        const at = start + tone.at
        const end = at + tone.decay
        const oscillator = audio.createOscillator()
        const gain = audio.createGain()
        oscillator.type = 'sine'
        oscillator.frequency.setValueAtTime(tone.frequency, at)
        gain.gain.setValueAtTime(SILENT_GAIN, at)
        gain.gain.exponentialRampToValueAtTime(tone.peak, at + tone.attack)
        gain.gain.exponentialRampToValueAtTime(SILENT_GAIN, end)
        oscillator.connect(gain)
        gain.connect(audio.destination)
        oscillator.start(at)
        oscillator.stop(end + LEAD_SECONDS)
      }
    },
  }
}

/** Is the Notification API there to use: present, in a secure context? */
function notificationsAvailable(): boolean {
  return typeof window !== 'undefined' && window.isSecureContext && typeof window.Notification === 'function'
}

/** The page's notifier: `new Notification()`, no service worker (D-113). */
export function pageNotifier(): Notifier {
  let shown: Notification | null = null
  const listeners = new Set<() => void>()

  function permission(): NotificationState {
    return notificationsAvailable() ? window.Notification.permission : 'unsupported'
  }

  function changed(): void {
    for (const listener of listeners) {
      listener()
    }
  }

  function close(): void {
    shown?.close()
    shown = null
  }

  return {
    permission,
    request: async () => {
      if (!notificationsAvailable()) {
        return 'unsupported'
      }
      try {
        await window.Notification.requestPermission()
      } catch {
        // An old browser with only the callback form, or a refusal: the permission says what happened.
      }
      changed()
      return permission()
    },
    show: (text) => {
      if (permission() !== 'granted') {
        return
      }
      try {
        // Silent, so the chime is the only sound and mute means quiet; one tag, so it replaces the last (D-113).
        const notification = new window.Notification(text.title, { body: text.body, tag: NOTIFICATION_TAG, silent: true })
        notification.onclick = () => {
          window.focus()
          notification.close()
        }
        shown = notification
      } catch {
        // Some browsers (Chrome on Android) allow notifications only from a service worker: nothing is shown.
      }
    },
    close,
    watchPermission: (listener) => {
      listeners.add(listener)
      if (typeof window === 'undefined') {
        return () => listeners.delete(listener)
      }
      let status: PermissionStatus | null = null
      let stopped = false
      const onStatusChange = (): void => listener()
      // Where there is no Permissions API (or it doesn't know notifications), check again when the tab comes back.
      const onReturn = (): void => listener()
      const watchReturn = (): void => {
        window.addEventListener('focus', onReturn)
        document.addEventListener('visibilitychange', onReturn)
      }
      const query = navigator.permissions?.query
      if (query === undefined || !notificationsAvailable()) {
        watchReturn()
      } else {
        navigator.permissions.query({ name: 'notifications' }).then(
          (result) => {
            if (stopped) {
              return
            }
            status = result
            status.addEventListener('change', onStatusChange)
          },
          () => {
            if (!stopped) {
              watchReturn()
            }
          },
        )
      }
      return () => {
        stopped = true
        listeners.delete(listener)
        status?.removeEventListener('change', onStatusChange)
        window.removeEventListener('focus', onReturn)
        document.removeEventListener('visibilitychange', onReturn)
      }
    },
  }
}
