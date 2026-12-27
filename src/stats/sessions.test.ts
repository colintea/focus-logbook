import { afterEach, describe, expect, it, vi } from 'vitest'
import { asVersion5Session, minutes, sessionOn } from '../testing/sessions.ts'
import { AZ_104 } from '../testing/tags.ts'
import type { SessionRecord } from '../timer/session.ts'
import { dayTotals, lastSevenDays, periodTotals } from './dayTotals.ts'
import { type HistoryNumbers, historyHalf, historyNumbers } from './history.ts'
import { leftOutWarning, usableSessions } from './sessions.ts'
import { streaks } from './streaks.ts'
import { sessionsWithTag, tagNumbers } from './tagPage.ts'
import { timerNumbers } from './timerNumbers.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

const TODAY = '2026-12-19'

/** The numbers, which are only missing with no sessions at all. */
function shown(numbers: HistoryNumbers | null): HistoryNumbers {
  if (numbers === null) {
    throw new Error('Expected a session.')
  }
  return numbers
}

describe('stored sessions (spec 9, D-127)', () => {
  it('keeps the records that pass the session checks and names the check each other one failed', () => {
    const good = sessionOn(TODAY)
    const records: unknown[] = [
      good,
      'not a record',
      { ...sessionOn(TODAY), id: 'not-a-uuid' },
      { ...sessionOn(TODAY), focusedSeconds: minutes(14, 59), stretches: [{ start: good.startedAt, end: '2026-12-19T15:14:59.000Z' }] },
      { ...sessionOn(TODAY), localDate: '2026-02-30' },
      { ...sessionOn(TODAY), focusedSeconds: minutes(26) },
    ]

    const { sessions, failedChecks } = usableSessions(records)

    expect(sessions).toEqual([good])
    expect(failedChecks).toEqual(['fields', 'id', 'focused_time', 'local_date', 'stretch_sum'])
  })

  it('returns check names only, never a record, and logs nothing', () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => {}))
    const bad = { ...sessionOn(TODAY), outcome: 'abandoned', tagId: 'secret-tag' }

    const result = usableSessions([bad])

    expect(result.sessions).toEqual([])
    expect(result.failedChecks).toEqual(['tag_id'])
    expect(JSON.stringify(result)).not.toContain(bad.id)
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled()
    }
  })

  it('rebuilds each usable record from its checked fields, dropping anything extra', () => {
    const good = sessionOn(TODAY)

    const { sessions } = usableSessions([{ ...good, extra: 'not part of the format' }])

    expect(sessions).toEqual([good])
    expect(Object.keys(sessions[0])).not.toContain('extra')
  })

  it('leaves a session that fails a check out of every stat', () => {
    const good = sessionOn(TODAY, { outcome: 'completed' })
    // Same day and outcome, but its stretches don't add up to its focused time.
    const broken = { ...sessionOn(TODAY, { outcome: 'stopped_early', focusedSeconds: minutes(50) }), focusedSeconds: minutes(40) }
    // Valid apart from its date, which makes it the only session yesterday.
    const badDate = { ...sessionOn('2026-12-18', { outcome: 'stopped_early' }), localDate: '2026-13-18' }

    const { sessions } = usableSessions([good, broken, badDate])
    const totals = dayTotals(sessions)

    expect(periodTotals(totals, TODAY)).toEqual({ today: minutes(25), week: minutes(25), month: minutes(25), year: minutes(25), allTime: minutes(25) })
    expect(lastSevenDays(totals, TODAY).map((day) => day.seconds)).toEqual([0, 0, 0, 0, 0, 0, minutes(25)])
    expect(streaks(sessions.map((session) => session.localDate), TODAY)).toEqual({ current: { days: 1, state: 'going' }, longest: 1 })
    const numbers = shown(historyNumbers(sessions, TODAY))
    expect(numbers.sessionsIn).toEqual(new Map([[2026, 1]]))
    const cells = historyHalf(numbers, TODAY, 0).rows.flat()
    expect(cells.find((day) => day.date === TODAY)).toMatchObject({ level: 1, tooltip: 'Dec 19, 25m' })
    expect(cells.find((day) => day.date === '2026-12-18')).toMatchObject({ level: 0 })
  })
})

describe('deleted sessions (S5, D-148)', () => {
  const spyOnConsole = () => (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => {}))

  it('are left out without a failed check, so nothing is warned about', () => {
    const spies = spyOnConsole()
    const kept = sessionOn(TODAY)

    const result = usableSessions([sessionOn(TODAY, { deleted: true }), kept, sessionOn('2026-12-18', { deleted: true })])

    expect(result).toEqual({ sessions: [kept], failedChecks: [] })
    expect(leftOutWarning(result.failedChecks)).toBeNull()
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled()
    }
  })

  it('one that also fails a check is reported like any other broken record', () => {
    expect(usableSessions([{ ...sessionOn(TODAY, { deleted: true }), outcome: 'abandoned' }])).toEqual({ sessions: [], failedChecks: ['outcome'] })
  })

  it('a session from before version 6, with no deleted flag, counts', () => {
    expect(usableSessions([asVersion5Session(sessionOn(TODAY))]).sessions).toHaveLength(1)
  })

  it('count in no number: every one beside the timer, on History, in its grid and on the tag’s page is as if the session were not there', () => {
    // Three days in a row, the middle one with a single session, which is deleted.
    const first = sessionOn('2026-12-17', { tagId: AZ_104.id })
    const middle = sessionOn('2026-12-18', { tagId: AZ_104.id, outcome: 'stopped_early', focusedSeconds: minutes(40) })
    const last = sessionOn(TODAY, { tagId: AZ_104.id })
    const more = sessionOn(TODAY, { start: `${TODAY}T18:00:00.000Z`, outcome: 'stopped_early', focusedSeconds: minutes(20) })

    /** Everything that shows a number, from the records as stored. */
    const numbers = (records: readonly SessionRecord[]) => {
      const { sessions } = usableSessions(records)
      const history = shown(historyNumbers(sessions, TODAY))
      return {
        timer: timerNumbers(sessions, TODAY),
        history,
        half: historyHalf(history, TODAY, 0),
        tag: tagNumbers(sessionsWithTag(sessions, AZ_104.id), TODAY),
      }
    }

    const withDeleted = numbers([first, { ...middle, deleted: true }, last, { ...more, deleted: true }])
    expect(withDeleted).toEqual(numbers([first, last]))
    // The deleted session was the only one of its day: the streak is broken there.
    expect(withDeleted.timer).toEqual({ todaySeconds: minutes(25), todaySessions: 1, weekSeconds: minutes(50), streak: { days: 1, state: 'going' } })
    expect(withDeleted.history).toMatchObject({ streak: { days: 1 }, longest: 1, sessionsIn: new Map([[2026, 2]]) })
    expect(withDeleted.tag).toMatchObject({ streak: { days: 1 }, weekSeconds: minutes(50), allSeconds: minutes(50) })

    // Undo: with the flag back to false, everything is as it was.
    const undone = numbers([first, { ...middle, deleted: false }, last, more])
    expect(undone).toEqual(numbers([first, middle, last, more]))
    expect(undone.timer).toEqual({ todaySeconds: minutes(45), todaySessions: 2, weekSeconds: minutes(110), streak: { days: 3, state: 'going' } })
    expect(undone.history).toMatchObject({ streak: { days: 3 }, longest: 3, sessionsIn: new Map([[2026, 4]]) })
    expect(undone.tag).toMatchObject({ streak: { days: 3 }, weekSeconds: minutes(90), allSeconds: minutes(90) })
  })
})

describe('the warning for records left out (D-135)', () => {
  it('says nothing when none was', () => {
    expect(leftOutWarning([])).toBeNull()
  })

  it.each([
    [['stretch_sum'], '1 saved session was left out of the stats: it failed the "stretch_sum" check.'],
    [['timestamps', 'stretch_sum'], '2 saved sessions were left out of the stats: they failed the "stretch_sum" and "timestamps" checks.'],
    [['id', 'id', 'id'], '3 saved sessions were left out of the stats: they failed the "id" check.'],
    [['timestamps', 'fields', 'id', 'fields'], '4 saved sessions were left out of the stats: they failed the "fields", "id" and "timestamps" checks.'],
  ] as const)('%j → %s', (checks, warning) => {
    expect(leftOutWarning(checks)).toBe(warning)
  })

  it('is the same for the same failures in any order, so a later read with them is recognised', () => {
    expect(leftOutWarning(['timestamps', 'stretch_sum', 'timestamps'])).toBe(leftOutWarning(['stretch_sum', 'timestamps', 'timestamps']))
  })
})