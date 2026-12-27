import { describe, expect, it } from 'vitest'
import { minutes, type SessionOptions, sessionOn } from '../testing/sessions.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import { addDays } from './dates.ts'
import type { LinePart } from './history.ts'
import { STATS_WORDS } from './statsPage.ts'
import { sessionsWithTag, startShown, tagNumbers, tagSentence } from './tagPage.ts'

// The top of a tag's page (N1 to N5; handoff 4.7, spec 14, D-154, D-184), in
// December 2026: the 21st is a Monday, so the week began on Sunday the 20th.

const PIANO = AZ_104.id
const OTHER = WRITING.id
const MONDAY = '2026-12-21'

const at = (date: string, options: SessionOptions = {}): SessionRecord => sessionOn(date, { tagId: PIANO, ...options })
const text = (parts: readonly LinePart[]): string => parts.map((part) => part.text).join('')
const spoken = (parts: readonly LinePart[]): string => parts.map((part) => part.spoken).join('')

const numbersOn = (today: string, sessions: readonly SessionRecord[]) => tagNumbers(sessionsWithTag(sessions, PIANO), today)
const parts = (today: string, sessions: readonly SessionRecord[]) => tagSentence('Piano', numbersOn(today, sessions), today)
const sentence = (today: string, ...sessions: readonly SessionRecord[]): string => text(parts(today, sessions))
/** The bars' times, oldest day first, or null for no bars. */
const bars = (today: string, ...sessions: readonly SessionRecord[]): readonly string[] | null => {
  const numbers = numbersOn(today, sessions)
  return numbers?.isRecent === true ? numbers.bars.map(({ time }) => time.join(' ')) : null
}
const EMPTY_BARS = Array.from({ length: 7 }, () => '0m')

describe('when Start a session shows (P9, spec 6.6)', () => {
  const here = (mode: 'focus' | 'short_break' | 'long_break', status: 'idle' | 'running' | 'paused') => ({ hasTimer: true, view: { mode, status } })

  it('before a session, and on a break in any state, but not while a session runs or is paused', () => {
    for (const card of [here('focus', 'idle'), here('short_break', 'idle'), here('short_break', 'running'), here('long_break', 'paused')]) {
      expect(startShown(true, card)).toBe(true)
    }
    expect(startShown(true, here('focus', 'running'))).toBe(false)
    expect(startShown(true, here('focus', 'paused'))).toBe(false)
  })

  it('never while the tags can’t be read, nor in a tab without the timer', () => {
    expect(startShown(false, here('focus', 'idle'))).toBe(false)
    expect(startShown(true, { ...here('focus', 'idle'), hasTimer: false })).toBe(false)
  })
})

describe('which sessions count (N1)', () => {
  it('only those with exactly this tag', () => {
    const mine = at(MONDAY)
    expect(sessionsWithTag([mine, at(MONDAY, { tagId: OTHER }), at(MONDAY, { tagId: null })], PIANO)).toEqual([mine])
  })

  it('overlap between them counts once, and overlap with another tag not at all', () => {
    const start = `${MONDAY}T15:00:00.000Z`
    const sessions = [
      at(MONDAY, { start, focusedSeconds: minutes(60) }),
      at(MONDAY, { start: `${MONDAY}T15:30:00.000Z`, focusedSeconds: minutes(60) }),
      at(MONDAY, { start, focusedSeconds: minutes(300), tagId: OTHER }),
    ]
    expect(sentence(MONDAY, ...sessions)).toBe('1h 30m this week, 1h 30m in all.')
    expect(bars(MONDAY, ...sessions)?.at(-1)).toBe('1h 30m')
  })
})

describe('the sentence (N2)', () => {
  it('has the week, the streak from 2 days, and everything', () => {
    const sessions = [at(MONDAY, { focusedSeconds: minutes(75) }), at('2026-12-20', { focusedSeconds: minutes(50) }), at('2026-06-01', { focusedSeconds: minutes(3200) })]
    expect(sentence(MONDAY, ...sessions)).toBe('2h 5m this week, and 2 days in a row. 55h 25m in all.')
  })

  it('without a streak of 2 days: the week and everything', () => {
    expect(sentence(MONDAY, at(MONDAY, { focusedSeconds: minutes(15) }), at('2026-11-01', { focusedSeconds: minutes(710) }))).toBe('15m this week, 12h 5m in all.')
  })

  it('the numbers are semibold, "Nothing yet" too, and the rest is not; screen readers hear the times in words', () => {
    const strong = (line: readonly LinePart[]): readonly string[] => line.filter((part) => part.strong).map((part) => part.text)
    const streak = parts(MONDAY, [at(MONDAY, { focusedSeconds: minutes(75) }), at('2026-12-20', { focusedSeconds: minutes(50) })])
    expect(strong(streak)).toEqual(['2h 5m', '2 days', '2h 5m'])
    expect(spoken(streak)).toBe('2 hours 5 minutes this week, and 2 days in a row. 2 hours 5 minutes in all.')
    const saturday = [at('2026-12-19')]
    expect(strong(parts('2026-12-20', saturday))).toEqual(['Nothing yet', '25m'])
    expect(strong(parts('2026-12-20', [...saturday, at('2026-12-18')]))).toEqual(['Nothing yet', '2 days', '50m'])
    expect(strong(parts('2026-12-31', saturday))).toEqual(['25m'])
  })

  it('last used, by its date, with the year when it isn’t this one', () => {
    const used = (date: string) => at(date, { focusedSeconds: minutes(125) })
    expect(sentence(MONDAY, used('2026-10-14'))).toBe('2h 5m in all, last used October 14.')
    expect(sentence('2027-02-01', used('2026-12-14'))).toBe('2h 5m in all, last used December 14, 2026.')
  })

  it('before the first session it names the tag, as it was typed', () => {
    expect(sentence(MONDAY)).toBe('Nothing here yet. Sessions you tag with Piano show up on this page.')
    expect(sentence(MONDAY, at(MONDAY, { tagId: OTHER }))).toBe('Nothing here yet. Sessions you tag with Piano show up on this page.')
    expect(tagSentence('<b>', null, MONDAY)).toEqual([{ text: 'Nothing here yet. Sessions you tag with <b> show up on this page.', spoken: 'Nothing here yet. Sessions you tag with <b> show up on this page.', strong: false }])
  })
})

describe('the bars, and "last used" (N3)', () => {
  it.each([
    [0, true],
    [-6, true],
    [-7, false],
    [-400, false],
    [1, true],
    [21, true],
    [900, true],
  ])('a last session %i days from today: bars %s', (days, isRecent) => {
    const session = at(addDays(MONDAY, days))
    expect(numbersOn(MONDAY, [session])?.isRecent).toBe(isRecent)
    expect(sentence(MONDAY, session).includes('last used')).toBe(!isRecent)
  })
})

describe('there is no reminder (N4)', () => {
  it.each([1, 2, 5, 40])('after a streak of %i days up to yesterday', (days) => {
    const sessions = Array.from({ length: days }, (_, back) => at(addDays(MONDAY, -1 - back)))
    expect(numbersOn(MONDAY, sessions)?.streak).toMatchObject({ days, state: 'at_risk' })
    expect(sentence(MONDAY, ...sessions)).not.toContain(STATS_WORDS.keepItGoing)
    expect(sentence(MONDAY, ...sessions)).not.toMatch(/focus/i)
  })
})

describe('the lines of spec 14 (N5, D-184)', () => {
  const weekend = [at('2026-12-18'), at('2026-12-19'), at('2026-12-20')]
  const THREE_DAYS = '25m this week, and 3 days in a row. 1h 15m in all.'

  it('Friday to Sunday, on Monday: 3 days, and an empty bar today; another tag’s session today changes nothing', () => {
    for (const others of [[], [at(MONDAY, { tagId: OTHER })]]) {
      expect(sentence(MONDAY, ...weekend, ...others)).toBe(THREE_DAYS)
      expect(bars(MONDAY, ...weekend, ...others)).toEqual(['0m', '0m', '0m', '25m', '25m', '25m', '0m'])
    }
  })

  it('a session with this tag makes it 4 days; without one the streak is gone at midnight', () => {
    expect(sentence(MONDAY, ...weekend, at(MONDAY))).toBe('50m this week, and 4 days in a row. 1h 40m in all.')
    expect(sentence('2026-12-22', ...weekend)).toBe('25m this week, 1h 15m in all.')
  })

  it('on Sunday the week is new: "Nothing yet", with the streak of Thursday to Saturday, or without one', () => {
    const [thursday, friday, saturday] = [at('2026-12-17'), at('2026-12-18'), at('2026-12-19')]
    expect(sentence('2026-12-20', thursday, friday, saturday)).toBe('Nothing yet this week, and 3 days in a row. 1h 15m in all.')
    expect(sentence('2026-12-20', saturday)).toBe('Nothing yet this week, 25m in all.')
  })

  it('used on December 15 it still has bars on the 21st; used on the 14th it doesn’t', () => {
    expect(bars(MONDAY, at('2026-12-15'))).toEqual(['25m', '0m', '0m', '0m', '0m', '0m', '0m'])
    expect(sentence(MONDAY, at('2026-12-15'))).toBe('Nothing yet this week, 25m in all.')
    expect(bars(MONDAY, at('2026-12-14'))).toBeNull()
    expect(sentence(MONDAY, at('2026-12-14'))).toBe('25m in all, last used December 14.')
    expect(sentence('2027-01-02', at('2026-12-14'))).toBe('25m in all, last used December 14, 2026.')
  })

  it('one dated Tuesday, on Monday: this week, with seven empty bars', () => {
    expect(sentence(MONDAY, at('2026-12-22'))).toBe('25m this week, 25m in all.')
    expect(bars(MONDAY, at('2026-12-22'))).toEqual(EMPTY_BARS)
  })

  it('one dated three weeks ahead, or on Sunday when today is Saturday: nothing yet this week, and never "last used"', () => {
    for (const [today, date] of [[MONDAY, addDays(MONDAY, 21)], ['2026-12-19', '2026-12-20']]) {
      expect(sentence(today, at(date))).toBe('Nothing yet this week, 25m in all.')
      expect(bars(today, at(date))).toEqual(EMPTY_BARS)
    }
  })
})
