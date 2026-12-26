import { describe, expect, it } from 'vitest'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { Tag } from '../timer/tags.ts'
import { ALL_TAGS, type TagFilter } from './filter.ts'
import {
  CHART_FLOOR_SECONDS,
  daysText,
  STATS_WORDS,
  type StatsLog,
  type StatsPageInput,
  type StatsPageView,
  statsPageLoading,
  statsPageView,
} from './statsPage.ts'

/** Saturday, December 19, 2026, as in the mockup. */
const TODAY = '2026-12-19'
const NO_TAG: TagFilter = { kind: 'none' }
const azFilter: TagFilter = { kind: 'tag', tagId: AZ_104.id }
/** The tags in use, A–Z, as the session log keeps them. */
const TAGS: readonly Tag[] = [AZ_104, WRITING]

function view(input: Partial<StatsPageInput> = {}): StatsPageView {
  return statsPageView({ sessions: [], today: TODAY, filter: ALL_TAGS, tags: TAGS, lastReadTags: TAGS, ...input })
}

/** The view once the sessions are read: fails the test for `unreadable`. */
function shown(input: Partial<StatsPageInput> = {}) {
  const result = view(input)
  if (result.state === 'unreadable') {
    throw new Error('Expected the sessions to be readable.')
  }
  return result
}

/** A session on `date`, `focused` seconds from `hour`:00 UTC, with a tag and an outcome if given. */
function on(date: string, focused: number, options: { hour?: number; tagId?: string | null; outcome?: SessionRecord['outcome'] } = {}): SessionRecord {
  const hour = String(options.hour ?? 15).padStart(2, '0')
  return sessionOn(date, { focusedSeconds: focused, start: `${date}T${hour}:00:00.000Z`, tagId: options.tagId ?? null, outcome: options.outcome })
}

const textsOf = (result: ReturnType<typeof shown>) => Object.fromEntries(result.totals.map((total) => [total.key, total.text]))

describe('Stats page states (D-128, D-134)', () => {
  it('unreadable: sessions that can\'t be read give no numbers and no filter', () => {
    const result = view({ sessions: null })

    // The words are the line's, in src/shell/troubleLine.ts (R4).
    expect(result).toEqual({ state: 'unreadable' })
  })

  it('a tag’s page keeps to its tag when no list of tags was ever read (R4: H2)', () => {
    const sessions = [on(TODAY, minutes(25)), on(TODAY, minutes(40), { hour: 17, tagId: AZ_104.id })]
    const unread = { sessions, filter: azFilter, tags: null, lastReadTags: null }
    expect(textsOf(shown(unread)).today).toBe('40m')
    expect(textsOf(shown({ ...unread, lastReadTags: [AZ_104] })).today).toBe('40m')
  })

  it('empty: no sessions at all shows every number at zero, "—" for the rate, and the line under the title', () => {
    const result = shown({ sessions: [] })

    expect(result.state).toBe('empty')
    expect(result.message).toBe('Your stats fill in as you finish focus sessions of 15 minutes or more.')
    expect(textsOf(result)).toEqual({ today: '0m', week: '0m', month: '0m', year: '0m', allTime: '0m' })
    expect(result.chart.days.map((day) => [day.text, day.ratio])).toEqual(Array.from({ length: 7 }, () => ['0m', 0]))
    expect(result.chart.totalText).toBe('0m total')
    expect(result.streak).toMatchObject({ days: 0, state: 'none', text: '0 days', atRiskLine: null })
    expect(result.longestStreak.text).toBe('0 days')
    expect(result.completionRate).toEqual({ label: 'Completion rate', text: '—', spoken: 'no sessions yet' })
    expect(result.countedSessions).toEqual({ label: 'Counted sessions', text: '0', spoken: '0' })
  })

  it('empty whatever the filter: with no sessions at all, a chosen tag is still the empty state', () => {
    expect(shown({ sessions: [], filter: azFilter }).state).toBe('empty')
  })

  it('ready: with sessions, even when the filter keeps none of them, the page shows zeros without the empty line', () => {
    const result = shown({ sessions: [on(TODAY, minutes(25))], filter: azFilter })

    expect(result.state).toBe('ready')
    expect(result.message).toBeNull()
    expect(textsOf(result).today).toBe('0m')
    expect(result.completionRate.text).toBe('—')
  })
})

describe('the sessions of one tag (D-125)', () => {
  it('applies to every number on the page, the streak and the completion rate included (D-125)', () => {
    const sessions = [
      on('2026-12-17', minutes(30), { tagId: AZ_104.id }),
      on('2026-12-18', minutes(30), { tagId: AZ_104.id, outcome: 'stopped_early' }),
      on(TODAY, minutes(40), { tagId: WRITING.id }),
      on(TODAY, minutes(20), { hour: 16 }),
    ]

    const all = shown({ sessions })
    expect(textsOf(all)).toEqual({ today: '1h', week: '2h', month: '2h', year: '2h', allTime: '2h' })
    expect(all.streak).toMatchObject({ days: 3, state: 'going' })
    expect(all.completionRate.text).toBe('75%')
    expect(all.countedSessions.text).toBe('4')

    const az = shown({ sessions, filter: azFilter })
    expect(textsOf(az)).toEqual({ today: '0m', week: '1h', month: '1h', year: '1h', allTime: '1h' })
    expect(az.streak).toMatchObject({ days: 2, state: 'at_risk' })
    expect(az.completionRate.text).toBe('50%')
    expect(az.countedSessions.text).toBe('2')
    expect(az.chart.days.map((day) => day.text)).toEqual(['0m', '0m', '0m', '0m', '30m', '30m', '0m'])

    const none = shown({ sessions, filter: NO_TAG })
    expect(textsOf(none).allTime).toBe('20m')
    expect(none.countedSessions.text).toBe('1')
  })
})

describe('the totals row (spec 5, D-127)', () => {
  it('shows Today, This week, This month, This year and All time, each with its spoken form', () => {
    const sessions = [
      on(TODAY, minutes(75)),
      on('2026-12-13', minutes(60)), // Sunday: this week
      on('2026-12-12', minutes(30)), // Saturday: last week, this month
      on('2026-11-30', minutes(45)), // last month, this year
      on('2025-12-31', minutes(100 * 60 + 15 - 210)), // last year: all time reaches 100 hours
    ]

    const result = shown({ sessions })
    expect(result.totals).toEqual([
      { key: 'today', label: 'Today', text: '1h 15m', spoken: '1 hour 15 minutes' },
      { key: 'week', label: 'This week', text: '2h 15m', spoken: '2 hours 15 minutes' },
      { key: 'month', label: 'This month', text: '2h 45m', spoken: '2 hours 45 minutes' },
      { key: 'year', label: 'This year', text: '3h 30m', spoken: '3 hours 30 minutes' },
      { key: 'allTime', label: 'All time', text: '100h', spoken: '100 hours' },
    ])
  })

  it('counts overlapping time once, between sessions on the same date (D-127)', () => {
    // 15:00–15:25 and 15:10–15:40 cover 40 minutes.
    const sessions = [on(TODAY, minutes(25)), sessionOn(TODAY, { focusedSeconds: minutes(30), start: `${TODAY}T15:10:00.000Z` })]

    const result = shown({ sessions })
    expect(textsOf(result).today).toBe('40m')
    expect(result.chart.days[6].text).toBe('40m')
    // Counts ignore overlap.
    expect(result.countedSessions.text).toBe('2')
  })
})

describe('Last 7 days (D-34, D-128)', () => {
  it('shows the seven dates ending today, oldest first, today last, days with no focus included', () => {
    const result = shown({ sessions: [on('2026-12-15', minutes(30)), on(TODAY, minutes(45))] })

    expect(result.chart.days.map((day) => [day.date, day.label, day.spokenLabel, day.text, day.spoken, day.isToday])).toEqual([
      ['2026-12-13', 'Sun', 'Sunday', '0m', '0 minutes', false],
      ['2026-12-14', 'Mon', 'Monday', '0m', '0 minutes', false],
      ['2026-12-15', 'Tue', 'Tuesday', '30m', '30 minutes', false],
      ['2026-12-16', 'Wed', 'Wednesday', '0m', '0 minutes', false],
      ['2026-12-17', 'Thu', 'Thursday', '0m', '0 minutes', false],
      ['2026-12-18', 'Fri', 'Friday', '0m', '0 minutes', false],
      ['2026-12-19', 'Today', 'Today', '45m', '45 minutes', true],
    ])
    expect(result.chart.totalText).toBe('1h 15m total')
    expect(result.chart.totalSpoken).toBe('1 hour 15 minutes total')
  })

  it("names the weekdays from today's: on a Wednesday the chart runs Thu … Tue, then Today", () => {
    const result = shown({ sessions: [], today: '2026-12-16' })

    expect(result.chart.days.map((day) => day.label)).toEqual(['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Today'])
  })

  it('leaves out days before the seven: last Saturday is in neither the chart nor its total', () => {
    const result = shown({ sessions: [on('2026-12-12', minutes(50))] })

    expect(result.chart.days.every((day) => day.ratio === 0)).toBe(true)
    expect(result.chart.totalText).toBe('0m total')
  })

  it('scales the bars to one hour while no day reaches it, so a quiet week keeps short bars', () => {
    expect(CHART_FLOOR_SECONDS).toBe(3600)
    const result = shown({ sessions: [on('2026-12-17', minutes(15)), on(TODAY, minutes(30))] })

    expect(result.chart.days.map((day) => day.ratio)).toEqual([0, 0, 0, 0, 0.25, 0, 0.5])
  })

  it("scales the bars to the week's busiest day once one passes an hour", () => {
    const result = shown({ sessions: [on('2026-12-14', minutes(120)), on('2026-12-17', minutes(60)), on(TODAY, minutes(30))] })

    expect(result.chart.days.map((day) => day.ratio)).toEqual([0, 1, 0, 0, 0.5, 0, 0.25])
  })

  it('a bar is never taller than 1: exactly an hour is full height', () => {
    const result = shown({ sessions: [on(TODAY, minutes(60))] })

    expect(result.chart.days[6].ratio).toBe(1)
  })
})

describe('streaks (spec 4, D-127, D-131)', () => {
  it('going: the number, no at-risk line, and the spoken text without one', () => {
    const result = shown({ sessions: [on('2026-12-17', minutes(25)), on('2026-12-18', minutes(25)), on(TODAY, minutes(25))] })

    expect(result.streak).toEqual({ days: 3, state: 'going', text: '3 days', atRiskLine: null, spoken: 'Current streak, 3 days' })
  })

  it('at risk (the last streak day was yesterday): the line under the streak, and screen readers hear it with the number', () => {
    const sessions = Array.from({ length: 11 }, (_, index) => on(`2026-12-${String(8 + index).padStart(2, '0')}`, minutes(25)))

    const result = shown({ sessions })
    expect(result.streak).toEqual({
      days: 11,
      state: 'at_risk',
      text: '11 days',
      atRiskLine: 'Focus today to keep it going.',
      spoken: 'Current streak, 11 days, at risk. Focus today to keep it going.',
    })
  })

  it('none (two or more days ago): "0 days" and no at-risk line', () => {
    const result = shown({ sessions: [on('2026-12-17', minutes(25))] })

    expect(result.streak).toEqual({ days: 0, state: 'none', text: '0 days', atRiskLine: null, spoken: 'Current streak, 0 days' })
    expect(result.longestStreak).toEqual({ label: 'Longest streak', text: '1 day', spoken: '1 day' })
  })

  it('says "1 day", not "1 days"', () => {
    expect(daysText(1)).toBe('1 day')
    expect(daysText(0)).toBe('0 days')
    expect(daysText(12)).toBe('12 days')
    expect(shown({ sessions: [on(TODAY, minutes(25))] }).streak.text).toBe('1 day')
  })

  it('the longest streak is all time and never shorter than the current one', () => {
    const sessions = [
      ...['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'].map((date) => on(date, minutes(25))),
      on('2026-12-18', minutes(25)),
      on(TODAY, minutes(25)),
    ]

    const result = shown({ sessions })
    expect(result.streak.days).toBe(2)
    expect(result.longestStreak.text).toBe('4 days')
  })
})

describe('completion rate and counted sessions (D-127)', () => {
  it('rounds down to a whole percent: 21 of 25 completed is 84%', () => {
    const sessions = Array.from({ length: 25 }, (_, index) => on(TODAY, minutes(15), { hour: index % 24, outcome: index < 21 ? 'completed' : 'auto_ended' }))
    // Two sessions share each of the first hours; they overlap, which changes neither number.
    const result = shown({ sessions })

    expect(result.completionRate).toEqual({ label: 'Completion rate', text: '84%', spoken: '84%' })
    expect(result.countedSessions).toEqual({ label: 'Counted sessions', text: '25', spoken: '25' })
  })

  it('199 of 200 is 99%, not 100%', () => {
    const sessions = Array.from({ length: 200 }, (_, index) =>
      on(`2026-${String(1 + Math.floor(index / 28)).padStart(2, '0')}-${String(1 + (index % 28)).padStart(2, '0')}`, minutes(25), { outcome: index === 0 ? 'stopped_early' : 'completed' }),
    )

    expect(shown({ sessions }).completionRate.text).toBe('99%')
  })
})

describe('the words (D-69)', () => {
  it('keeps every word the page shows in STATS_WORDS', () => {
    expect(STATS_WORDS).toMatchObject({
      title: 'History',
      empty: 'Your stats fill in as you finish focus sessions of 15 minutes or more.',
      keepItGoing: 'Focus today to keep it going.',
      lastSevenDays: 'Last 7 days',
    })
    expect(STATS_WORDS.shortDays).toHaveLength(7)
    expect(STATS_WORDS.days).toHaveLength(7)
  })

  it('the totals and the streak list use its labels', () => {
    const result = shown({ sessions: [on(TODAY, minutes(25))] })

    expect(result.totals.map((total) => total.label)).toEqual([STATS_WORDS.today, STATS_WORDS.thisWeek, STATS_WORDS.thisMonth, STATS_WORDS.thisYear, STATS_WORDS.allTime])
    expect([result.longestStreak.label, result.completionRate.label, result.countedSessions.label]).toEqual([
      STATS_WORDS.longestStreak,
      STATS_WORDS.completionRate,
      STATS_WORDS.countedSessions,
    ])
  })
})

describe('the page’s state from the session log (D-134, slice 14b note)', () => {
  const SESSION = on('2026-12-18', 25 * 60)
  /** Loading (only the title), or the view's state. */
  function stateOf(log: StatsLog): string {
    return statsPageLoading(log) ? 'loading' : view({ sessions: log.sessions }).state
  }

  it('loading, only the title: while the database opens, and once it is open while the first read is under way', () => {
    expect(stateOf({ status: 'opening', sessions: null, sessionsPending: true })).toBe('loading')
    expect(stateOf({ status: 'ready', sessions: null, sessionsPending: true })).toBe('loading')
  })

  it('unreadable, the notice: once the first read failed, the tab stepped aside, or the database didn’t open', () => {
    expect(stateOf({ status: 'ready', sessions: null, sessionsPending: false })).toBe('unreadable')
    expect(stateOf({ status: 'stepped_aside', sessions: null, sessionsPending: false })).toBe('unreadable')
    expect(stateOf({ status: 'closed_by_browser', sessions: null, sessionsPending: false })).toBe('unreadable')
    expect(stateOf({ status: 'unavailable', sessions: null, sessionsPending: false })).toBe('unreadable')
    // As the Tags page: an upgrade waiting for an older tab says so rather than wait in silence.
    expect(stateOf({ status: 'upgrade_blocked', sessions: null, sessionsPending: true })).toBe('unreadable')
  })

  it('empty with no sessions, ready with some', () => {
    expect(stateOf({ status: 'ready', sessions: [], sessionsPending: false })).toBe('empty')
    expect(stateOf({ status: 'ready', sessions: [SESSION], sessionsPending: false })).toBe('ready')
  })

  it('never loading once a list is read, whatever the status says', () => {
    expect(statsPageLoading({ status: 'ready', sessions: [SESSION], sessionsPending: true })).toBe(false)
    expect(statsPageLoading({ status: 'opening', sessions: [], sessionsPending: true })).toBe(false)
  })
})
