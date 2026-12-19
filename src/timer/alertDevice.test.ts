import { afterEach, describe, expect, it, vi } from 'vitest'
import { NOTIFICATION_TAG, pageNotifier, webAudioPlayer } from './alertDevice.ts'
import { chimeTones } from './chime.ts'

// Spec 6.2 and 14, "Alerts" (D-112, D-113): the browser side. These tests run
// in Node with stand-ins for the browser's objects; the real ones are checked
// in a headless browser. The notification is silent, has one fixed tag and
// only the text it is given; clicking it brings the tab forward and closes it;
// nothing shows where the API is missing or the page isn't a secure context.
// The audio context is created only by unlock, never by play.

afterEach(() => {
  vi.unstubAllGlobals()
})

/** A stand-in for the browser's Notification, keeping every one made. */
function fakeNotificationApi(permission: NotificationPermission) {
  const made: FakeNotification[] = []
  class FakeNotification {
    static permission: NotificationPermission = permission
    static requestPermission = vi.fn(async () => {
      FakeNotification.permission = 'granted'
      return FakeNotification.permission
    })
    onclick: (() => void) | null = null
    closed = false
    readonly title: string
    readonly options: NotificationOptions
    constructor(title: string, options: NotificationOptions) {
      this.title = title
      this.options = options
      made.push(this)
    }
    close(): void {
      this.closed = true
    }
  }
  return { FakeNotification, made }
}

function stubWindow(api: ReturnType<typeof fakeNotificationApi> | null, { secure = true } = {}) {
  const focus = vi.fn()
  vi.stubGlobal('window', {
    isSecureContext: secure,
    Notification: api?.FakeNotification,
    focus,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
  vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn() })
  vi.stubGlobal('navigator', {})
  return { focus }
}

describe('pageNotifier (D-113)', () => {
  it('shows a silent notification with the fixed tag and only the text given', () => {
    const api = fakeNotificationApi('granted')
    stubWindow(api)
    pageNotifier().show({ title: 'Focus session complete', body: '25 min. Time for a short break.' })
    expect(api.made).toHaveLength(1)
    expect(api.made[0].title).toBe('Focus session complete')
    expect(api.made[0].options).toEqual({ body: '25 min. Time for a short break.', tag: NOTIFICATION_TAG, silent: true })
    expect(NOTIFICATION_TAG).toBe('logbook-alert')
  })

  it('every notification has the same tag, so a new one replaces the last', () => {
    const api = fakeNotificationApi('granted')
    stubWindow(api)
    const notifier = pageNotifier()
    notifier.show({ title: 'Focus session complete', body: '25 min. Time for a short break.' })
    notifier.show({ title: "Break's over", body: 'Up next: Focus · Session 2 · 25:00' })
    expect(new Set(api.made.map((made) => made.options.tag))).toEqual(new Set([NOTIFICATION_TAG]))
  })

  it('close() closes the last one shown', () => {
    const api = fakeNotificationApi('granted')
    stubWindow(api)
    const notifier = pageNotifier()
    notifier.show({ title: 'Focus session complete', body: '25 min. Time for a short break.' })
    notifier.show({ title: "Break's over", body: 'Up next: Focus · Session 2 · 25:00' })
    notifier.close()
    expect(api.made.map((made) => made.closed)).toEqual([false, true])
  })

  it('clicking it brings the tab forward (window.focus) and closes it', () => {
    const api = fakeNotificationApi('granted')
    const { focus } = stubWindow(api)
    pageNotifier().show({ title: 'Focus session complete', body: '25 min. Time for a short break.' })
    expect(focus).not.toHaveBeenCalled()
    api.made[0].onclick?.()
    expect(focus).toHaveBeenCalledOnce()
    expect(api.made[0].closed).toBe(true)
  })

  it('shows nothing unless the permission is granted', () => {
    for (const permission of ['default', 'denied'] as const) {
      const api = fakeNotificationApi(permission)
      stubWindow(api)
      pageNotifier().show({ title: 'Focus session complete', body: '25 min. Time for a short break.' })
      expect(api.made).toEqual([])
    }
  })

  it('is "unsupported" where there is no Notification API or the page isn’t a secure context, and shows and asks nothing', async () => {
    stubWindow(null)
    expect(pageNotifier().permission()).toBe('unsupported')
    expect(await pageNotifier().request()).toBe('unsupported')

    const api = fakeNotificationApi('granted')
    stubWindow(api, { secure: false })
    const notifier = pageNotifier()
    expect(notifier.permission()).toBe('unsupported')
    notifier.show({ title: 'Focus session complete', body: '25 min. Time for a short break.' })
    expect(api.made).toEqual([])
    expect(await notifier.request()).toBe('unsupported')
    expect(api.FakeNotification.requestPermission).not.toHaveBeenCalled()
  })

  it('asks the browser, tells its watchers, and reads the permission it leaves', async () => {
    const api = fakeNotificationApi('default')
    stubWindow(api)
    const notifier = pageNotifier()
    const listener = vi.fn()
    const stop = notifier.watchPermission(listener)
    expect(notifier.permission()).toBe('default')
    expect(await notifier.request()).toBe('granted')
    expect(api.FakeNotification.requestPermission).toHaveBeenCalledOnce()
    expect(listener).toHaveBeenCalled()
    stop()
  })

  it('a constructor that throws (Chrome on Android) shows nothing and doesn’t throw', () => {
    vi.stubGlobal('window', {
      isSecureContext: true,
      Notification: Object.assign(
        function Throwing() {
          throw new TypeError('Illegal constructor.')
        },
        { permission: 'granted' },
      ),
    })
    expect(() => pageNotifier().show({ title: 'Focus session complete', body: '25 min. Time for a short break.' })).not.toThrow()
  })
})

/** A stand-in for the browser's AudioContext, keeping every context and oscillator made. */
function fakeAudio(initialState: AudioContextState = 'running') {
  const contexts: FakeContext[] = []
  class FakeContext {
    state: AudioContextState = initialState
    currentTime = 10
    destination = {}
    readonly oscillators: { frequency: number | null; start: number | null; stop: number | null; type: string }[] = []
    resume = vi.fn(async () => {
      this.state = 'running'
    })
    constructor() {
      contexts.push(this)
    }
    createOscillator() {
      const entry = { frequency: null as number | null, start: null as number | null, stop: null as number | null, type: '' }
      this.oscillators.push(entry)
      return {
        set type(value: string) {
          entry.type = value
        },
        frequency: { setValueAtTime: (value: number) => (entry.frequency = value) },
        connect: vi.fn(),
        start: (at: number) => (entry.start = at),
        stop: (at: number) => (entry.stop = at),
      }
    }
    createGain() {
      return { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() }
    }
  }
  vi.stubGlobal('window', { AudioContext: FakeContext })
  return contexts
}

describe('webAudioPlayer (D-112)', () => {
  it('creates no audio context until the first unlock, so play before it plays nothing', () => {
    const contexts = fakeAudio()
    const player = webAudioPlayer()
    player.play(chimeTones('focus_done'))
    expect(contexts).toHaveLength(0)
  })

  it('one context per tab: created at the first unlock, resumed at later ones if suspended', () => {
    const contexts = fakeAudio('suspended')
    const player = webAudioPlayer()
    player.unlock()
    player.unlock()
    expect(contexts).toHaveLength(1)
    expect(contexts[0].resume).toHaveBeenCalled()
  })

  it('plays each tone as a sine oscillator, scheduled from the context’s time', () => {
    const contexts = fakeAudio()
    const player = webAudioPlayer()
    player.unlock()
    player.play(chimeTones('break_over'))
    const oscillators = contexts[0].oscillators
    expect(oscillators).toHaveLength(9)
    expect(oscillators.every((oscillator) => oscillator.type === 'sine')).toBe(true)
    expect(oscillators.filter((_, index) => index % 3 === 0).map((oscillator) => oscillator.frequency)).toEqual([698.46, 880, 1046.5])
    // A small lead, then 0.14 s between notes.
    expect(oscillators[0].start).toBeCloseTo(10.05)
    expect(oscillators[3].start).toBeCloseTo(10.19)
    expect(oscillators[0].stop).toBeCloseTo(10.05 + 0.7 + 0.05)
  })
})
