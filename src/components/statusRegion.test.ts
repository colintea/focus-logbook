import { describe, expect, it } from 'vitest'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import { runTagChoice } from '../timer/tagPicker.ts'
import type { TimerContext } from '../timer/timer.ts'
import { createTimerStore, type TimerStore } from '../timer/timerStore.ts'
import {
  type Announcement,
  SAY_AGAIN_MS,
  type StatusRegion,
  statusRegionNext,
  statusRegionSaid,
  statusRegionStart,
} from './statusRegion.ts'

// D-107 (refined): every announcement is read out, even in the same words as
// the last; a timer step is read out once. A screen reader reads a status
// region when its text changes to new words, so these tests follow the
// region's text and list each change to words, as a screen reader hears them.
// The real timing (SAY_AGAIN_MS) and two separate writes are checked in a
// headless browser with a MutationObserver.

const MINUTE = 60_000
const T0 = Date.parse('2026-12-08T14:00:00Z')

/** A loaded timer store on a clock the test moves, with tags in use. */
function storeWithClock() {
  const clock = { now: T0 }
  const store = createTimerStore((): TimerContext => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => 'session-id' }))
  store.load(null, ONLY_POMODORO)
  store.setTagsInUse([AZ_104, WRITING])
  return { store, clock }
}

/** The store's latest announcement, as the Timer page passes it to its status region. */
const latestOf = (store: TimerStore): Announcement => ({
  text: store.getSnapshot().announcement,
  count: store.getSnapshot().announcementCount,
})

/**
 * A screen reader on the Timer page's status region: the region follows each
 * change of the store, as the page's render does, and `heard` lists the words
 * read out, once each time the region's text changes to words. `wait` lets
 * SAY_AGAIN_MS pass.
 */
function listenTo(store: TimerStore) {
  let region = statusRegionStart(latestOf(store))
  const heard: string[] = []
  const follow = (next: StatusRegion): void => {
    if (next.text !== region.text && next.text !== '') {
      heard.push(next.text)
    }
    region = next
  }
  store.subscribe(() => follow(statusRegionNext(region, latestOf(store))))
  return {
    heard,
    region: () => region,
    wait: () => follow(statusRegionSaid(region)),
  }
}

describe('the status region reads each announcement once (D-107)', () => {
  it('announcing the same words twice is heard twice: "AZ-104 study chosen", then again', () => {
    const { store } = storeWithClock()
    const reader = listenTo(store)

    store.announce('AZ-104 study chosen')
    reader.wait()
    store.announce('AZ-104 study chosen')
    // Cleared first, the words written back once the region has been empty for a moment.
    expect(reader.region()).toEqual({ text: '', pending: 'AZ-104 study chosen', count: 2 })
    reader.wait()

    expect(reader.heard).toEqual(['AZ-104 study chosen', 'AZ-104 study chosen'])
  })

  it('picking the tag already chosen is read out again, as a pick of another tag is', () => {
    const { store } = storeWithClock()
    const reader = listenTo(store)
    const pick = (tagId: string, name: string) => runTagChoice(store, { type: 'choose', tagId, announcement: `${name} chosen` })

    expect(pick(AZ_104.id, 'AZ-104 study')).toBeNull()
    reader.wait()
    // The choice doesn't change, and nothing in the timer moves: only the announcement says Enter worked.
    const before = store.getSnapshot().state
    expect(pick(AZ_104.id, 'AZ-104 study')).toBeNull()
    expect(store.getSnapshot().state).toBe(before)
    reader.wait()
    expect(pick(WRITING.id, 'Writing')).toBeNull()
    reader.wait()

    expect(reader.heard).toEqual(['AZ-104 study chosen', 'AZ-104 study chosen', 'Writing chosen'])
  })

  it('a timer step is heard exactly once, however many ticks follow', () => {
    const { store, clock } = storeWithClock()
    const reader = listenTo(store)
    const tickFor = (seconds: number) => {
      for (let second = 0; second < seconds; second++) {
        clock.now += 1000
        store.tick()
        reader.wait()
      }
    }

    store.act('start')
    reader.wait()
    tickFor(5)
    expect(reader.heard).toEqual(['Focus started.'])

    store.act('pause')
    reader.wait()
    tickFor(5)
    store.act('resume')
    reader.wait()
    tickFor(5)
    expect(reader.heard).toEqual(['Focus started.', 'Focus paused.', 'Focus resumed.'])

    // The session reaches zero on a tick: one announcement, with what comes next.
    clock.now = T0 + 26 * MINUTE
    store.tick()
    reader.wait()
    tickFor(5)
    expect(reader.heard).toEqual(['Focus started.', 'Focus paused.', 'Focus resumed.', 'Focus session complete. Short break ready to start.'])
  })

  it('a step and a pick each add one to the count; a tick with nothing to say adds none', () => {
    const { store, clock } = storeWithClock()
    const count = () => store.getSnapshot().announcementCount
    const start = count()

    store.act('start')
    expect(count()).toBe(start + 1)
    clock.now += 1000
    store.tick()
    expect(count()).toBe(start + 1)
    store.announce('AZ-104 study chosen')
    store.announce('AZ-104 study chosen')
    expect(count()).toBe(start + 3)
  })

  it('a refusal in the same words as the last is read out again: each press gets an answer', () => {
    const { store, clock } = storeWithClock()
    const reader = listenTo(store)
    store.act('start')
    clock.now = T0 + 25 * MINUTE
    store.tick()
    reader.wait()

    // During the break the timer refuses a tag, each time.
    expect(store.setTag(AZ_104.id)).toBe('Breaks have no tag.')
    reader.wait()
    expect(store.setTag(AZ_104.id)).toBe('Breaks have no tag.')
    reader.wait()

    expect(reader.heard.slice(-2)).toEqual(['Breaks have no tag.', 'Breaks have no tag.'])
  })
})

describe('statusRegionNext and statusRegionSaid', () => {
  const said = (text: string, count: number): Announcement => ({ text, count })
  const holding = (text: string, count: number): StatusRegion => ({ text, pending: null, count })

  it('starts with the latest words as they are', () => {
    expect(statusRegionStart(said('Focus started.', 3))).toEqual(holding('Focus started.', 3))
  })

  it('writes new words at once', () => {
    expect(statusRegionNext(holding('Focus started.', 1), said('Focus paused.', 2))).toEqual(holding('Focus paused.', 2))
  })

  it('clears the region for the same words, and writes them back once the wait is over', () => {
    const cleared = statusRegionNext(holding('Focus paused.', 1), said('Focus paused.', 2))
    expect(cleared).toEqual({ text: '', pending: 'Focus paused.', count: 2 })
    expect(statusRegionSaid(cleared)).toEqual(holding('Focus paused.', 2))
  })

  it('while words wait, the newest announcement takes their place and waits in turn: only the newest is read', () => {
    const waiting = { text: '', pending: 'AZ-104 study chosen', count: 2 }
    expect(statusRegionNext(waiting, said('Focus started.', 3))).toEqual({ text: '', pending: 'Focus started.', count: 3 })
  })

  it('changes nothing when nothing new is announced, waiting or not', () => {
    const region = holding('Focus started.', 1)
    expect(statusRegionNext(region, said('Focus started.', 1))).toBe(region)
    const waiting = { text: '', pending: 'Focus started.', count: 2 }
    expect(statusRegionNext(waiting, said('Focus started.', 2))).toBe(waiting)
    expect(statusRegionSaid(region)).toBe(region)
  })

  it('shows words replaced without an announcement as they are, ending a wait: the timer left this tab, say', () => {
    expect(statusRegionNext(holding('Focus started.', 4), said('', 4))).toEqual(holding('', 4))
    expect(statusRegionNext({ text: '', pending: 'Focus started.', count: 4 }, said('', 4))).toEqual(holding('', 4))
    // The tab runs the timer again: the latest words show, as on the first render.
    expect(statusRegionNext(holding('', 4), said('Focus started.', 4))).toEqual(holding('Focus started.', 4))
  })

  it('waits 100 ms, several frames: long enough for the empty region to reach screen readers', () => {
    expect(SAY_AGAIN_MS).toBe(100)
  })
})
