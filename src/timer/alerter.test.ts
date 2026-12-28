import { describe, expect, it } from 'vitest'
import { FakeNotifier, FakePage, FakePlayer } from '../testing/alerts.ts'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { startAlerter } from './alerter.ts'
import type { NotificationState } from './alerts.ts'
import { chimeTones } from './chime.ts'
import { checkSavedTimer, toSavedTimer } from './savedTimer.ts'
import { createTimerStore, type TimerStore } from './timerStore.ts'

// Spec 6.2 and 14, "Alerts" (D-111 to D-113), as the tab runs them: each
// end alerts once, only when the rule says so; Chime off is mute; the
// notification shows only with another window in front, silent and with no
// tag (the notifier's job: see alertDevice.ts); a Start unlocks the audio,
// closes the notification and asks for the permission once; coming back to
// the tab closes it.

const SECOND = 1000
const MINUTE = 60 * SECOND
const T0 = Date.parse('2026-12-18T14:00:00Z')

interface Setup {
  readonly clock: { now: number }
  readonly store: TimerStore
  readonly player: FakePlayer
  readonly notifier: FakeNotifier
  readonly page: FakePage
  /** The Chime setting and whether Logbook has asked, as the session log holds them. */
  readonly log: { chime: boolean; asked: boolean | null; marks: number }
  /** Whether the pop-out mini timer is open (D-120). */
  readonly popOut: { open: boolean }
  readonly stop: () => void
}

function setUp({ permission = 'granted' as NotificationState, asked = true as boolean | null, load = true } = {}): Setup {
  const clock = { now: T0 }
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
  const player = new FakePlayer()
  const notifier = new FakeNotifier(permission)
  const page = new FakePage()
  const log = { chime: true, asked, marks: 0 }
  const popOut = { open: false }
  const stop = startAlerter({
    timer: store,
    chimeOn: () => log.chime,
    notificationsAsked: () => log.asked,
    markNotificationsAsked: () => {
      log.asked = true
      log.marks += 1
    },
    popOutOpen: () => popOut.open,
    player,
    notifier,
    page,
  })
  if (load) {
    store.load(null, ONLY_POMODORO)
  }
  return { clock, store, player, notifier, page, log, popOut, stop }
}

/** Runs the 25-minute focus session to zero, noticed `late` ms after the end, with the tab in front or not. */
function finishFocus({ clock, store, page }: Setup, { late = 0, focused = true } = {}): void {
  store.act('start')
  clock.now += 25 * MINUTE + late
  page.focused = focused
  store.tick()
}

describe('the alerter (D-111 to D-113)', () => {
  it('a focus session reaching zero plays the falling chime once; the break reaching zero, the rising one', () => {
    const setup = setUp()
    finishFocus(setup, { late: 20 })
    expect(setup.player.played).toEqual([chimeTones('focus_done')])
    // More ticks, and a re-render's snapshot reads, don't play it again.
    setup.store.tick()
    setup.clock.now += SECOND
    setup.store.tick()
    expect(setup.player.played).toHaveLength(1)

    setup.store.act('start')
    setup.clock.now += 5 * MINUTE
    setup.store.tick()
    expect(setup.player.played).toEqual([chimeTones('focus_done'), chimeTones('break_over')])
  })

  it('with another window in front, shows the notification with the right text; with the tab in front, none', () => {
    const away = setUp()
    finishFocus(away, { focused: false })
    expect(away.notifier.shown).toEqual([{ title: 'Focus session complete', body: '25 min. Time for a short break.' }])
    away.store.act('start')
    away.clock.now += 5 * MINUTE
    away.store.tick()
    expect(away.notifier.shown.at(-1)).toEqual({ title: "Break's over", body: 'Up next: Focus · Session 2 · 25:00' })

    const here = setUp()
    finishFocus(here, { focused: true })
    expect(here.notifier.shown).toEqual([])
    expect(here.player.played).toHaveLength(1)
  })

  it('while the pop-out is open, shows no notification and still plays the chime; closed again, it notifies (D-120)', () => {
    const setup = setUp()
    setup.popOut.open = true
    finishFocus(setup, { focused: false })
    expect(setup.player.played).toEqual([chimeTones('focus_done')])
    expect(setup.notifier.shown).toEqual([])

    // Read at the moment of the end: closing the pop-out before the break ends brings the notification back.
    setup.popOut.open = false
    setup.store.act('start')
    setup.clock.now += 5 * MINUTE
    setup.store.tick()
    expect(setup.player.played).toHaveLength(2)
    expect(setup.notifier.shown).toEqual([{ title: "Break's over", body: 'Up next: Focus · Session 2 · 25:00' }])
  })

  it('exactly 2:00 late still alerts; 2:00.001 doesn’t (a laptop waking up)', () => {
    const onTime = setUp()
    finishFocus(onTime, { late: 120_000, focused: false })
    expect(onTime.player.played).toHaveLength(1)
    expect(onTime.notifier.shown).toHaveLength(1)

    const late = setUp()
    finishFocus(late, { late: 120_001, focused: false })
    expect(late.player.played).toEqual([])
    expect(late.notifier.shown).toEqual([])
    // The screen still moved on.
    expect(late.store.getSnapshot().view.mode).toBe('short_break')
  })

  it('Stop, at 15 minutes or before, Skip break and an auto-end play nothing and show nothing', () => {
    const setup = setUp()
    setup.page.focused = false
    setup.store.act('start')
    setup.clock.now += 16 * MINUTE
    setup.store.act('stop')
    setup.store.act('skip')
    setup.store.act('start')
    setup.clock.now += 3 * MINUTE
    setup.store.act('stop')
    setup.store.act('start')
    setup.clock.now += 20 * MINUTE
    setup.store.act('pause')
    setup.clock.now += 60 * MINUTE
    setup.store.tick()
    setup.store.act('start')
    setup.clock.now += MINUTE
    setup.store.act('pause')
    setup.clock.now += 60 * MINUTE
    setup.store.tick()
    expect(setup.store.getSnapshot().endCount).toBe(5)
    expect(setup.player.played).toEqual([])
    expect(setup.notifier.shown).toEqual([])
  })

  it('an end found while replaying a saved or handed-over timer at load plays nothing, however recent', () => {
    const before = setUp()
    before.store.act('start')
    const saved = toSavedTimer(before.store.unload(), before.clock.now)

    const setup = setUp({ load: false })
    setup.page.focused = false
    // The page reloads one second after the session reached zero.
    setup.clock.now = T0 + 25 * MINUTE + SECOND
    const checked = checkSavedTimer(saved, setup.clock.now)
    if (!checked.ok) {
      throw new Error('The saved timer should pass its checks.')
    }
    setup.store.load(checked.value, ONLY_POMODORO)
    expect(setup.store.getSnapshot().lastEnd).toMatchObject({ replayed: true })
    expect(setup.player.played).toEqual([])
    expect(setup.notifier.shown).toEqual([])
    expect(setup.notifier.requests).toBe(0)
  })

  it('Chime off is mute: no sound, though the notification still shows', () => {
    const setup = setUp()
    setup.log.chime = false
    finishFocus(setup, { focused: false })
    expect(setup.player.played).toEqual([])
    expect(setup.notifier.shown).toHaveLength(1)
  })

  it('blocked or unsupported notifications: the chime still plays and nothing is shown', () => {
    for (const permission of ['denied', 'unsupported'] as const) {
      const setup = setUp({ permission })
      finishFocus(setup, { focused: false })
      expect(setup.player.played).toHaveLength(1)
      expect(setup.notifier.shown).toEqual([])
    }
  })

  it('a Start or a Resume unlocks the audio, inside that press; a load doesn’t, and the first press after load does', () => {
    const setup = setUp({ load: false })
    setup.store.load(null, ONLY_POMODORO)
    expect(setup.player.unlocks).toBe(0)
    setup.page.press()
    expect(setup.player.unlocks).toBe(1)
    // Only the first press.
    setup.page.press()
    expect(setup.player.unlocks).toBe(1)

    setup.store.act('start')
    expect(setup.player.unlocks).toBe(2)
    setup.store.act('pause')
    expect(setup.player.unlocks).toBe(2)
    setup.store.act('resume')
    expect(setup.player.unlocks).toBe(3)
  })

  it('a Start closes the last notification; so does coming back to the tab', () => {
    const setup = setUp()
    finishFocus(setup, { focused: false })
    expect(setup.notifier.closes).toBe(1) // The focus session's own Start.
    setup.page.comeBack()
    expect(setup.notifier.closes).toBe(2)
    setup.store.act('start')
    expect(setup.notifier.closes).toBe(3)
    // Resume doesn't.
    setup.store.act('pause')
    setup.store.act('resume')
    expect(setup.notifier.closes).toBe(3)
  })
})

describe('asking for the notification permission (D-113)', () => {
  it('the first Start asks, once, marking it at once; a second Start doesn’t', () => {
    const setup = setUp({ permission: 'default', asked: false })
    setup.notifier.answer = 'granted'
    setup.store.act('start')
    expect(setup.notifier.requests).toBe(1)
    expect(setup.log.marks).toBe(1)

    setup.store.act('pause')
    setup.store.act('resume')
    setup.clock.now += 20 * MINUTE
    setup.store.act('stop')
    setup.store.act('start') // The break's Start.
    expect(setup.notifier.requests).toBe(1)
  })

  it('a dismissed prompt leaves the permission "default", and a second Start still doesn’t ask', async () => {
    const setup = setUp({ permission: 'default', asked: false })
    setup.notifier.answer = 'default'
    setup.store.act('start')
    await Promise.resolve()
    expect(setup.notifier.permission()).toBe('default')
    setup.clock.now += 20 * MINUTE
    setup.store.act('stop')
    setup.store.act('start')
    expect(setup.notifier.requests).toBe(1)
  })

  it('a break’s Start asks too, if it is the first Start on the device', () => {
    const setup = setUp({ permission: 'default', asked: false, load: false })
    const before = setUp({ asked: true })
    before.store.act('start')
    before.clock.now += 25 * MINUTE
    before.store.tick()
    const checked = checkSavedTimer(toSavedTimer(before.store.unload(), before.clock.now), before.clock.now)
    if (!checked.ok) {
      throw new Error('The saved timer should pass its checks.')
    }
    setup.clock.now = before.clock.now
    setup.store.load(checked.value, ONLY_POMODORO)
    expect(setup.store.getSnapshot().view.mode).toBe('short_break')
    setup.store.act('start')
    expect(setup.notifier.requests).toBe(1)
  })

  it('never asks on load, from a tick or at Resume, nor when Logbook asked before or doesn’t know', () => {
    const setup = setUp({ permission: 'default', asked: false, load: false })
    setup.store.load(null, ONLY_POMODORO)
    setup.store.tick()
    setup.page.press()
    expect(setup.notifier.requests).toBe(0)

    const askedBefore = setUp({ permission: 'default', asked: true })
    askedBefore.store.act('start')
    expect(askedBefore.notifier.requests).toBe(0)

    const unknown = setUp({ permission: 'default', asked: null })
    unknown.store.act('start')
    expect(unknown.notifier.requests).toBe(0)
  })

  it('doesn’t ask once the browser has an answer', () => {
    for (const permission of ['granted', 'denied', 'unsupported'] as const) {
      const setup = setUp({ permission, asked: false })
      setup.store.act('start')
      expect(setup.notifier.requests).toBe(0)
    }
  })

  it('stops following the store when stopped', () => {
    const setup = setUp()
    setup.stop()
    finishFocus(setup, { focused: false })
    expect(setup.player.played).toEqual([])
    expect(setup.notifier.shown).toEqual([])
  })
})

describe('a running timer restored at load or by Use here (D-111, D-113)', () => {
  it('neither asks for the permission nor counts as a press, and its end alerts as usual', () => {
    const before = setUp()
    before.store.act('start')
    before.clock.now += 20 * MINUTE
    const checked = checkSavedTimer(toSavedTimer(before.store.unload(), before.clock.now), before.clock.now)
    if (!checked.ok) {
      throw new Error('The saved timer should pass its checks.')
    }
    const setup = setUp({ permission: 'default', asked: false, load: false })
    setup.clock.now = before.clock.now
    setup.store.load(checked.value, ONLY_POMODORO)
    expect(setup.store.getSnapshot().view.status).toBe('running')
    expect(setup.notifier.requests).toBe(0)
    expect(setup.player.unlocks).toBe(0)
    expect(setup.notifier.closes).toBe(0)

    setup.clock.now += 5 * MINUTE
    setup.store.tick()
    expect(setup.player.played).toEqual([chimeTones('focus_done')])
  })
})
