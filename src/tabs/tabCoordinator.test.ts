import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import {
  ANSWER_TIMEOUT_MS,
  createTabCoordinator,
  type HandedOver,
  HANDOVER_LOCK,
  MESSAGE_WAIT_MS,
  type TabHandlers,
  type TabRole,
  TIMER_LOCK,
  timerIsElsewhere,
} from './tabCoordinator.ts'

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

/** A tab with the coordinator started, and spies for what it asks of the app. */
function openTab(name: string, { withLocks = true } = {}) {
  const roles: TabRole[] = []
  const handlers = {
    takeCharge: vi.fn<TabHandlers['takeCharge']>(),
    handOver: vi.fn<TabHandlers['handOver']>(async () => null),
    sessionSavedElsewhere: vi.fn<TabHandlers['sessionSavedElsewhere']>(),
    onRole: (role: TabRole) => roles.push(role),
  }
  const coordinator = createTabCoordinator(
    { locks: withLocks ? locks.forTab(name) : undefined, openChannel: channels.forTab(name), after: timeouts.after },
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

describe('without Web Locks (D-88)', () => {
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
