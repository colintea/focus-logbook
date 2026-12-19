import { describe, expect, it } from 'vitest'
import { asVersion1, asVersion2, DEEP_WORK, DEEP_WORK_LENGTHS, ONLY_POMODORO, POMODORO_AND_DEEP_WORK, POMODORO_PRESET } from '../testing/presets.ts'
import { AZ_104, READING_DELETED, WRITING } from '../testing/tags.ts'
import { POMODORO, POMODORO_ID } from './defaults.ts'
import type { Preset } from './presets.ts'
import type { Tag } from './tags.ts'
import {
  CLOCK_ALLOWANCE_MS,
  checkSavedTimer,
  restoreTimer,
  SAVED_TIMER_VERSION,
  type SavedState,
  type SavedTimer,
  type SavedTimerCheck,
  toSavedTimer,
} from './savedTimer.ts'
import {
  advanceTimer,
  createTimerState,
  pauseTimer,
  resumeTimer,
  setPlannedMinutes,
  setTag,
  skipBreak,
  startTimer,
  type Step,
  stopFocus,
  type TimerContext,
  type TimerState,
  viewTimer,
} from './timer.ts'

const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const TORONTO = 'America/Toronto'

/** A time in Toronto in December 2026 (UTC-5), e.g. toronto('2026-12-10', '09:00'). */
const toronto = (date: string, time: string): number => Date.parse(`${date}T${time}:00-05:00`)

const iso = (instant: number): string => new Date(instant).toISOString()

let sessionIds = 0

function ctx(now: number, timeZone = TORONTO): TimerContext {
  return { now, timeZone, newId: () => `session-${++sessionIds}` }
}

/** The state after an action that must be applied. */
function ok(step: Step): TimerState {
  expect(step.error).toBeNull()
  return step.state
}

/** What a saved record holds of a timer state: all of it but the presets list, which has a store of its own (D-93). */
function savedPart({ presets: _presets, ...state }: TimerState): SavedState {
  return state
}

/** The record checked at `now` must pass; returns what it holds. */
function passes(record: unknown, now: number) {
  const result = checkSavedTimer(record, now)
  if (!result.ok) {
    throw new Error(`Expected the record to pass, but it failed "${result.check}".`)
  }
  return result.value
}

const AT_9 = toronto('2026-12-10', '09:00')

/** The tags in use in these tests. */
const TAGS = [AZ_104, WRITING]

/** `state` with AZ-104 study chosen, at `now`. */
function tagged(state: TimerState, now: number): TimerState {
  return ok(setTag(state, AZ_104.id, TAGS, ctx(now)))
}

/** Focus started at 09:00, paused 09:10, resumed 09:15, paused 09:20: two stretches, 15 minutes focused. */
function pausedFocus(): TimerState {
  let state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9)))
  state = ok(pauseTimer(state, ctx(AT_9 + 10 * MINUTE)))
  state = ok(resumeTimer(state, ctx(AT_9 + 15 * MINUTE)))
  return ok(pauseTimer(state, ctx(AT_9 + 20 * MINUTE)))
}

/** Two counted sessions today (09:00 and 09:30, each 25 minutes), and the second break skipped: focus idle, 2 dots. */
function twoDotsReady(): TimerState {
  let state = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9)))
  state = ok(skipBreak(stopFocus(state, ctx(AT_9 + 25 * MINUTE)).state, ctx(AT_9 + 26 * MINUTE)))
  state = ok(startTimer(state, ctx(AT_9 + 30 * MINUTE)))
  const ended = stopFocus(state, ctx(AT_9 + 55 * MINUTE))
  return ok(skipBreak(ended.state, ctx(AT_9 + 56 * MINUTE)))
}

describe('toSavedTimer: the record saved at each step (D-86, D-87)', () => {
  it('holds a format version, the timer state with UTC times, and when it was saved', () => {
    const saved = toSavedTimer(pausedFocus(), AT_9 + 20 * MINUTE)

    expect(saved).toEqual({
      version: 3,
      savedAt: '2026-12-10T14:20:00.000Z',
      state: {
        presetId: POMODORO_ID,
        preset: { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakAfter: 4 },
        tagId: null,
        timer: {
          mode: 'focus',
          countdown: {
            status: 'paused',
            plannedMinutes: 25,
            startedAt: '2026-12-10T14:00:00.000Z',
            stretches: [
              { start: '2026-12-10T14:00:00.000Z', end: '2026-12-10T14:10:00.000Z' },
              { start: '2026-12-10T14:15:00.000Z', end: '2026-12-10T14:20:00.000Z' },
            ],
            pausedAt: '2026-12-10T14:20:00.000Z',
          },
          timeZone: TORONTO,
        },
        cycle: { localDate: null, count: 0 },
      },
    } satisfies SavedTimer)
    expect(SAVED_TIMER_VERSION).toBe(3)
  })

  it('keeps the chosen tag with the timer as a whole, during a break too; the focus run has no tag of its own (D-104)', () => {
    const focus = tagged(pausedFocus(), AT_9 + 20 * MINUTE)
    expect(toSavedTimer(focus, AT_9 + 20 * MINUTE).state).toMatchObject({ tagId: AZ_104.id, timer: { mode: 'focus' } })
    expect(toSavedTimer(focus, AT_9 + 20 * MINUTE).state.timer).not.toHaveProperty('tagId')

    const offered = stopFocus(focus, ctx(AT_9 + 20 * MINUTE)).state
    expect(offered.timer.mode).toBe('short_break')
    expect(toSavedTimer(offered, AT_9 + 20 * MINUTE).state).toMatchObject({ tagId: AZ_104.id, timer: { mode: 'short_break' } })
  })

  it('rounds the save time down to the second, like every stored time, so the record passes its own checks', () => {
    const state = pausedFocus()
    const saved = toSavedTimer(state, AT_9 + 20 * MINUTE + 999)

    expect(saved.savedAt).toBe('2026-12-10T14:20:00.000Z')
    expect(passes(structuredClone(saved), AT_9 + 20 * MINUTE + 999)).toEqual({ savedAt: AT_9 + 20 * MINUTE, state: savedPart(state) })
  })

  /** Timer states worth saving, each at the time it was reached. */
  const STATES: readonly [string, () => { state: TimerState; at: number }][] = [
    ['a fresh focus timer', () => ({ state: createTimerState(ONLY_POMODORO), at: AT_9 })],
    ['a running focus session', () => ({ state: ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9))), at: AT_9 })],
    ['a paused focus session with two stretches', () => ({ state: pausedFocus(), at: AT_9 + 20 * MINUTE })],
    ['a break on offer', () => {
      const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9)))
      return { state: stopFocus(running, ctx(AT_9 + 20 * MINUTE)).state, at: AT_9 + 20 * MINUTE }
    }],
    ['a running break', () => {
      const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9)))
      const offered = stopFocus(running, ctx(AT_9 + 20 * MINUTE)).state
      return { state: ok(startTimer(offered, ctx(AT_9 + 21 * MINUTE))), at: AT_9 + 21 * MINUTE }
    }],
    ['a paused break', () => {
      const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9)))
      const offered = stopFocus(running, ctx(AT_9 + 20 * MINUTE)).state
      const breakRunning = ok(startTimer(offered, ctx(AT_9 + 21 * MINUTE)))
      return { state: ok(pauseTimer(breakRunning, ctx(AT_9 + 23 * MINUTE))), at: AT_9 + 23 * MINUTE }
    }],
    ['a focus timer with two dots filled', () => ({ state: twoDotsReady(), at: AT_9 + 56 * MINUTE })],
    ['a paused focus session with a tag chosen', () => ({ state: tagged(pausedFocus(), AT_9 + 20 * MINUTE), at: AT_9 + 20 * MINUTE })],
    ['a break on offer with a tag chosen for the next session', () => {
      const running = ok(startTimer(tagged(createTimerState(ONLY_POMODORO), AT_9), ctx(AT_9)))
      return { state: stopFocus(running, ctx(AT_9 + 20 * MINUTE)).state, at: AT_9 + 20 * MINUTE }
    }],
  ]

  it.each(STATES)('round-trips %s through the checks, unchanged, after IndexedDB copies it', (_name, make) => {
    const { state, at } = make()
    const stored = structuredClone(toSavedTimer(state, at))

    expect(passes(stored, at)).toEqual({ savedAt: at, state: savedPart(state) })
  })

  /** What a version 1 or 2 record could keep of the chosen tag: the focus run's; a break had nowhere to keep one (D-104). */
  const runTag = (state: TimerState): string | null => (state.timer.mode === 'focus' ? state.tagId : null)

  it.each(STATES)('reads %s from a version 2 record (slices 8a and 8b), the tag from its focus run, everything else the same (D-104)', (_name, make) => {
    const { state, at } = make()
    const stored = structuredClone(asVersion2(toSavedTimer(state, at)))

    expect(stored).toMatchObject({ version: 2 })
    expect(stored).not.toHaveProperty('state.tagId')
    expect(passes(stored, at)).toEqual({ savedAt: at, state: { ...savedPart(state), tagId: runTag(state) } })
  })

  it.each(STATES)('reads %s from a version 1 record (slice 7b) as Pomodoro, the tag as in version 2, everything else the same (D-93)', (_name, make) => {
    const { state, at } = make()
    const stored = structuredClone(asVersion1(toSavedTimer(state, at)))

    expect(stored).toMatchObject({ version: 1 })
    expect(stored).not.toHaveProperty('state.presetId')
    expect(passes(stored, at)).toEqual({ savedAt: at, state: { ...savedPart(state), presetId: POMODORO_ID, tagId: runTag(state) } })
  })

  it('a version 2 focus run with a tag: read as the chosen tag, and saved again at the state level as version 3', () => {
    const state = tagged(pausedFocus(), AT_9 + 20 * MINUTE)
    const v2 = asVersion2(toSavedTimer(state, AT_9 + 20 * MINUTE))
    expect(v2).toMatchObject({ state: { timer: { mode: 'focus', tagId: AZ_104.id } } })

    const read = passes(structuredClone(v2), READ_AT_LATER)
    expect(read.state.tagId).toBe(AZ_104.id)
    expect(toSavedTimer(read.state, READ_AT_LATER)).toMatchObject({ version: 3, state: { tagId: AZ_104.id } })
  })

  it('names the selected preset: another preset is saved by its ID, with its lengths', () => {
    const state = ok(startTimer(createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id), ctx(AT_9)))
    const saved = toSavedTimer(state, AT_9)

    expect(saved.state).toMatchObject({ presetId: DEEP_WORK.id, preset: DEEP_WORK_LENGTHS })
    expect(passes(structuredClone(saved), AT_9).state).toEqual(savedPart(state))
  })
})

/** A time after every record in these tests was saved. */
const READ_AT_LATER = AT_9 + 30 * MINUTE

/** The record's fields, loosely typed, so a test can break any of them. */
interface LooseRecord {
  [field: string]: unknown
  state: {
    [field: string]: unknown
    presetId: unknown
    tagId: unknown
    preset: Record<string, unknown>
    timer: {
      [field: string]: unknown
      countdown: Record<string, unknown> & { stretches: Record<string, unknown>[] }
    }
    cycle: Record<string, unknown>
  }
}

/** The paused session above, saved at 09:20 and read at 09:30, with one thing changed. */
function brokenRecord(change: (record: LooseRecord) => void): unknown {
  const record = structuredClone(toSavedTimer(pausedFocus(), AT_9 + 20 * MINUTE)) as unknown as LooseRecord
  change(record)
  return record
}

/**
 * The same, with one thing changed, then turned into a version 2 record (the
 * tag moved to the focus run, D-104) or a version 1 record (that, with no
 * preset ID). So a change to the tag reaches the run's tag.
 */
function brokenOlder(version: 1 | 2, change: (record: LooseRecord) => void): unknown {
  const record = brokenRecord(change) as LooseRecord
  if (typeof record.state !== 'object' || record.state === null) {
    return { ...record, version } // No state to turn into the older form.
  }
  const { tagId, timer, presetId, ...rest } = record.state as Partial<LooseRecord['state']> & { timer: LooseRecord['state']['timer'] }
  const run = timer.mode === 'focus' ? { ...timer, tagId } : timer
  const state = version === 2 ? { presetId, ...rest, timer: run } : { ...rest, timer: run }
  return { ...record, version, state }
}

const brokenVersion1 = (change: (record: LooseRecord) => void): unknown => brokenOlder(1, change)

const READ_AT = AT_9 + 30 * MINUTE

/** One bad record per check (D-87), each changing one thing in a record that otherwise passes. */
const BAD_RECORDS: readonly [SavedTimerCheck, string, (record: LooseRecord) => void][] = [
  ['version', 'a newer format version', (r) => { r.version = 4 }],
  ['version', 'version 0', (r) => { r.version = 0 }],
  ['version', 'no version', (r) => { delete r.version }],
  ['version', 'the version as text', (r) => { r.version = '3' }],
  ['fields', 'no timer state', (r) => { delete (r as Partial<LooseRecord>).state }],
  ['fields', 'no pause time on a paused session', (r) => { delete r.state.timer.countdown.pausedAt }],
  ['fields', 'an unknown mode', (r) => { r.state.timer.mode = 'nap' }],
  ['fields', 'an unknown status', (r) => { r.state.timer.countdown.status = 'ended' }],
  ['fields', 'a planned length as text', (r) => { r.state.timer.countdown.plannedMinutes = '25' }],
  ['fields', 'a tag that is a number', (r) => { r.state.tagId = 7 }],
  ['fields', 'no tag field at all', (r) => { delete (r.state as Partial<LooseRecord['state']>).tagId }],
  ['fields', 'stretches that are not a list', (r) => { r.state.timer.countdown.stretches = {} as never }],
  ['fields', 'a stretch with no end', (r) => { delete r.state.timer.countdown.stretches[0].end }],
  ['fields', 'a start time that is a number', (r) => { r.state.timer.countdown.startedAt = AT_9 }],
  ['fields', 'a preset length missing', (r) => { delete r.state.preset.longBreakAfter }],
  ['fields', 'a dots count as text', (r) => { r.state.cycle.count = '2' }],
  ['fields', 'no preset ID', (r) => { delete (r.state as Partial<LooseRecord['state']>).presetId }],
  ['fields', 'a preset ID that is a number', (r) => { r.state.presetId = 3 }],
  ['preset_id', 'a preset ID that is not a UUID', (r) => { r.state.presetId = 'pomodoro' }],
  ['preset_id', 'an empty preset ID', (r) => { r.state.presetId = '' }],
  ['preset_id', 'a preset ID in braces', (r) => { r.state.presetId = `{${POMODORO_ID}}` }],
  ['tag_id', 'a tag that is not a UUID', (r) => { r.state.tagId = 'tag-reading' }],
  ['tag_id', 'an empty tag', (r) => { r.state.tagId = '' }],
  ['tag_id', 'a tag in braces', (r) => { r.state.tagId = `{${AZ_104.id}}` }],
  ['tag_id', 'a tag name instead of its ID', (r) => { r.state.tagId = 'AZ-104 study' }],
  ['timestamps', 'a time without milliseconds', (r) => { r.state.timer.countdown.startedAt = '2026-12-10T14:00:00Z' }],
  ['timestamps', 'a time that is not a whole second', (r) => { r.state.timer.countdown.pausedAt = '2026-12-10T14:20:00.500Z' }],
  ['timestamps', 'February 30', (r) => { r.savedAt = '2026-02-30T14:20:00.000Z' }],
  ['timestamps', 'a time in words', (r) => { r.state.timer.countdown.stretches[1].start = 'yesterday' }],
  ['timestamps', 'a time with an offset instead of UTC', (r) => { r.savedAt = '2026-12-10T09:20:00.000-05:00' }],
  ['timestamps', 'a dots date that does not exist', (r) => { r.state.cycle = { localDate: '2026-13-01', count: 1 } }],
  ['lengths', 'a planned focus length of 181 minutes', (r) => { r.state.timer.countdown.plannedMinutes = 181 }],
  ['lengths', 'a planned focus length of 14 minutes', (r) => { r.state.timer.countdown.plannedMinutes = 14 }],
  ['lengths', 'a planned length of 25.5 minutes', (r) => { r.state.timer.countdown.plannedMinutes = 25.5 }],
  ['lengths', 'a preset focus length of 200 minutes', (r) => { r.state.preset.focusMinutes = 200 }],
  ['lengths', 'a preset with a long break after 1 session', (r) => { r.state.preset.longBreakAfter = 1 }],
  ['lengths', 'a dots count of 9', (r) => { r.state.cycle = { localDate: '2026-12-10', count: 9 } }],
  ['lengths', 'a negative dots count', (r) => { r.state.cycle = { localDate: '2026-12-10', count: -1 } }],
  ['time_zone', 'a started session with no time zone', (r) => { r.state.timer.timeZone = null }],
  ['time_zone', 'a time zone that does not exist', (r) => { r.state.timer.timeZone = 'Mars/Olympus_Mons' }],
  ['time_zone', 'an offset instead of a zone name', (r) => { r.state.timer.timeZone = '-05:00' }],
  ['future', 'a session started 6 minutes from now', (r) => {
    r.state.timer.countdown = {
      status: 'running',
      plannedMinutes: 25,
      startedAt: iso(READ_AT + 6 * MINUTE),
      stretches: [],
      runningSince: iso(READ_AT + 6 * MINUTE),
    }
  }],
  ['future', 'saved 6 minutes from now', (r) => { r.savedAt = iso(READ_AT + 6 * MINUTE) }],
  ['stretch_overlap', 'a stretch starting before the one before it ends', (r) => {
    r.state.timer.countdown.stretches[1].start = iso(AT_9 + 9 * MINUTE)
  }],
  ['stretch_overlap', 'a stretch ending before it starts', (r) => {
    r.state.timer.countdown.stretches[1] = { start: iso(AT_9 + 18 * MINUTE), end: iso(AT_9 + 16 * MINUTE) }
  }],
  ['stretch_outside', 'a stretch starting before the session', (r) => {
    r.state.timer.countdown.stretches[0].start = iso(AT_9 - MINUTE)
  }],
  ['stretch_outside', 'a stretch ending after the pause began', (r) => {
    r.state.timer.countdown.pausedAt = iso(AT_9 + 19 * MINUTE)
  }],
  ['stretch_outside', 'a session resumed before it started', (r) => {
    r.state.timer.countdown = {
      status: 'running',
      plannedMinutes: 25,
      startedAt: iso(AT_9),
      stretches: [],
      runningSince: iso(AT_9 - MINUTE),
    }
  }],
  ['focused_time', 'more focused time than the planned length', (r) => {
    r.state.timer.countdown.plannedMinutes = 15
    r.state.timer.countdown.stretches[1].end = iso(AT_9 + 21 * MINUTE)
    r.state.timer.countdown.pausedAt = iso(AT_9 + 21 * MINUTE)
  }],
]

describe('checkSavedTimer: a stored record is untrusted input (D-87, spec 9)', () => {
  it('passes the unbroken record the bad ones are made from', () => {
    expect(passes(brokenRecord(() => undefined), READ_AT).state).toEqual(savedPart(pausedFocus()))
  })

  it.each(BAD_RECORDS.filter(([check]) => check !== 'version'))('fails "%s" for a version 2 record too, the tag on its focus run: %s', (check, _name, change) => {
    expect(checkSavedTimer(brokenOlder(2, change), READ_AT)).toEqual({ ok: false, check })
  })

  it.each(BAD_RECORDS.filter(([check, name]) => check !== 'version' && !name.includes('preset ID')))(
    'fails "%s" for a version 1 record too: %s',
    (check, _name, change) => {
      expect(checkSavedTimer(brokenVersion1(change), READ_AT)).toEqual({ ok: false, check })
    },
  )

  it('a version 2 or 1 break has no tag: a tag field on a break run is ignored, like any field the format lacks', () => {
    const offered = stopFocus(ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9))), ctx(AT_9 + 20 * MINUTE)).state
    for (const version of [2, 1] as const) {
      const older = (version === 2 ? asVersion2 : asVersion1)(toSavedTimer(offered, AT_9 + 20 * MINUTE)) as LooseRecord
      older.state.timer.tagId = 'not even a UUID'
      expect(passes(older, READ_AT).state.tagId).toBeNull()
    }
  })

  it('reads a version 1 record as Pomodoro whatever else it holds: a preset ID in it is ignored', () => {
    expect(brokenVersion1(() => undefined)).toEqual(asVersion1(toSavedTimer(pausedFocus(), AT_9 + 20 * MINUTE)))
    expect(passes(brokenVersion1(() => undefined), READ_AT).state).toEqual(savedPart(pausedFocus()))
    expect(passes(brokenVersion1((r) => { r.state.presetId = DEEP_WORK.id }), READ_AT).state.presetId).toBe(POMODORO_ID)
    expect(passes(brokenVersion1((r) => { r.state.presetId = 'not a UUID' }), READ_AT).state.presetId).toBe(POMODORO_ID)
  })

  it.each(BAD_RECORDS)('fails "%s": %s', (check, _name, change) => {
    expect(checkSavedTimer(brokenRecord(change), READ_AT)).toEqual({ ok: false, check })
  })

  it('has a bad record for every check', () => {
    const checks: readonly SavedTimerCheck[] = [
      'version', 'fields', 'timestamps', 'lengths', 'time_zone', 'preset_id', 'tag_id', 'future', 'stretch_overlap', 'stretch_outside', 'focused_time',
    ]
    expect(new Set(BAD_RECORDS.map(([check]) => check))).toEqual(new Set(checks))
  })

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['text', 'a timer'],
    ['a list', [1, 2, 3]],
    ['a number', 42],
  ])('fails "fields" for %s instead of a record', (_name, input) => {
    expect(checkSavedTimer(input, READ_AT)).toEqual({ ok: false, check: 'fields' })
  })

  it('allows a time up to 5 minutes ahead, for a clock corrected backwards since the save', () => {
    const start = READ_AT + CLOCK_ALLOWANCE_MS
    const record = brokenRecord((r) => {
      r.state.timer.countdown = { status: 'running', plannedMinutes: 25, startedAt: iso(start), stretches: [], runningSince: iso(start) }
    })
    expect(checkSavedTimer(record, READ_AT).ok).toBe(true)
    expect(checkSavedTimer(record, READ_AT - SECOND)).toEqual({ ok: false, check: 'future' })
  })

  it('allows focused time equal to the planned length, and stretches that touch', () => {
    const record = brokenRecord((r) => {
      r.state.timer.countdown.plannedMinutes = 15
      r.state.timer.countdown.stretches[1].start = iso(AT_9 + 10 * MINUTE)
      r.state.timer.countdown.stretches[1].end = iso(AT_9 + 15 * MINUTE)
      r.state.timer.countdown.pausedAt = iso(AT_9 + 15 * MINUTE)
    })
    expect(checkSavedTimer(record, READ_AT).ok).toBe(true)
  })

  it('keeps only the fields it checked: anything extra in the record is left out, a tag on a version 3 focus run included', () => {
    const record = brokenRecord((r) => {
      r.extra = 'not part of the format'
      r.state.timer.countdown.note = 'nor this'
      r.state.timer.tagId = AZ_104.id
    })
    expect(passes(record, READ_AT).state).toEqual(savedPart(pausedFocus()))
  })

  it('a tag ID that is a UUID passes whether or not it names a tag: the tags are checked when the timer is restored', () => {
    expect(passes(brokenRecord((r) => { r.state.tagId = READING_DELETED.id }), READ_AT).state.tagId).toBe(READING_DELETED.id)
    expect(passes(brokenRecord((r) => { r.state.tagId = AZ_104.id.toUpperCase() }), READ_AT).state.tagId).toBe(AZ_104.id.toUpperCase())
  })
})

describe('restoreTimer: replayed at the current time (D-64, D-86)', () => {
  /** Saves `state` at `savedAt`, then restores it at `now` with the presets in its own list and the tags in use, as a reload would. */
  function reload(state: TimerState, savedAt: number, now: number, tags: readonly Tag[] | null = TAGS) {
    return restoreTimer(passes(structuredClone(toSavedTimer(state, savedAt)), now), state.presets, tags, ctx(now))
  }

  it('carries on a running focus session exactly, with nothing ended or changed', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9)))
    const restored = reload(running, AT_9, AT_9 + 10 * MINUTE)

    expect(restored).toEqual({ state: running, ended: null, changed: false })
    expect(viewTimer(restored.state, ctx(AT_9 + 10 * MINUTE))).toMatchObject({ status: 'running', remainingSeconds: 15 * 60 })
  })

  it('carries on a paused session, a running break, a break on offer and the dots, exactly', () => {
    const paused = pausedFocus()
    expect(reload(paused, AT_9 + 20 * MINUTE, AT_9 + 50 * MINUTE)).toEqual({ state: paused, ended: null, changed: false })

    const offered = stopFocus(ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9))), ctx(AT_9 + 20 * MINUTE)).state
    expect(reload(offered, AT_9 + 20 * MINUTE, AT_9 + 40 * MINUTE)).toEqual({ state: offered, ended: null, changed: false })

    const breakRunning = ok(startTimer(offered, ctx(AT_9 + 21 * MINUTE)))
    expect(reload(breakRunning, AT_9 + 21 * MINUTE, AT_9 + 23 * MINUTE)).toEqual({ state: breakRunning, ended: null, changed: false })

    const dots = twoDotsReady()
    const restored = reload(dots, AT_9 + 56 * MINUTE, AT_9 + 70 * MINUTE)
    expect(restored.state).toEqual(dots)
    expect(viewTimer(restored.state, ctx(AT_9 + 70 * MINUTE)).dots).toBe(2)
  })

  it('records a focus session that reached zero while the app was closed at that moment, and offers the break the same day', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9)))
    const restored = reload(running, AT_9, toronto('2026-12-10', '17:00'))

    expect(restored.changed).toBe(true)
    expect(restored.ended).toMatchObject({
      type: 'focus_saved',
      record: { startedAt: iso(AT_9), endedAt: iso(AT_9 + 25 * MINUTE), localDate: '2026-12-10', outcome: 'completed', focusedSeconds: 1500 },
    })
    expect(viewTimer(restored.state, ctx(toronto('2026-12-10', '17:00')))).toMatchObject({
      mode: 'short_break',
      status: 'idle',
      dots: 1,
    })
  })

  it('days later: the session keeps its start day, and a fresh focus timer with empty dots follows (D-62, D-86)', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9)))
    const later = AT_9 + 3 * DAY
    const restored = reload(running, AT_9, later)

    expect(restored.ended).toMatchObject({
      type: 'focus_saved',
      record: { localDate: '2026-12-10', endedAt: iso(AT_9 + 25 * MINUTE), outcome: 'completed' },
    })
    expect(restored.state.timer).toEqual(createTimerState(ONLY_POMODORO).timer)
    expect(viewTimer(restored.state, ctx(later))).toMatchObject({ mode: 'focus', status: 'idle', dots: 0, today: '2026-12-13' })
  })

  it('auto-ends a session paused for 60+ minutes at the moment the pause ran out; it fills a dot, and no break follows (D-64, D-65)', () => {
    const restored = reload(pausedFocus(), AT_9 + 20 * MINUTE, AT_9 + 3 * HOUR)

    expect(restored.ended).toMatchObject({
      type: 'focus_saved',
      record: { outcome: 'auto_ended', endedAt: iso(AT_9 + 80 * MINUTE), focusedSeconds: 15 * 60 },
    })
    expect(viewTimer(restored.state, ctx(AT_9 + 3 * HOUR))).toMatchObject({ mode: 'focus', status: 'idle', dots: 1 })
  })

  it('ends a break that ran out while closed with a fresh focus timer; a long break empties the dots (D-62)', () => {
    let state = createTimerState(ONLY_POMODORO)
    let at = AT_9
    for (let session = 0; session < 4; session++) {
      state = ok(startTimer(state, ctx(at)))
      state = stopFocus(state, ctx(at + 20 * MINUTE)).state
      at += 21 * MINUTE
      if (session < 3) {
        state = ok(skipBreak(state, ctx(at)))
      }
    }
    expect(state.timer.mode).toBe('long_break')
    state = ok(startTimer(state, ctx(at)))
    const restored = reload(state, at, at + HOUR)

    // The long break reached zero 15 minutes after it started, though the reload came an hour later (D-64).
    expect(restored.ended).toEqual({ type: 'break_ended', mode: 'long_break', outcome: 'completed', endedAt: at + 15 * MINUTE })
    expect(viewTimer(restored.state, ctx(at + HOUR))).toMatchObject({ mode: 'focus', status: 'idle', dots: 0 })
  })

  it('drops a break on offer that was not started once the local date has changed: fresh focus timer, empty dots (D-86)', () => {
    const offered = stopFocus(ok(startTimer(createTimerState(ONLY_POMODORO), ctx(toronto('2026-12-10', '23:20')))), ctx(toronto('2026-12-10', '23:45'))).state
    expect(offered.timer.mode).toBe('short_break')

    const sameNight = reload(offered, toronto('2026-12-10', '23:45'), toronto('2026-12-10', '23:59'))
    expect(sameNight).toEqual({ state: offered, ended: null, changed: false })

    const nextMorning = reload(offered, toronto('2026-12-10', '23:45'), toronto('2026-12-11', '00:10'))
    expect(nextMorning.changed).toBe(true)
    expect(nextMorning.ended).toBeNull()
    expect(nextMorning.state.timer).toEqual(createTimerState(ONLY_POMODORO).timer)
    expect(viewTimer(nextMorning.state, ctx(toronto('2026-12-11', '00:10'))).dots).toBe(0)
  })

  it('offers the break of a session that ended after midnight while closed, on that new day, with the dots that earned it (D-67)', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(toronto('2026-12-10', '23:50'))))
    const restored = reload(running, toronto('2026-12-10', '23:50'), toronto('2026-12-11', '00:30'))

    expect(restored.ended).toMatchObject({ record: { localDate: '2026-12-10', endedAt: iso(toronto('2026-12-11', '00:15')) } })
    expect(viewTimer(restored.state, ctx(toronto('2026-12-11', '00:30')))).toMatchObject({ mode: 'short_break', status: 'idle', dots: 1 })
  })

  it('does not restore a one-off length set before Start; one set before a run that has started stays (D-86)', () => {
    const editedFocus = ok(setPlannedMinutes(createTimerState(ONLY_POMODORO), 50, ctx(AT_9)))
    expect(reload(editedFocus, AT_9, AT_9 + MINUTE).state).toEqual(createTimerState(ONLY_POMODORO))

    const offered = stopFocus(ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9))), ctx(AT_9 + 20 * MINUTE)).state
    const editedBreak = ok(setPlannedMinutes(offered, 10, ctx(AT_9 + 21 * MINUTE)))
    expect(reload(editedBreak, AT_9 + 21 * MINUTE, AT_9 + 22 * MINUTE).state).toEqual(offered)

    const started = ok(startTimer(editedFocus, ctx(AT_9)))
    const restored = reload(started, AT_9, AT_9 + 30 * MINUTE)
    expect(restored).toEqual({ state: started, ended: null, changed: false })
    expect(viewTimer(restored.state, ctx(AT_9 + 30 * MINUTE))).toMatchObject({ plannedMinutes: 50, remainingSeconds: 20 * 60 })
  })
})

describe('restoreTimer with the presets from the store (D-93)', () => {
  /** Deep work as another tab left it: edited to 60 / 15, long break of 30 after 3. */
  const DEEP_WORK_EDITED: Preset = {
    ...DEEP_WORK,
    focusMinutes: 60,
    shortBreakMinutes: 15,
    longBreakMinutes: 30,
    longBreakAfter: 3,
    updatedAt: '2026-12-10T13:00:00.000Z',
  }
  const DEEP_WORK_DELETED: Preset = { ...DEEP_WORK, deleted: true, updatedAt: '2026-12-10T13:00:00.000Z' }

  /** Saves `state` at `savedAt` (as `format`), then restores it at `now` with `presets` from the store. */
  function reloadWith(state: TimerState, savedAt: number, now: number, presets: readonly Preset[], format: 1 | 2 | 3 = 3) {
    const saved = toSavedTimer(state, savedAt)
    const stored = format === 1 ? asVersion1(saved) : format === 2 ? asVersion2(saved) : saved
    return restoreTimer(passes(structuredClone(stored), now), presets, TAGS, ctx(now))
  }

  it('restores a running version 1 record as Pomodoro, the time carried on; saved again, it is version 3', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9)))
    const restored = reloadWith(running, AT_9, AT_9 + 10 * MINUTE, ONLY_POMODORO, 1)

    expect(restored).toEqual({ state: running, ended: null, changed: false })
    expect(viewTimer(restored.state, ctx(AT_9 + 10 * MINUTE))).toMatchObject({ status: 'running', remainingSeconds: 15 * 60 })
    expect(toSavedTimer(restored.state, AT_9 + 10 * MINUTE)).toMatchObject({ version: 3, state: { presetId: POMODORO_ID } })
  })

  it('restores a running version 2 record exactly, with its tag; saved again, it is version 3 (D-104)', () => {
    const running = ok(startTimer(tagged(createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id), AT_9), ctx(AT_9)))
    const restored = reloadWith(running, AT_9, AT_9 + 10 * MINUTE, POMODORO_AND_DEEP_WORK, 2)

    expect(restored).toEqual({ state: running, ended: null, changed: false })
    expect(toSavedTimer(restored.state, AT_9 + 10 * MINUTE)).toMatchObject({ version: 3, state: { presetId: DEEP_WORK.id, tagId: AZ_104.id } })
  })

  it("uses the record's lengths only for the run under way; the runs after it use the preset from the store", () => {
    const running = ok(startTimer(createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id), ctx(AT_9)))
    const store = [POMODORO_PRESET, DEEP_WORK_EDITED]
    const restored = reloadWith(running, AT_9, AT_9 + 10 * MINUTE, store)

    expect(restored.changed).toBe(true)
    expect(restored.state).toMatchObject({ presets: store, presetId: DEEP_WORK.id, preset: { focusMinutes: 60, shortBreakMinutes: 15 } })
    expect(viewTimer(restored.state, ctx(AT_9 + 10 * MINUTE))).toMatchObject({ status: 'running', plannedMinutes: 50, remainingSeconds: 40 * 60 })

    const ended = ok(advanceTimer(restored.state, ctx(AT_9 + 50 * MINUTE)))
    expect(viewTimer(ended, ctx(AT_9 + 50 * MINUTE))).toMatchObject({ mode: 'short_break', status: 'idle', plannedMinutes: 15, dots: 1 })
  })

  it("gives a focus timer not started yet the selected preset's lengths from the store", () => {
    const ready = createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id)
    const restored = reloadWith(ready, AT_9, AT_9 + MINUTE, [POMODORO_PRESET, DEEP_WORK_EDITED])

    expect(restored.changed).toBe(true)
    expect(viewTimer(restored.state, ctx(AT_9 + MINUTE))).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 60 })
  })

  it('a record naming a deleted preset: the running session carries on; once it ends, the first remaining preset is selected', () => {
    const running = ok(startTimer(createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id), ctx(AT_9)))
    const store = [POMODORO_PRESET, DEEP_WORK_DELETED]
    const restored = reloadWith(running, AT_9, AT_9 + 10 * MINUTE, store)

    expect(restored.changed).toBe(false)
    expect(restored.state).toMatchObject({ presetId: DEEP_WORK.id, preset: DEEP_WORK_LENGTHS })
    expect(viewTimer(restored.state, ctx(AT_9 + 10 * MINUTE))).toMatchObject({ status: 'running', plannedMinutes: 50 })

    const ended = advanceTimer(restored.state, ctx(AT_9 + 50 * MINUTE))
    expect(ended.ended).toMatchObject({ type: 'focus_saved', record: { plannedMinutes: 50, focusedSeconds: 50 * 60, outcome: 'completed' } })
    expect(ended.state).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO })
    expect(viewTimer(ended.state, ctx(AT_9 + 50 * MINUTE))).toMatchObject({ mode: 'short_break', status: 'idle', plannedMinutes: 5, dots: 1 })
  })

  it('a version 1 record whose Pomodoro was deleted: the session carries on, then the first remaining preset is selected', () => {
    const running = ok(startTimer(createTimerState(ONLY_POMODORO), ctx(AT_9)))
    const store = [{ ...POMODORO_PRESET, deleted: true }, DEEP_WORK]
    const restored = reloadWith(running, AT_9, AT_9 + 10 * MINUTE, store, 1)

    expect(restored.state).toMatchObject({ presetId: POMODORO_ID, preset: POMODORO })
    const ended = ok(advanceTimer(restored.state, ctx(AT_9 + 25 * MINUTE)))
    expect(ended).toMatchObject({ presetId: DEEP_WORK.id, preset: DEEP_WORK_LENGTHS })
    expect(viewTimer(ended, ctx(AT_9 + 25 * MINUTE))).toMatchObject({ mode: 'short_break', plannedMinutes: 10 })
  })

  it('a record naming a preset missing from the store, with nothing running: the first preset in use is selected at once', () => {
    const offered = stopFocus(ok(startTimer(createTimerState(POMODORO_AND_DEEP_WORK, DEEP_WORK.id), ctx(AT_9))), ctx(AT_9 + 20 * MINUTE)).state
    const restored = reloadWith(offered, AT_9 + 20 * MINUTE, AT_9 + 21 * MINUTE, ONLY_POMODORO)

    expect(restored.changed).toBe(true)
    expect(restored.state).toMatchObject({ presets: ONLY_POMODORO, presetId: POMODORO_ID, preset: POMODORO })
    expect(viewTimer(restored.state, ctx(AT_9 + 21 * MINUTE))).toMatchObject({ mode: 'short_break', status: 'idle', plannedMinutes: 5, dots: 1 })
  })
})

describe('restoreTimer and the chosen tag (D-100, D-103, D-104)', () => {
  /** Saves `state` at `savedAt`, then restores it at `now` with `tags` read from the store (null: they couldn't be read). */
  function reload(state: TimerState, savedAt: number, now: number, tags: readonly Tag[] | null) {
    return restoreTimer(passes(structuredClone(toSavedTimer(state, savedAt)), now), state.presets, tags, ctx(now))
  }

  it('keeps the chosen tag through a reload, running, paused, during a break and on a new day', () => {
    const running = ok(startTimer(tagged(createTimerState(ONLY_POMODORO), AT_9), ctx(AT_9)))
    expect(reload(running, AT_9, AT_9 + 10 * MINUTE, TAGS)).toEqual({ state: running, ended: null, changed: false })

    const paused = ok(pauseTimer(running, ctx(AT_9 + 10 * MINUTE)))
    expect(reload(paused, AT_9 + 10 * MINUTE, AT_9 + 20 * MINUTE, TAGS).state.tagId).toBe(AZ_104.id)

    const offered = stopFocus(running, ctx(AT_9 + 20 * MINUTE)).state
    const breakRestored = reload(offered, AT_9 + 20 * MINUTE, AT_9 + 21 * MINUTE, TAGS)
    expect(breakRestored).toEqual({ state: offered, ended: null, changed: false })
    expect(viewTimer(breakRestored.state, ctx(AT_9 + 21 * MINUTE))).toMatchObject({ mode: 'short_break', tagId: AZ_104.id })

    // Yesterday's break on offer is dropped for a fresh focus timer; the tag stays (D-86, D-100).
    const nextDay = reload(offered, AT_9 + 20 * MINUTE, AT_9 + DAY, TAGS)
    expect(nextDay.changed).toBe(true)
    expect(viewTimer(nextDay.state, ctx(AT_9 + DAY))).toMatchObject({ mode: 'focus', status: 'idle', dots: 0, tagId: AZ_104.id })
  })

  it('a session that ended while the app was closed is saved with the tag, and the break and the next focus timer keep it', () => {
    const running = ok(startTimer(tagged(createTimerState(ONLY_POMODORO), AT_9), ctx(AT_9)))
    const restored = reload(running, AT_9, AT_9 + 3 * HOUR, TAGS)

    expect(restored.ended).toMatchObject({ type: 'focus_saved', record: { tagId: AZ_104.id, outcome: 'completed' } })
    expect(viewTimer(restored.state, ctx(AT_9 + 3 * HOUR))).toMatchObject({ mode: 'short_break', tagId: AZ_104.id })
  })

  it('drops a chosen tag that is no longer in use, even from a running session, and says the state changed (D-103)', () => {
    const running = ok(startTimer(tagged(createTimerState(ONLY_POMODORO), AT_9), ctx(AT_9)))
    const deleted = { ...AZ_104, deleted: true }

    const restored = reload(running, AT_9, AT_9 + 10 * MINUTE, [deleted, WRITING])
    expect(restored).toEqual({ state: { ...running, tagId: null }, ended: null, changed: true })
    expect(viewTimer(restored.state, ctx(AT_9 + 10 * MINUTE))).toMatchObject({ status: 'running', tagId: null })

    // Unknown to the store altogether: the same.
    expect(reload(running, AT_9, AT_9 + 10 * MINUTE, [WRITING]).state.tagId).toBeNull()
    // With no tags at all.
    expect(reload(running, AT_9, AT_9 + 10 * MINUTE, []).state.tagId).toBeNull()
  })

  it("keeps the chosen tag when the tags couldn't be read, never clearing it on a guess (D-103)", () => {
    const running = ok(startTimer(tagged(createTimerState(ONLY_POMODORO), AT_9), ctx(AT_9)))
    expect(reload(running, AT_9, AT_9 + 10 * MINUTE, null)).toEqual({ state: running, ended: null, changed: false })
  })

  it('a session that ended while closed keeps the tag it had even if the tag was deleted since (it reads as no tag); the next timer drops it', () => {
    const running = ok(startTimer(tagged(createTimerState(ONLY_POMODORO), AT_9), ctx(AT_9)))
    const restored = reload(running, AT_9, AT_9 + 3 * HOUR, [{ ...AZ_104, deleted: true }])

    expect(restored.ended).toMatchObject({ type: 'focus_saved', record: { tagId: AZ_104.id } })
    expect(restored.state.tagId).toBeNull()
  })
})
