import { describe, expect, it } from 'vitest'
import { minutes, sessionOn } from '../testing/sessions.ts'
import { tagId } from '../testing/tags.ts'
import { completion } from './completion.ts'
import { dayTotals, lastSevenDays, periodTotals } from './dayTotals.ts'
import { ALL_TAGS, filterSessions, resolveTagFilter, type TagFilter } from './filter.ts'
import { heatMapGrid } from './heatMap.ts'
import { streaks } from './streaks.ts'

const STUDY = tagId(1)
const WRITING = tagId(2)
/** A deleted tag: its sessions keep its ID (D-102). */
const DELETED = tagId(3)
/** An ID that names no tag this device knows (from another device before sync, say). */
const UNKNOWN = tagId(99)
const IN_USE: ReadonlySet<string> = new Set([STUDY, WRITING])

const TODAY = '2026-12-19'

const untagged = sessionOn('2026-12-19', { tagId: null })
const study = sessionOn('2026-12-19', { tagId: STUDY })
const writing = sessionOn('2026-12-18', { tagId: WRITING })
const deleted = sessionOn('2026-12-17', { tagId: DELETED })
const unknown = sessionOn('2026-12-16', { tagId: UNKNOWN })
const ALL = [untagged, study, writing, deleted, unknown]

const filtered = (filter: TagFilter) => filterSessions(ALL, filter, IN_USE)

describe('tag filter (spec 5, D-125)', () => {
  it('All tags keeps every session', () => {
    expect(filtered(ALL_TAGS)).toEqual(ALL)
  })

  it('one tag keeps only the sessions saved with exactly that tag ID', () => {
    expect(filtered({ kind: 'tag', tagId: STUDY })).toEqual([study])
    expect(filtered({ kind: 'tag', tagId: WRITING })).toEqual([writing])
  })

  it('No tag keeps sessions with no tag, a deleted tag or an unknown tag ID (D-102)', () => {
    expect(filtered({ kind: 'none' })).toEqual([untagged, deleted, unknown])
  })

  it('a tag and No tag split the sessions with nothing left over and nothing counted twice', () => {
    const parts = [STUDY, WRITING].map((id) => filtered({ kind: 'tag', tagId: id })).concat([filtered({ kind: 'none' })])
    expect(parts.flat().toSorted((a, b) => a.id.localeCompare(b.id))).toEqual(ALL.toSorted((a, b) => a.id.localeCompare(b.id)))
  })

  it('a chosen tag that is no longer in use goes back to All tags; other filters stay as they are', () => {
    expect(resolveTagFilter({ kind: 'tag', tagId: DELETED }, IN_USE)).toEqual(ALL_TAGS)
    expect(resolveTagFilter({ kind: 'tag', tagId: UNKNOWN }, IN_USE)).toEqual(ALL_TAGS)
    expect(resolveTagFilter({ kind: 'tag', tagId: STUDY }, IN_USE)).toEqual({ kind: 'tag', tagId: STUDY })
    expect(resolveTagFilter({ kind: 'none' }, IN_USE)).toEqual({ kind: 'none' })
    expect(resolveTagFilter(ALL_TAGS, IN_USE)).toEqual(ALL_TAGS)
    // Deleting STUDY, here or in another tab, sends its filter back to All tags.
    expect(resolveTagFilter({ kind: 'tag', tagId: STUDY }, new Set([WRITING]))).toEqual(ALL_TAGS)
  })

  it('every stat follows it: totals, Last 7 days, heat map, streaks, completion rate and counted sessions', () => {
    const sessions = [
      sessionOn('2026-12-17', { tagId: STUDY, focusedSeconds: minutes(50) }),
      sessionOn('2026-12-18', { tagId: STUDY, focusedSeconds: minutes(50), outcome: 'stopped_early' }),
      sessionOn('2026-12-19', { tagId: STUDY, focusedSeconds: minutes(50) }),
      sessionOn('2026-12-19', { tagId: WRITING, focusedSeconds: minutes(25) }),
      sessionOn('2026-12-15', { tagId: null, focusedSeconds: minutes(30) }),
    ]
    const studyOnly = filterSessions(sessions, { kind: 'tag', tagId: STUDY }, IN_USE)
    const noTag = filterSessions(sessions, { kind: 'none' }, IN_USE)

    const totals = dayTotals(studyOnly)
    expect(periodTotals(totals, TODAY)).toEqual({ today: minutes(50), week: minutes(150), month: minutes(150), year: minutes(150), allTime: minutes(150) })
    expect(lastSevenDays(totals, TODAY).map((day) => day.seconds / 60)).toEqual([0, 0, 0, 0, 50, 50, 50])
    expect(heatMapGrid(2026, totals, TODAY).weeks.flat().filter((cell) => cell.kind === 'day' && cell.level > 0)).toHaveLength(3)
    expect(streaks(studyOnly.map((session) => session.localDate), TODAY)).toEqual({ current: { days: 3, state: 'going' }, longest: 3 })
    expect(completion(studyOnly)).toEqual({ counted: 3, ratePercent: 66 })

    // With No tag, only December 15 is a streak day: the streak is over.
    expect(streaks(noTag.map((session) => session.localDate), TODAY)).toEqual({ current: { days: 0, state: 'none' }, longest: 1 })
    expect(periodTotals(dayTotals(noTag), TODAY).week).toBe(minutes(30))
  })
})
