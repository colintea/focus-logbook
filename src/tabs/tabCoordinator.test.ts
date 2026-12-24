import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import {
  ANSWER_TIMEOUT_MS,
  createTabCoordinator,
  type HandedOver,
  HANDOVER_LOCK,
  MESSAGE_WAIT_MS,
  type TabChannel,
  type TabHandlers,
  type TabLocks,
  type TabRole,
  TIMER_LOCK,
  timerIsElsewhere,
  UNVERSIONED_REQUEST_VERSION,
} from './tabCoordinator.ts'

/** The database version these tabs' code opens: slice 10a's (D-95, D-114). Not read from db.ts, which this module never imports. */
const VERSION = 5
/** Slice 9c's database version (D-104): the old tabs at this upgrade (D-114). */
const VERSION_9C = 4
/** Slice 8b's database version (D-95). */
const VERSION_8B = 3

let locks: FakeLocks
let channels: FakeChannels
let timeouts: FakeTimeouts

beforeEach(() => {
  locks = new FakeLocks()
  channels = new FakeChannels()
  timeouts = new FakeTimeouts()
})

// The lock is never taken by force, in any test (D-81).
afterEach(() => {
  expect(locks.requests.filter((request) => request.options.steal === true)).toEqual([])
})

/** The messages posted on the channel of a type, with the tab that sent each. */
function postedOfType(type: string) {
  return channels.posted.filter(({ message }) => (message as { readonly type?: unknown }).type === type)
}

/** The ID of the first Use here posted. */
function firstRequest(): string {
  const request = (postedOfType('use_here')[0]?.message as { readonly request?: unknown } | undefined)?.request
  if (typeof request !== 'string') {
    throw new Error('No Use here was posted.')
  }
  return request
}

/** What a tab in charge that couldn't save sends instead (D-89, D-93). The coordinator only carries it. */
const HANDED_OVER: HandedOver = {
  timer: { version: 2, savedAt: '2026-12-10T14:10:00.000Z', state: 'as stored' },
  sessions: [{ id: 'a session it held unsaved' }],
  presets: [{ id: 'a preset it changed and could not save' }],
}

/** Lets lock grants (microtasks) and channel messages (a later task) through. */
async function settle(): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}

/**
 * A tab with the coordinator started, and spies for what it asks of the app.
 * `version`: the database version its code opens. `through`: what stands
 * between the tab and its locks.
 */
function openTab(name: string, { withLocks = true, version = VERSION, through = (tabLocks: TabLocks): TabLocks => tabLocks } = {}) {
  const roles: TabRole[] = []
  const handlers = {
    takeCharge: vi.fn<TabHandlers['takeCharge']>(),
    handOver: vi.fn<TabHandlers['handOver']>(async () => null),
    sessionSavedElsewhere: vi.fn<TabHandlers['sessionSavedElsewhere']>(),
    tagsChangedElsewhere: vi.fn<TabHandlers['tagsChangedElsewhere']>(),
    settingsChangedElsewhere: vi.fn<TabHandlers['settingsChangedElsewhere']>(),
    onRole: (role: TabRole) => roles.push(role),
  }
  const coordinator = createTabCoordinator(
    { locks: withLocks ? through(locks.forTab(name)) : undefined, openChannel: channels.forTab(name), after: timeouts.after, databaseVersion: version },
    handlers,
  )
  const stop = coordinator.start()
  return {
    name,
    coordinator,
    handlers,
    roles,
    stop,
    /** The browser closes the tab, or it crashes: no code runs, its locks are let go. */
    crash: () => {
      locks.closeTab(name)
      channels.closeTab(name)
    },
  }
}

describe('one tab runs the timer (D-81)', () => {
  it('the first tab takes the lock and runs the timer; a second tab waits in the queue', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()

    expect(a.coordinator.role()).toBe('in_charge')
    expect(a.handlers.takeCharge).toHaveBeenCalledTimes(1)
    expect(b.coordinator.role()).toBe('waiting')
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()
    expect(locks.holder(TIMER_LOCK)).toBe('A')
    expect(locks.queued(TIMER_LOCK)).toEqual(['B'])
    expect(timerIsElsewhere('waiting')).toBe(true)
    expect(timerIsElsewhere('in_charge')).toBe(false)
  })

  it('Use here: the tab in charge saves and lets go only once its save settles; then the asking tab runs the timer', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    let finishSaving: () => void = () => undefined
    a.handlers.handOver.mockImplementationOnce(
      () =>
        new Promise<HandedOver | null>((resolve) => {
          finishSaving = () => resolve(null)
        }),
    )

    b.coordinator.askForTimer()
    expect(b.coordinator.role()).toBe('asking')
    await settle()

    expect(a.coordinator.role()).toBe('handing_over')
    expect(a.handlers.handOver).toHaveBeenCalledTimes(1)
    // Still saving: the lock stays with A, and B waits.
    expect(locks.holder(TIMER_LOCK)).toBe('A')
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()

    finishSaving()
    await settle()
    expect(a.coordinator.role()).toBe('waiting')
    expect(b.coordinator.role()).toBe('in_charge')
    expect(b.handlers.takeCharge).toHaveBeenCalledTimes(1)
    expect(locks.holder(TIMER_LOCK)).toBe('B')
    expect(locks.queued(TIMER_LOCK)).toEqual(['A'])
    // The handover lock is let go once B runs the timer.
    expect(locks.holder(HANDOVER_LOCK)).toBeUndefined()
    expect(a.roles).toEqual(['in_charge', 'handing_over', 'waiting'])

    // And back again.
    a.coordinator.askForTimer()
    await settle()
    expect(a.coordinator.role()).toBe('in_charge')
    expect(b.coordinator.role()).toBe('waiting')
  })

  it('lets go even if the save fails, so the other tab is not stuck: the hand-over message carries what it could not save, and the asking tab gets it (D-89)', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    a.handlers.handOver.mockResolvedValueOnce(HANDED_OVER)

    b.coordinator.askForTimer()
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
    expect(a.coordinator.role()).toBe('waiting')
    expect(b.handlers.takeCharge).toHaveBeenCalledExactlyOnceWith(HANDED_OVER)
    expect(postedOfType('handover')).toEqual([{ tab: 'A', message: { type: 'handover', request: firstRequest(), state: HANDED_OVER } }])
  })

  it('takes a hand-over message from a 7b tab, which sends no presets, as handing over none (D-93)', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    const fromSeventhB = { timer: HANDED_OVER.timer, sessions: HANDED_OVER.sessions }
    a.handlers.handOver.mockResolvedValueOnce(fromSeventhB as HandedOver)

    b.coordinator.askForTimer()
    await settle()
    expect(b.handlers.takeCharge).toHaveBeenCalledExactlyOnceWith({ ...fromSeventhB, presets: [] })
  })

  it.each<[string, HandedOver]>([
    ['the moment the first session was started there', { ...HANDED_OVER, firstStartedAt: '2026-12-10T14:16:00.000Z' }],
    ['a moment that makes no sense, which the session log checks', { ...HANDED_OVER, firstStartedAt: null }],
    ['no timer, only presets', { timer: null, sessions: [], presets: HANDED_OVER.presets }],
  ])('passes on what a tab that never read the stored timer sends, as it is: %s (D-172)', async (_what, handedOver) => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    a.handlers.handOver.mockResolvedValueOnce(handedOver)

    b.coordinator.askForTimer()
    await settle()
    const [[taken]] = b.handlers.takeCharge.mock.calls
    expect(taken).toStrictEqual(handedOver)
  })

  it('carries what sessions were before they were renamed or deleted there, has none when none was, and is no hand-over if it isn’t a list (C6, D-179)', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    let answer = (_state: HandedOver | null): void => undefined
    a.handlers.handOver.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)))
    b.coordinator.askForTimer()
    await settle()
    const stranger = channels.forTab('elsewhere')()
    stranger.postMessage({ type: 'handover', request: firstRequest(), state: { ...HANDED_OVER, changed: 'not a list' } })
    await settle()
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()
    const handedOver = { ...HANDED_OVER, changed: [{ sessionId: 'as it was sent' }] }
    answer(handedOver)
    await settle()
    const [[taken]] = b.handlers.takeCharge.mock.calls
    expect(taken).toStrictEqual(handedOver)
  })

  it('a hand-over with no moment has none on arrival, as from every tab before slice R1 (D-172)', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    a.handlers.handOver.mockResolvedValueOnce(HANDED_OVER)
    b.coordinator.askForTimer()
    await settle()
    const [[taken]] = b.handlers.takeCharge.mock.calls
    expect(taken).not.toHaveProperty('firstStartedAt')
    expect(taken).not.toHaveProperty('changed')
  })

  it('a hand-over whose save worked carries nothing: the asking tab reads the stored record (D-89)', async () => {
    openTab('A')
    await settle()
    const b = openTab('B')
    await settle()

    b.coordinator.askForTimer()
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
    expect(b.handlers.takeCharge).toHaveBeenCalledExactlyOnceWith(null)
    expect(postedOfType('handover')).toMatchObject([{ tab: 'A', message: { state: null } }])
  })

  it('lets go even if handing over throws; the message then carries nothing', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    a.handlers.handOver.mockRejectedValueOnce(new Error('a bug'))

    b.coordinator.askForTimer()
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
    expect(a.coordinator.role()).toBe('waiting')
    expect(b.handlers.takeCharge).toHaveBeenCalledExactlyOnceWith(null)
  })

  it('the lock is granted before the hand-over message arrives: the asking tab waits for the message and uses its state (D-89)', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    a.handlers.handOver.mockResolvedValueOnce(HANDED_OVER)
    channels.hold('A')

    b.coordinator.askForTimer()
    await settle()
    // B has the lock, but takes nothing yet: neither the message's state nor the stored record.
    expect(locks.holder(TIMER_LOCK)).toBe('B')
    expect(a.coordinator.role()).toBe('waiting')
    expect(b.coordinator.role()).toBe('asking')
    timeouts.advance(MESSAGE_WAIT_MS - 1)
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()

    channels.release('A')
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
    expect(b.handlers.takeCharge).toHaveBeenCalledExactlyOnceWith(HANDED_OVER)
    timeouts.advance(MESSAGE_WAIT_MS)
    expect(b.handlers.takeCharge).toHaveBeenCalledTimes(1)
  })

  it('the tab in charge crashes during a hand-over, before sending anything: the asking tab reads the stored record after about 3 seconds, not stuck (D-89)', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    a.handlers.handOver.mockImplementationOnce(() => new Promise<HandedOver | null>(() => undefined))

    b.coordinator.askForTimer()
    await settle()
    expect(a.coordinator.role()).toBe('handing_over')
    a.crash()
    await settle()
    expect(locks.holder(TIMER_LOCK)).toBe('B')
    expect(b.coordinator.role()).toBe('asking')
    timeouts.advance(MESSAGE_WAIT_MS - 1)
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()
    timeouts.advance(1)
    expect(b.coordinator.role()).toBe('in_charge')
    expect(b.handlers.takeCharge).toHaveBeenCalledExactlyOnceWith(null)
    expect(postedOfType('handover')).toEqual([])
  })

  it('with three tabs, the handed-over state reaches only the tab that pressed Use here (D-89)', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    const c = openTab('C')
    await settle()
    a.handlers.handOver.mockResolvedValueOnce(HANDED_OVER)

    c.coordinator.askForTimer()
    await settle()
    expect(c.handlers.takeCharge).toHaveBeenCalledExactlyOnceWith(HANDED_OVER)
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()

    // B heard the message too, and kept nothing from it: when A (queued again after handing over) and C close, B reads the stored record.
    a.stop()
    c.stop()
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
    expect(b.handlers.takeCharge).toHaveBeenCalledExactlyOnceWith(null)
  })

  it('ignores a hand-over message that is malformed or answers another Use here (D-89)', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    a.handlers.handOver.mockImplementationOnce(() => new Promise<HandedOver | null>(() => undefined))
    b.coordinator.askForTimer()
    await settle()
    const request = firstRequest()

    const stranger = channels.forTab('elsewhere')()
    stranger.postMessage({ type: 'handover', request: crypto.randomUUID(), state: HANDED_OVER })
    stranger.postMessage({ type: 'handover', request, state: { timer: {}, sessions: 'not a list' } })
    stranger.postMessage({ type: 'handover', request, state: { timer: {}, sessions: [], presets: 'not a list' } })
    stranger.postMessage({ type: 'handover', request, state: { sessions: [] } })
    stranger.postMessage({ type: 'handover', request })
    stranger.postMessage({ type: 'handover', state: null })
    stranger.postMessage([{ type: 'handover', request, state: null }])
    await settle()
    a.crash()
    await settle()
    expect(b.coordinator.role()).toBe('asking')

    timeouts.advance(MESSAGE_WAIT_MS)
    expect(b.handlers.takeCharge).toHaveBeenCalledExactlyOnceWith(null)
  })

  it("says to close the tab in charge if it doesn't answer within about 3 seconds; the lock is never taken from it", async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    channels.freeze('A')

    b.coordinator.askForTimer()
    await settle()
    timeouts.advance(ANSWER_TIMEOUT_MS - 1)
    expect(b.coordinator.role()).toBe('asking')
    timeouts.advance(1)
    expect(b.coordinator.role()).toBe('no_answer')
    expect(a.coordinator.role()).toBe('in_charge')
    expect(locks.holder(TIMER_LOCK)).toBe('A')

    // Use here again asks again, and waits another 3 seconds.
    b.coordinator.askForTimer()
    expect(b.coordinator.role()).toBe('asking')
    await settle()
    expect(channels.posted.filter(({ tab, message }) => tab === 'B' && (message as { type: string }).type === 'use_here')).toHaveLength(2)
    timeouts.advance(ANSWER_TIMEOUT_MS)
    expect(b.coordinator.role()).toBe('no_answer')

    // Closing that tab is what lets B in, once B has waited about 3 seconds for a hand-over message that may be on its way (D-89).
    a.crash()
    await settle()
    expect(locks.holder(TIMER_LOCK)).toBe('B')
    expect(b.coordinator.role()).toBe('asking')
    timeouts.advance(MESSAGE_WAIT_MS)
    expect(b.coordinator.role()).toBe('in_charge')
    expect(b.handlers.takeCharge).toHaveBeenCalledExactlyOnceWith(null)
  })

  it('when the tab in charge closes or crashes, the next waiting tab takes over by itself, in the order they asked', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    const c = openTab('C')
    await settle()

    a.crash()
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
    expect(b.handlers.takeCharge).toHaveBeenCalledTimes(1)
    expect(c.coordinator.role()).toBe('waiting')

    // Closed by the app this time (React unmounts it): the same.
    b.stop()
    await settle()
    expect(c.coordinator.role()).toBe('in_charge')
    expect(locks.holder(TIMER_LOCK)).toBe('C')
  })

  it('with three tabs, the timer goes to the tab that pressed Use here, not the one first in the queue', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    const c = openTab('C')
    await settle()
    expect(locks.queued(TIMER_LOCK)).toEqual(['B', 'C'])

    c.coordinator.askForTimer()
    await settle()

    expect(c.coordinator.role()).toBe('in_charge')
    expect(b.coordinator.role()).toBe('waiting')
    expect(a.coordinator.role()).toBe('waiting')
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()
    expect(locks.holder(TIMER_LOCK)).toBe('C')
  })

  it('ignores Use here in the tab that runs the timer, and messages that are not from Logbook', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()

    a.coordinator.askForTimer()
    expect(a.coordinator.role()).toBe('in_charge')

    const stranger = channels.forTab('elsewhere')()
    stranger.postMessage('use_here')
    stranger.postMessage({ type: 'steal' })
    stranger.postMessage(null)
    stranger.postMessage({ type: 'use_here' })
    stranger.postMessage({ type: 'use_here', request: 7 })
    await settle()
    expect(a.coordinator.role()).toBe('in_charge')
    expect(a.handlers.handOver).not.toHaveBeenCalled()
    expect(b.coordinator.role()).toBe('waiting')
  })

  it("tells the other tabs when a session is saved, so their Today's total follows (D-82)", async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    const c = openTab('C')
    await settle()

    a.coordinator.sessionSaved()
    await settle()
    expect(b.handlers.sessionSavedElsewhere).toHaveBeenCalledTimes(1)
    expect(c.handlers.sessionSavedElsewhere).toHaveBeenCalledTimes(1)
    expect(a.handlers.sessionSavedElsewhere).not.toHaveBeenCalled()
  })

  it("started, stopped and started again (React's development mode): takes the lock once, and lets it go when stopped for good", async () => {
    const a = openTab('A')
    a.stop()
    const again = a.coordinator.start()
    await settle()
    expect(a.coordinator.role()).toBe('in_charge')
    expect(a.handlers.takeCharge).toHaveBeenCalledTimes(1)

    const b = openTab('B')
    await settle()
    expect(b.coordinator.role()).toBe('waiting')

    again()
    await settle()
    expect(a.coordinator.role()).toBe('starting')
    expect(b.coordinator.role()).toBe('in_charge')
  })
})

/** The Use here requests a tab posted. */
const useHeresFrom = (tab: string) => postedOfType('use_here').filter((posted) => posted.tab === tab)

describe('out-of-date tabs (D-95)', () => {
  it('a waiting tab that becomes out of date stops waiting: when the tab in charge closes, it never takes the timer', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    expect(locks.queued(TIMER_LOCK)).toEqual(['B'])

    expect(b.coordinator.outOfDate(false)).toBe(true)
    expect(b.coordinator.role()).toBe('out_of_date')
    expect(timerIsElsewhere('out_of_date')).toBe(false)
    expect(locks.queued(TIMER_LOCK)).toEqual([])

    // The newer tab reloads or closes: nobody is left waiting, and B stays out of date.
    a.crash()
    await settle()
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()
    expect(b.coordinator.role()).toBe('out_of_date')
    expect(locks.holder(TIMER_LOCK)).toBeUndefined()

    // Use here does nothing there any more.
    b.coordinator.askForTimer()
    await settle()
    expect(useHeresFrom('B')).toEqual([])
  })

  it('with a tab still up to date behind it, the timer goes to that tab when the tab in charge closes', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    const c = openTab('C')
    await settle()

    b.coordinator.outOfDate(false)
    a.crash()
    await settle()
    expect(c.coordinator.role()).toBe('in_charge')
    expect(b.coordinator.role()).toBe('out_of_date')
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()
  })

  it('a starting tab that finds out before its lock arrives never takes the timer', async () => {
    const a = openTab('A')
    expect(a.coordinator.role()).toBe('starting')
    expect(a.coordinator.outOfDate(false)).toBe(true)
    await settle()
    expect(a.coordinator.role()).toBe('out_of_date')
    expect(a.handlers.takeCharge).not.toHaveBeenCalled()
    expect(locks.holder(TIMER_LOCK)).toBeUndefined()
  })

  it('a tab in charge whose timer has not been loaded yet lets go, so a waiting tab takes over', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()

    expect(a.coordinator.outOfDate(false)).toBe(true)
    await settle()
    expect(a.coordinator.role()).toBe('out_of_date')
    expect(b.coordinator.role()).toBe('in_charge')
    expect(locks.holder(TIMER_LOCK)).toBe('B')
  })

  it('a tab running the timer keeps it; at Use here it hands over, then steps back instead of waiting again', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B', { version: VERSION + 1 })
    await settle()
    a.handlers.handOver.mockResolvedValueOnce(HANDED_OVER)

    expect(a.coordinator.outOfDate(true)).toBe(false)
    expect(a.coordinator.role()).toBe('in_charge')
    expect(locks.holder(TIMER_LOCK)).toBe('A')
    expect(a.handlers.handOver).not.toHaveBeenCalled()

    b.coordinator.askForTimer()
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
    expect(b.handlers.takeCharge).toHaveBeenCalledExactlyOnceWith(HANDED_OVER)
    expect(a.roles).toEqual(['in_charge', 'handing_over', 'out_of_date'])
    expect(locks.queued(TIMER_LOCK)).toEqual([])
  })

  it('finding out during a hand-over: the hand-over finishes, then the tab steps back', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    let finishSaving: () => void = () => undefined
    a.handlers.handOver.mockImplementationOnce(
      () =>
        new Promise<HandedOver | null>((resolve) => {
          finishSaving = () => resolve(null)
        }),
    )
    b.coordinator.askForTimer()
    await settle()
    expect(a.coordinator.role()).toBe('handing_over')

    expect(a.coordinator.outOfDate(false)).toBe(false)
    finishSaving()
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
    expect(a.coordinator.role()).toBe('out_of_date')
    expect(locks.queued(TIMER_LOCK)).toEqual([])
  })

  it('an asking tab that becomes out of date lets go of the handover lock, so Use here still works from another tab', async () => {
    openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    const c = openTab('C')
    await settle()
    channels.freeze('A') // A never hears B's Use here, so B keeps asking with the handover lock.
    b.coordinator.askForTimer()
    await settle()
    expect(locks.holder(HANDOVER_LOCK)).toBe('B')

    b.coordinator.outOfDate(false)
    await settle()
    expect(b.coordinator.role()).toBe('out_of_date')
    expect(locks.holder(HANDOVER_LOCK)).toBeUndefined()
    expect(locks.queued(TIMER_LOCK)).toEqual(['C'])
    timeouts.advance(ANSWER_TIMEOUT_MS)
    expect(b.coordinator.role()).toBe('out_of_date')

    // Another tab's Use here gets the handover lock, and asks.
    c.coordinator.askForTimer()
    await settle()
    expect(locks.holder(HANDOVER_LOCK)).toBe('C')
    expect(useHeresFrom('C')).toHaveLength(1)
  })

  it('Use here carries the database version', async () => {
    openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    b.coordinator.askForTimer()
    await settle()
    expect(useHeresFrom('B')).toEqual([{ tab: 'B', message: { type: 'use_here', request: firstRequest(), version: VERSION } }])
  })

  it('a request with no version (an 8a tab) counts as version 3: at version 5 it is turned away with a reload reply, and nothing is handed over', async () => {
    const a = openTab('A')
    await settle()
    const stranger = channels.forTab('8a')()
    stranger.postMessage({ type: 'use_here', request: 'from-8a' })
    await settle()
    expect(UNVERSIONED_REQUEST_VERSION).toBe(VERSION_8B)
    expect(postedOfType('reload')).toEqual([{ tab: 'A', message: { type: 'reload', request: 'from-8a' } }])
    expect(a.handlers.handOver).not.toHaveBeenCalled()
    expect(postedOfType('handover')).toEqual([])
    expect(a.coordinator.role()).toBe('in_charge')
    expect(locks.holder(TIMER_LOCK)).toBe('A')
  })

  it('a tab on version 3 still hands the timer to a request with no version, as 8b did: the rule compares versions', async () => {
    const a = openTab('A', { version: VERSION_8B })
    await settle()
    channels.forTab('8a')().postMessage({ type: 'use_here', request: 'from-8a' })
    await settle()
    expect(a.handlers.handOver).toHaveBeenCalledTimes(1)
    expect(postedOfType('handover')).toEqual([{ tab: 'A', message: { type: 'handover', request: 'from-8a', state: null } }])
    expect(postedOfType('reload')).toEqual([])
  })

  it.each([
    ['2.5', 2.5],
    ['0', 0],
    ['-1', -1],
    ['a string', '3'],
    ['null', null],
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['undefined, present', undefined],
  ])('a request whose version is %s is malformed and ignored', async (_name, version) => {
    const a = openTab('A')
    await settle()
    const stranger = channels.forTab('elsewhere')()
    stranger.postMessage({ type: 'use_here', request: 'odd', version })
    await settle()
    expect(a.handlers.handOver).not.toHaveBeenCalled()
    expect(a.coordinator.role()).toBe('in_charge')
    expect(postedOfType('reload')).toEqual([])
  })

  it.each([
    ['a 9c tab (version 4)', VERSION_9C],
    ['an 8b tab (version 3)', VERSION_8B],
    ['version 2', 2],
  ])('a request from %s is turned away with a reload reply: the tab in charge keeps the timer and hands nothing over', async (_name, version) => {
    const a = openTab('A')
    await settle()
    const older = channels.forTab('older')()
    older.postMessage({ type: 'use_here', request: 'from-older', version })
    await settle()
    expect(postedOfType('reload')).toEqual([{ tab: 'A', message: { type: 'reload', request: 'from-older' } }])
    expect(a.handlers.handOver).not.toHaveBeenCalled()
    expect(a.coordinator.role()).toBe('in_charge')
    expect(locks.holder(TIMER_LOCK)).toBe('A')
    expect(postedOfType('handover')).toEqual([])
  })

  it('a 9c tab (version 4) asking a version 5 tab is turned away: it lets go of the handover lock and steps back, and never takes the timer (D-114)', async () => {
    const a = openTab('A')
    await settle()
    const old = openTab('9c', { version: VERSION_9C })
    await settle()

    old.coordinator.askForTimer()
    await settle()
    expect(useHeresFrom('9c')).toEqual([{ tab: '9c', message: { type: 'use_here', request: firstRequest(), version: VERSION_9C } }])
    expect(postedOfType('reload')).toEqual([{ tab: 'A', message: { type: 'reload', request: firstRequest() } }])
    expect(old.coordinator.role()).toBe('out_of_date')
    expect(locks.holder(HANDOVER_LOCK)).toBeUndefined()
    expect(locks.queued(TIMER_LOCK)).toEqual([])
    expect(a.handlers.handOver).not.toHaveBeenCalled()

    a.crash()
    await settle()
    expect(old.handlers.takeCharge).not.toHaveBeenCalled()
    expect(locks.holder(TIMER_LOCK)).toBeUndefined()
  })

  it.each([
    ['the same version', VERSION],
    ['a newer version', VERSION + 1],
  ])('a request from %s is handed the timer as before', async (_name, version) => {
    const a = openTab('A')
    await settle()
    const b = openTab('B', { version })
    await settle()
    b.coordinator.askForTimer()
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
    expect(a.coordinator.role()).toBe('waiting')
    expect(postedOfType('reload')).toEqual([])
  })

  it('a 9c tab (version 4) running the timer hands it to a version 5 request as before: the rule only turns away older versions (D-95, D-114)', async () => {
    const old = openTab('9c', { version: VERSION_9C })
    await settle()
    const b = openTab('B')
    await settle()
    b.coordinator.askForTimer()
    await settle()
    expect(old.handlers.handOver).toHaveBeenCalledTimes(1)
    expect(postedOfType('handover')).toEqual([{ tab: '9c', message: { type: 'handover', request: firstRequest(), state: null } }])
    expect(b.coordinator.role()).toBe('in_charge')
    expect(postedOfType('reload')).toEqual([])
  })

  it('the asking tab, turned away: stops the no-answer wait, lets go of the handover lock, stops waiting and steps back; later Use here works', async () => {
    const a = openTab('A', { version: VERSION + 1 })
    await settle()
    const b = openTab('B')
    await settle()
    const c = openTab('C', { version: VERSION + 1 })
    await settle()

    b.coordinator.askForTimer()
    await settle()
    expect(postedOfType('reload')).toEqual([{ tab: 'A', message: { type: 'reload', request: firstRequest() } }])
    expect(b.coordinator.role()).toBe('out_of_date')
    expect(b.roles).toEqual(['waiting', 'asking', 'out_of_date'])
    expect(locks.holder(HANDOVER_LOCK)).toBeUndefined()
    expect(locks.queued(TIMER_LOCK)).toEqual(['C'])
    timeouts.advance(ANSWER_TIMEOUT_MS)
    expect(b.coordinator.role()).toBe('out_of_date')
    expect(a.coordinator.role()).toBe('in_charge')
    expect(a.handlers.handOver).not.toHaveBeenCalled()

    // The handover lock isn't left held: Use here from C goes through.
    c.coordinator.askForTimer()
    await settle()
    expect(c.coordinator.role()).toBe('in_charge')
    expect(a.coordinator.role()).toBe('waiting')
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()
  })

  it('ignores a reload reply for another Use here', async () => {
    openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    channels.freeze('A')
    b.coordinator.askForTimer()
    await settle()

    const stranger = channels.forTab('elsewhere')()
    stranger.postMessage({ type: 'reload', request: 'someone-else' })
    stranger.postMessage({ type: 'reload' })
    await settle()
    expect(b.coordinator.role()).toBe('asking')
    expect(locks.holder(HANDOVER_LOCK)).toBe('B')
  })

  it('started again after finding out (React development mode): still out of date, and asks for no lock', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    b.coordinator.outOfDate(false)
    b.stop()
    const requestsBefore = locks.requests.length
    b.coordinator.start()
    await settle()
    expect(b.coordinator.role()).toBe('out_of_date')
    expect(locks.requests.length).toBe(requestsBefore)
    a.crash()
    await settle()
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()
  })
})

/*
 * Slice 8b's message parser, copied word for word from src/tabs/tabCoordinator.ts
 * on main at 3b44590 (with its helpers and its Message type), to show what an
 * 8b tab, still open after the upgrade, makes of the tags notice (D-103).
 */
type Message8b =
  /**
   * Use here, with the ID of this press, which the tab in charge repeats in
   * its answer, and the asking tab's database version (D-95).
   */
  | { readonly type: 'use_here'; readonly request: string; readonly version: number }
  /** The tab in charge has handed over for that request: with what it couldn't save, or null if it saved it all (D-89). */
  | { readonly type: 'handover'; readonly request: string; readonly state: HandedOver | null }
  /** The tab in charge turned that request away: the asking tab's version is older, so it must reload (D-95). */
  | { readonly type: 'reload'; readonly request: string }
  /** The tab in charge saved a session (D-82). */
  | { readonly type: 'session_saved' }

type Fields = Readonly<Record<string, unknown>>

function fieldsOf(data: unknown): Fields | null {
  return typeof data === 'object' && data !== null && !Array.isArray(data) ? (data as Fields) : null
}

/** A database version as a request may carry it: a whole number from 1. */
function isDatabaseVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

/** A message from another Logbook tab, or null for one that is unknown or malformed. Only its own fields are read. */
function readMessage8b(data: unknown): Message8b | null {
  const fields = fieldsOf(data)
  if (fields === null) {
    return null
  }
  const field = (name: string): unknown => (Object.hasOwn(fields, name) ? fields[name] : undefined)
  const type = field('type')
  const request = field('request')
  if (type === 'session_saved') {
    return { type }
  }
  if (typeof request !== 'string') {
    return null
  }
  if (type === 'use_here') {
    // An 8a tab sends no version; any other version must be a whole number from 1 (D-95).
    const version = Object.hasOwn(fields, 'version') ? fields.version : UNVERSIONED_REQUEST_VERSION
    return isDatabaseVersion(version) ? { type, request, version } : null
  }
  if (type === 'reload') {
    return { type, request }
  }
  if (type !== 'handover') {
    return null
  }
  const state = field('state')
  if (state === null) {
    return { type, request, state }
  }
  const handed = fieldsOf(state)
  const sessions = handed !== null && Object.hasOwn(handed, 'sessions') ? handed.sessions : undefined
  // A 7b tab sends no presets; any other tab sends a list.
  const presets = handed !== null && Object.hasOwn(handed, 'presets') ? handed.presets : []
  if (handed === null || !Object.hasOwn(handed, 'timer') || !Array.isArray(sessions) || !Array.isArray(presets)) {
    return null
  }
  return {
    type,
    request,
    state: { timer: handed.timer, sessions: sessions as readonly unknown[], presets: presets as readonly unknown[] },
  }
}

describe('the tags notice (D-103)', () => {
  it('a tag change is told to every other tab, whatever it is doing, with no tag data; the tab that made it is not told', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    const c = openTab('C')
    await settle()
    c.coordinator.outOfDate(false)

    b.coordinator.tagsChanged()
    await settle()

    expect(postedOfType('tags_changed')).toEqual([{ tab: 'B', message: { type: 'tags_changed' } }])
    expect(a.handlers.tagsChangedElsewhere).toHaveBeenCalledExactlyOnceWith()
    expect(c.handlers.tagsChangedElsewhere).toHaveBeenCalledExactlyOnceWith()
    expect(b.handlers.tagsChangedElsewhere).not.toHaveBeenCalled()
    // Nothing else moves.
    expect(a.coordinator.role()).toBe('in_charge')
    expect(b.coordinator.role()).toBe('waiting')
    expect(a.handlers.sessionSavedElsewhere).not.toHaveBeenCalled()
  })

  it('a notice carrying tag data passes none of it on: the tab reads its tags from the database', async () => {
    const a = openTab('A')
    await settle()
    const stranger = channels.forTab('elsewhere')()
    stranger.postMessage({ type: 'tags_changed', tags: [{ id: 'x', name: 'Planted', deleted: false }], request: 'r', state: { timer: {} } })
    await settle()
    expect(a.handlers.tagsChangedElsewhere).toHaveBeenCalledExactlyOnceWith()
    expect(a.handlers.handOver).not.toHaveBeenCalled()
    expect(a.handlers.takeCharge).toHaveBeenCalledTimes(1)
  })

  it('unknown or malformed messages are ignored, and the tabs carry on: Use here still works afterwards', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()

    const stranger = channels.forTab('elsewhere')()
    for (const junk of [
      'tags_changed',
      ['tags_changed'],
      7,
      undefined,
      { type: 'tags_changed!' },
      { type: 'TAGS_CHANGED' },
      { type: ['tags_changed'] },
      { type: 'tag_deleted', id: 'x' },
      { type: 'presets_changed' },
      { kind: 'tags_changed' },
    ]) {
      stranger.postMessage(junk)
    }
    await settle()
    expect(a.handlers.tagsChangedElsewhere).not.toHaveBeenCalled()
    expect(b.handlers.tagsChangedElsewhere).not.toHaveBeenCalled()
    expect(a.coordinator.role()).toBe('in_charge')
    expect(b.coordinator.role()).toBe('waiting')

    b.coordinator.askForTimer()
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
    expect(a.coordinator.role()).toBe('waiting')
  })

  it('reading a message never throws, whatever arrives on the channel', () => {
    const channel: TabChannel = { postMessage: () => undefined, onmessage: null, close: () => undefined }
    const handlers: TabHandlers = {
      takeCharge: vi.fn(),
      handOver: vi.fn(async () => null),
      sessionSavedElsewhere: vi.fn(),
      tagsChangedElsewhere: vi.fn(),
      settingsChangedElsewhere: vi.fn(),
      onRole: vi.fn(),
    }
    const coordinator = createTabCoordinator({ locks: locks.forTab('A'), openChannel: () => channel, after: timeouts.after, databaseVersion: VERSION }, handlers)
    const stop = coordinator.start()
    for (const data of [undefined, null, 7, 'tags_changed', ['tags_changed'], Object.create(null), { type: 'mystery' }, { type: 'tags_changed', tags: 'all' }]) {
      expect(() => channel.onmessage?.({ data } as MessageEvent)).not.toThrow()
    }
    stop()
  })

  it.each([
    ['the notice', { type: 'tags_changed' }],
    ['the notice with a request ID', { type: 'tags_changed', request: 'r' }],
    ['the notice carrying tags', { type: 'tags_changed', tags: [] }],
  ])("an 8b tab's parser reads %s as a message it doesn't know, which its coordinator drops at once", (_name, message) => {
    expect(readMessage8b(message)).toBeNull()
    // The parser copy still reads what 8b's tabs send each other.
    expect(readMessage8b({ type: 'session_saved' })).toEqual({ type: 'session_saved' })
  })
})

/*
 * Slice 9c's message parser, copied word for word from src/tabs/tabCoordinator.ts
 * on main at acbf635 (its helpers are the ones above, unchanged since 8b), to
 * show what a 9c tab, still open after the upgrade, makes of the settings notice (D-114).
 */
type Message9c =
  /**
   * Use here, with the ID of this press, which the tab in charge repeats in
   * its answer, and the asking tab's database version (D-95).
   */
  | { readonly type: 'use_here'; readonly request: string; readonly version: number }
  /** The tab in charge has handed over for that request: with what it couldn't save, or null if it saved it all (D-89). */
  | { readonly type: 'handover'; readonly request: string; readonly state: HandedOver | null }
  /** The tab in charge turned that request away: the asking tab's version is older, so it must reload (D-95). */
  | { readonly type: 'reload'; readonly request: string }
  /** The tab in charge saved a session (D-82). */
  | { readonly type: 'session_saved' }
  /** A tab changed a tag (D-103). Deliberately empty: each tab reads the tags from the database itself. */
  | { readonly type: 'tags_changed' }

/** A message from another Logbook tab, or null for one that is unknown or malformed. Only its own fields are read. */
function readMessage9c(data: unknown): Message9c | null {
  const fields = fieldsOf(data)
  if (fields === null) {
    return null
  }
  const field = (name: string): unknown => (Object.hasOwn(fields, name) ? fields[name] : undefined)
  const type = field('type')
  const request = field('request')
  // Nothing else in these is read: whatever else a message holds is ignored.
  if (type === 'session_saved' || type === 'tags_changed') {
    return { type }
  }
  if (typeof request !== 'string') {
    return null
  }
  if (type === 'use_here') {
    // An 8a tab sends no version; any other version must be a whole number from 1 (D-95).
    const version = Object.hasOwn(fields, 'version') ? fields.version : UNVERSIONED_REQUEST_VERSION
    return isDatabaseVersion(version) ? { type, request, version } : null
  }
  if (type === 'reload') {
    return { type, request }
  }
  if (type !== 'handover') {
    return null
  }
  const state = field('state')
  if (state === null) {
    return { type, request, state }
  }
  const handed = fieldsOf(state)
  const sessions = handed !== null && Object.hasOwn(handed, 'sessions') ? handed.sessions : undefined
  // A 7b tab sends no presets; any other tab sends a list.
  const presets = handed !== null && Object.hasOwn(handed, 'presets') ? handed.presets : []
  if (handed === null || !Object.hasOwn(handed, 'timer') || !Array.isArray(sessions) || !Array.isArray(presets)) {
    return null
  }
  return {
    type,
    request,
    state: { timer: handed.timer, sessions: sessions as readonly unknown[], presets: presets as readonly unknown[] },
  }
}

describe('the settings notice (D-114)', () => {
  it('a setting change is told to every other tab, whatever it is doing, with no data; the tab that made it is not told', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    const c = openTab('C')
    await settle()
    c.coordinator.outOfDate(false)

    b.coordinator.settingsChanged()
    await settle()

    expect(postedOfType('settings_changed')).toEqual([{ tab: 'B', message: { type: 'settings_changed' } }])
    expect(a.handlers.settingsChangedElsewhere).toHaveBeenCalledExactlyOnceWith()
    expect(c.handlers.settingsChangedElsewhere).toHaveBeenCalledExactlyOnceWith()
    expect(b.handlers.settingsChangedElsewhere).not.toHaveBeenCalled()
    // Nothing else moves: it isn't the tags notice either.
    expect(a.handlers.tagsChangedElsewhere).not.toHaveBeenCalled()
    expect(a.handlers.sessionSavedElsewhere).not.toHaveBeenCalled()
    expect(a.coordinator.role()).toBe('in_charge')
    expect(b.coordinator.role()).toBe('waiting')
  })

  it('a notice carrying data passes none of it on: the tab reads its settings from the database', async () => {
    const a = openTab('A')
    await settle()
    const stranger = channels.forTab('elsewhere')()
    stranger.postMessage({ type: 'settings_changed', keyboardShortcuts: false, settings: { chime: 'false' }, request: 'r', state: { timer: {} } })
    await settle()
    expect(a.handlers.settingsChangedElsewhere).toHaveBeenCalledExactlyOnceWith()
    expect(a.handlers.handOver).not.toHaveBeenCalled()
  })

  it('look-alike messages are ignored, and Use here still works afterwards', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B')
    await settle()
    const stranger = channels.forTab('elsewhere')()
    for (const junk of ['settings_changed', ['settings_changed'], { type: 'SETTINGS_CHANGED' }, { type: 'setting_changed' }, { kind: 'settings_changed' }]) {
      stranger.postMessage(junk)
    }
    await settle()
    expect(a.handlers.settingsChangedElsewhere).not.toHaveBeenCalled()
    expect(b.handlers.settingsChangedElsewhere).not.toHaveBeenCalled()
    b.coordinator.askForTimer()
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
  })

  it.each([
    ['the notice', { type: 'settings_changed' }],
    ['the notice with a request ID', { type: 'settings_changed', request: 'r' }],
    ['the notice carrying settings', { type: 'settings_changed', settings: { keyboardShortcuts: false } }],
  ])("a 9c tab's parser, and an 8b tab's, read %s as a message they don't know, which their coordinators drop at once", (_name, message) => {
    expect(readMessage9c(message)).toBeNull()
    expect(readMessage8b(message)).toBeNull()
    // The parser copies still read what their tabs send each other.
    expect(readMessage9c({ type: 'tags_changed' })).toEqual({ type: 'tags_changed' })
    expect(readMessage9c({ type: 'session_saved' })).toEqual({ type: 'session_saved' })
  })
})

describe('without Web Locks (D-88)', () => {
  it('being out of date changes nothing: the tab runs its timer as before', () => {
    const a = openTab('A', { withLocks: false })
    expect(a.coordinator.outOfDate(true)).toBe(false)
    expect(a.coordinator.outOfDate(false)).toBe(false)
    expect(a.coordinator.role()).toBe('uncoordinated')
  })

  it('each tab runs its own timer, uncoordinated, and Use here does nothing', async () => {
    const a = openTab('A', { withLocks: false })
    const b = openTab('B', { withLocks: false })
    expect(a.coordinator.role()).toBe('uncoordinated')
    expect(b.coordinator.role()).toBe('uncoordinated')
    expect(a.handlers.takeCharge).toHaveBeenCalledTimes(1)
    expect(b.handlers.takeCharge).toHaveBeenCalledTimes(1)
    expect(timerIsElsewhere('uncoordinated')).toBe(false)

    b.coordinator.askForTimer()
    await settle()
    expect(a.handlers.handOver).not.toHaveBeenCalled()
    expect(b.coordinator.role()).toBe('uncoordinated')
    expect(locks.requests).toEqual([])
  })
})

describe('when the browser refuses the lock (L2, D-88)', () => {
  /** Refuses the requests `refused` picks, by their number from 1, with an error of this name. */
  const refusing =
    (refused: (request: number) => boolean, name = 'SecurityError') =>
    (tabLocks: TabLocks): TabLocks => {
      let requests = 0
      return {
        request: (...args) => {
          requests += 1
          return refused(requests) ? Promise.reject(new DOMException('Access to the locks is denied.', name)) : tabLocks.request(...args)
        },
      }
    }
  const always = refusing(() => true)

  it('at the first request, the tab runs the timer uncoordinated, and never says another tab has it', async () => {
    const a = openTab('A', { through: always })
    const b = openTab('B', { through: always })
    await settle()
    for (const tab of [a, b]) {
      expect(tab.coordinator.role()).toBe('uncoordinated')
      expect(tab.handlers.takeCharge.mock.calls).toEqual([[null]])
      expect(tab.roles.some(timerIsElsewhere)).toBe(false)
    }
    // As with no locks at all: Use here does nothing, and being out of date changes nothing.
    b.coordinator.askForTimer()
    await settle()
    expect(a.handlers.handOver).not.toHaveBeenCalled()
    expect(a.coordinator.outOfDate(false)).toBe(false)
    expect(a.coordinator.role()).toBe('uncoordinated')
  })

  it('a request that was only stopped isn’t a refusal: the tab waits, and takes the timer when it can', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B', { through: refusing((request) => request === 1, 'AbortError') })
    await settle()
    expect(b.coordinator.role()).toBe('waiting')
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()
    a.crash()
    await settle()
    expect(b.coordinator.role()).toBe('in_charge')
  })

  it('a refusal that comes later changes nothing: another tab may have the timer', async () => {
    const a = openTab('A')
    await settle()
    const b = openTab('B', { through: refusing((request) => request > 1) })
    await settle()
    expect(b.coordinator.role()).toBe('waiting')
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()
    b.coordinator.askForTimer()
    await settle()
    expect(b.coordinator.role()).toBe('asking')
    expect(a.coordinator.role()).toBe('in_charge')
  })

  it('stopped before the refusal arrives, or already out of date, the tab takes nothing', async () => {
    const a = openTab('A', { through: always })
    a.stop()
    const b = openTab('B', { through: always })
    b.coordinator.outOfDate(false)
    await settle()
    expect(a.handlers.takeCharge).not.toHaveBeenCalled()
    expect(b.handlers.takeCharge).not.toHaveBeenCalled()
    expect(b.coordinator.role()).toBe('out_of_date')
  })

  it('started again after a stop, as React does in development, it asks again and runs the timer', async () => {
    const a = openTab('A', { through: always })
    await settle()
    a.stop()
    a.coordinator.start()
    await settle()
    expect(a.coordinator.role()).toBe('uncoordinated')
    expect(a.handlers.takeCharge).toHaveBeenCalledTimes(2)
  })
})
