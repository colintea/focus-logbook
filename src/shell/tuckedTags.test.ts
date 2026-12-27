import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addDays } from '../stats/dates.ts'
import { tagRecord } from '../testing/tags.ts'
import type { Tag } from '../timer/tags.ts'
import { toUtcSecond } from '../timer/validation.ts'
import { MORE_CLOSED, moreOnPage, NONE_TUCKED, tuckedTags, type TuckedFrom } from './tuckedTags.ts'

// Which tags tuck away (K1, K3, K4) and when "Show 8 more" opens by itself
// (B2); that the tag on the card never does (K2) is in sidebarView.test.ts.
// The device's zone never decides a date here: it is always passed in.
const machineZone = process.env.TZ

beforeAll(() => {
  process.env.TZ = 'America/Toronto'
})

afterAll(() => {
  if (machineZone === undefined) {
    delete process.env.TZ
  } else {
    process.env.TZ = machineZone
  }
})

const TODAY = '2026-12-21'
const TORONTO = 'America/Toronto'

/** Noon in Toronto on a day in winter. */
const noonOn = (date: string): number => Date.parse(`${date}T12:00:00-05:00`)
const tag = (n: number, changed: string, at = noonOn(changed)): Tag => ({ ...tagRecord(n, `Tag ${n}`), updatedAt: toUtcSecond(at) })
const OLD = tag(1, '2026-01-05')
const usedOn = (localDate: string, tagId: string = OLD.id) => ({ tagId, localDate })

const tucked = (change: Partial<TuckedFrom>, last: ReadonlySet<string> = NONE_TUCKED) => tuckedTags(last, { sessions: [], tags: [OLD], today: TODAY, timeZone: TORONTO, ...change })
const isTucked = (change: Partial<TuckedFrom>): boolean => tucked(change).has(OLD.id)

it('runs in the time zone it says it does', () => {
  expect(new Date(2026, 11, 21).getTimezoneOffset()).toBe(300)
})

describe('when both the last session and the last change were more than 30 days ago (K1)', () => {
  it.each([
    [0, false],
    [-30, false],
    [-31, true],
    [-400, true],
    // Dated after today, however far ahead.
    [1, false],
    [200, false],
  ])('a last session %i days from today: tucked %s', (days, away) => {
    expect(isTucked({ sessions: [usedOn('2025-06-01'), usedOn(addDays(TODAY, days))] })).toBe(away)
  })

  it.each([
    [0, false],
    [-30, false],
    [-31, true],
  ])('changed %i days from today, never used: tucked %s', (days, away) => {
    expect(tucked({ tags: [tag(1, addDays(TODAY, days))] }).has(OLD.id)).toBe(away)
  })

  it('one that changed today stays, although its only session is 31 days old', () => {
    expect(isTucked({ tags: [tag(1, TODAY)], sessions: [usedOn(addDays(TODAY, -31))] })).toBe(false)
  })

  it('another tag’s sessions, and those without one, don’t count', () => {
    expect(isTucked({ sessions: [usedOn(TODAY, tag(2, TODAY).id), { tagId: null, localDate: TODAY }] })).toBe(true)
  })

  it('goes by the local date it changed on: at 11 PM in Toronto it is already the next day in UTC', () => {
    // 31 days ago, 11 PM: in UTC it says 30 days ago.
    const late = tag(1, '', Date.parse('2026-11-20T23:00:00-05:00'))
    expect(late.updatedAt).toBe('2026-11-21T04:00:00.000Z')
    expect(tucked({ tags: [late] }).size).toBe(1)
    expect(tucked({ tags: [late], timeZone: 'UTC' }).size).toBe(0)
    // And 30 days ago, 11 PM, stays.
    expect(tucked({ tags: [tag(1, '', Date.parse('2026-11-21T23:00:00-05:00'))] }).size).toBe(0)
  })
})

describe('what can’t be read moves nothing (K3), and nothing new is the same set (K4)', () => {
  const away = tucked({})

  it('while the sessions or the tags can’t be read each stays as it was', () => {
    expect([...away]).toEqual([OLD.id])
    for (const unread of [{ sessions: null }, { tags: null }, { sessions: null, tags: null }]) {
      expect(tucked(unread, away)).toBe(away)
      expect(tucked(unread)).toBe(NONE_TUCKED)
    }
  })

  it('the same tags give the same set, so nothing is drawn again', () => {
    expect(tucked({ sessions: [usedOn('2025-06-01')] }, away)).toBe(away)
    expect(tucked({ tags: [] })).toBe(NONE_TUCKED)
  })

  it('a new day tucks one away, and a session brings it back', () => {
    const sessions = [usedOn(addDays(TODAY, -30))]
    const before = tucked({ sessions })
    const after = tucked({ sessions, today: addDays(TODAY, 1) }, before)
    expect([before.size, after.size]).toEqual([0, 1])
    expect(tucked({ sessions: [...sessions, usedOn(TODAY)] }, after).size).toBe(0)
  })
})

describe('"Show 8 more" opens by itself on the page of a tag in it (B2)', () => {
  it('starts closed, and stays so on any other page', () => {
    expect(MORE_CLOSED.open).toBe(false)
    expect(moreOnPage(MORE_CLOSED, null)).toBe(MORE_CLOSED)
  })

  it('opens when you come to one, once: closed there, it stays closed', () => {
    const opened = moreOnPage(MORE_CLOSED, OLD.id)
    expect(opened.open).toBe(true)
    expect(moreOnPage(opened, OLD.id)).toBe(opened)
    const closed = { ...opened, open: false }
    expect(moreOnPage(closed, OLD.id)).toBe(closed)
    // The page of another one in it opens it again, and so does coming back.
    expect(moreOnPage(closed, 'another').open).toBe(true)
    expect(moreOnPage(moreOnPage(closed, null), OLD.id).open).toBe(true)
  })

  it('leaving for another page keeps it as you left it', () => {
    expect(moreOnPage(moreOnPage(MORE_CLOSED, OLD.id), null).open).toBe(true)
    expect(moreOnPage({ open: false, openedFor: OLD.id }, null).open).toBe(false)
  })
})
