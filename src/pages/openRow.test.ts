import { describe, expect, it } from 'vitest'
import type { FinishedRow } from '../stats/finished.ts'
import type { TimerView } from '../timer/timer.ts'
import { canWorkOnAgain, type CardForRows, heightOpenAdds, rowForFocus, rowShown, type RowSizes, scrollToShow, trashTakesPress } from './openRow.ts'

// An open row's rules (slice R6b; spec 6.8, handoff 4.5; D-172, D-179). The
// numbers in the names are the brief's checks. What needs a real page (that
// focus gets there, that the page scrolls) is checked in a headless browser.

const ROW: FinishedRow = {
  id: 'a',
  name: 'Reply to emails',
  hasName: true,
  note: '',
  tag: 'Admin',
  start: '1:40 PM',
  length: '25m',
  spokenLength: '25 minutes',
  spoken: 'Reply to emails, Admin, 1:40 PM, 25 minutes',
}

describe('what a row shows while something is typed in it', () => {
  it('its session, when nothing is', () => {
    expect(rowShown(ROW, undefined)).toEqual({ ...ROW, nameTyped: 'Reply to emails' })
  })

  it('the name letter by letter in its field, and everywhere else only once there is one (N3)', () => {
    expect(rowShown(ROW, { name: 'Reply ' })).toMatchObject({ nameTyped: 'Reply ', name: 'Reply', spoken: 'Reply, Admin, 1:40 PM, 25 minutes' })
    for (const emptied of ['', '   ']) {
      expect(rowShown(ROW, { name: emptied })).toMatchObject({ nameTyped: emptied, name: 'Reply to emails', spoken: ROW.spoken })
    }
  })

  it('the note as typed, and says that there is one (T2, O2)', () => {
    expect(rowShown(ROW, { note: 'Ask Dana' })).toMatchObject({ note: 'Ask Dana', spoken: `${ROW.spoken}, has a note` })
    expect(rowShown({ ...ROW, note: 'Ask Dana', spoken: `${ROW.spoken}, has a note` }, { note: ' ' })).toMatchObject({ note: ' ', spoken: ROW.spoken })
  })
})

describe('Work on this again (W3)', () => {
  const card = (mode: TimerView['mode'], status: TimerView['status'], more: Partial<CardForRows> = {}): CardForRows => ({ hasTimer: true, taskName: 'Write', view: { mode, status }, ...more })

  it('shows before a session, and on every kind of break', () => {
    for (const where of [card('focus', 'idle'), card('short_break', 'idle'), card('short_break', 'running'), card('long_break', 'paused')]) {
      expect(canWorkOnAgain(ROW, where)).toBe(true)
    }
  })

  it('is hidden while a session runs or is paused, and in a tab without the timer (D-172)', () => {
    expect(canWorkOnAgain(ROW, card('focus', 'running'))).toBe(false)
    expect(canWorkOnAgain(ROW, card('focus', 'paused'))).toBe(false)
    expect(canWorkOnAgain(ROW, card('focus', 'idle', { hasTimer: false }))).toBe(false)
    expect(canWorkOnAgain(ROW, card('short_break', 'running', { hasTimer: false }))).toBe(false)
  })

  it('is hidden for the task on the card, however it is written, and for a session without a name', () => {
    for (const taskName of ['Reply to emails', 'REPLY to emails ', 'reply to emails']) {
      expect(canWorkOnAgain(ROW, card('focus', 'idle', { taskName }))).toBe(false)
      expect(canWorkOnAgain(ROW, card('short_break', 'running', { taskName }))).toBe(false)
    }
    expect(canWorkOnAgain({ name: 'Focus', hasName: false }, card('focus', 'idle'))).toBe(false)
  })

  it('tells a task called "Focus" from a session without a name', () => {
    expect(canWorkOnAgain({ name: 'Focus', hasName: true }, card('focus', 'idle'))).toBe(true)
    const nameless: FinishedRow = { ...ROW, name: 'Focus', hasName: false }
    for (const [name, hasName] of [['Focus', false], ['', false], ['Focu', true], ['Reply', true]] as const) {
      expect(rowShown(nameless, { name })).toMatchObject({ hasName })
    }
  })
})

describe('where focus goes when a row leaves the list (F2)', () => {
  it('stays on a row that is still there', () => {
    expect(rowForFocus(['c', 'b', 'a'], 'b', ['c', 'b', 'a'])).toBe('b')
    expect(rowForFocus(['b', 'a'], 'b', ['c', 'b', 'a'])).toBe('b')
  })

  it('goes to the next row, else the one before, else none is left', () => {
    expect(rowForFocus(['c', 'b', 'a'], 'c', ['b', 'a'])).toBe('b')
    expect(rowForFocus(['c', 'b', 'a'], 'b', ['c', 'a'])).toBe('a')
    expect(rowForFocus(['c', 'b', 'a'], 'a', ['c', 'b'])).toBe('b')
    expect(rowForFocus(['a'], 'a', [])).toBeNull()
  })

  it('looks past others that went at the same time, and never at one that wasn’t beside it', () => {
    expect(rowForFocus(['d', 'c', 'b', 'a'], 'c', ['d', 'a'])).toBe('a')
    expect(rowForFocus(['d', 'c', 'b', 'a'], 'b', ['d'])).toBe('d')
    // Midnight: the held row was the last one of yesterday, and nothing is left.
    expect(rowForFocus(['b', 'a'], 'b', [])).toBeNull()
    expect(rowForFocus([], 'a', ['b'])).toBeNull()
  })
})

describe('a press on the trash can just after its row opens (D-201)', () => {
  it('by mouse or touch does nothing for the first 500 ms: it can be the second of a double-click', () => {
    for (const detail of [1, 2]) {
      expect(trashTakesPress({ detail, msOpen: 0 })).toBe(false)
      expect(trashTakesPress({ detail, msOpen: 499 })).toBe(false)
      expect(trashTakesPress({ detail, msOpen: 500 })).toBe(true)
    }
  })

  it('by keyboard always deletes', () => {
    expect(trashTakesPress({ detail: 0, msOpen: 0 })).toBe(true)
    expect(trashTakesPress({ detail: 0, msOpen: 500 })).toBe(true)
  })
})

describe('how far the page scrolls when a row opens (O5)', () => {
  const sizes = (more: Partial<RowSizes>): RowSizes => ({ top: 600, topPart: 42, paper: 135.8, closesAbove: 0, windowHeight: 700, ...more })

  it('until all of it shows, with the room under it', () => {
    // As the prototype does it: 80 px and the paper under the row's top.
    expect(scrollToShow(sizes({}))).toBeCloseTo(600 + 80 + 135.8 - 700)
    expect(scrollToShow(sizes({ topPart: 63 }))).toBeCloseTo(600 + 80 + 21 + 135.8 - 700)
  })

  it('not at all if it shows already', () => {
    expect(scrollToShow(sizes({ top: 484.2 }))).toBeCloseTo(0)
    expect(scrollToShow(sizes({ top: 300 }))).toBe(0)
  })

  it('less by what the row above it loses when it closes', () => {
    const above = heightOpenAdds({ paper: 135.8, topPart: 42, topPartClosed: 42 })
    expect(above).toBeCloseTo(159.8)
    expect(scrollToShow(sizes({ top: 700, closesAbove: above }))).toBeCloseTo(700 - 159.8 + 80 + 135.8 - 700)
    // One with its tag on a second line is higher while it is open.
    expect(heightOpenAdds({ paper: 100, topPart: 60, topPartClosed: 54 })).toBe(130)
  })
})
