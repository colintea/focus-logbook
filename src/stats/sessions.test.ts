import { afterEach, describe, expect, it, vi } from 'vitest'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { completion } from './completion.ts'
import { dayTotals, lastSevenDays, periodTotals } from './dayTotals.ts'
import { heatMapGrid } from './heatMap.ts'
import { leftOutWarning, usableSessions } from './sessions.ts'
import { streaks } from './streaks.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

const TODAY = '2026-12-19'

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

    const { sessions } = usableSessions([{ ...good, note: 'extra' }])

    expect(sessions).toEqual([good])
    expect(Object.keys(sessions[0])).not.toContain('note')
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
    expect(completion(sessions)).toEqual({ counted: 1, ratePercent: 100 })
    expect(streaks(sessions.map((session) => session.localDate), TODAY)).toEqual({ current: { days: 1, state: 'going' }, longest: 1 })
    const cell = heatMapGrid(2026, totals, TODAY).weeks.flat().find((day) => day.date === TODAY)
    expect(cell).toMatchObject({ kind: 'day', minutes: 25, level: 1 })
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