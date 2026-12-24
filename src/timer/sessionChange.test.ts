import { describe, expect, it } from 'vitest'
import { asVersion5Session, sessionOn } from '../testing/sessions.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import type { SessionRecord } from './session.ts'
import { changedSession, type SessionChange } from './sessionChange.ts'

// Spec 14, "Changing finished sessions" (D-148): renaming, retagging or
// deleting changes only that session's name, tag, note and deleted flag, and
// when that was; its times, length, day and outcome can't change.

const STORED: SessionRecord = { ...sessionOn('2026-12-18', { tagId: AZ_104.id }), taskName: 'Reply to emails', note: 'Ask Sam' }

/** Half a second past a whole one: a time is stored rounded down (spec 10.1). */
const NOW = Date.parse('2026-12-19T15:00:00.500Z')
const CHANGED_AT = '2026-12-19T15:00:00.000Z'

/** The change must be applied; returns the record to write. */
function written(stored: unknown, change: SessionChange): unknown {
  const result = changedSession(stored, change, NOW)
  if (!result.ok || result.record === null) {
    throw new Error('Expected the change to write a record.')
  }
  return result.record
}

describe('changedSession (S6)', () => {
  it.each<[string, SessionChange]>([
    ['the task name', { taskName: 'Plan the week' }],
    ['no task name', { taskName: '' }],
    ['the tag', { tagId: WRITING.id }],
    ['no tag', { tagId: null }],
    ['the note', { note: '  - one\n  - two\n' }],
    ['no note', { note: '' }],
    ['the deleted flag', { deleted: true }],
    ['all four at once', { taskName: 'Plan the week', tagId: null, note: '', deleted: true }],
  ])('changes %s and when it was, and nothing else', (_what, change) => {
    expect(written(STORED, change)).toEqual({ ...STORED, ...change, changedAt: CHANGED_AT })
  })

  it('Undo: setting deleted back to false brings the session back', () => {
    const deleted = written(STORED, { deleted: true })
    expect(written(deleted, { deleted: false })).toEqual({ ...STORED, deleted: false, changedAt: CHANGED_AT })
  })

  it('leaves every other field exactly as stored, even if the caller passes more: times, length, day, outcome, ID', () => {
    const more = {
      note: 'Changed',
      id: '3f1c2a4e-8b7d-4c6a-9e2f-1a2b3c4d5e6f',
      startedAt: '2026-01-01T09:00:00.000Z',
      endedAt: '2026-01-01T10:00:00.000Z',
      localDate: '2026-01-01',
      timeZone: 'Europe/Paris',
      utcOffsetMinutes: 60,
      plannedMinutes: 90,
      focusedSeconds: 3600,
      stretches: [],
      outcome: 'stopped_early',
      changedAt: '2020-01-01T00:00:00.000Z',
      userId: 'someone',
    } as SessionChange
    expect(written(STORED, more)).toEqual({ ...STORED, note: 'Changed', changedAt: CHANGED_AT })
    // With nothing changeable in it, there is nothing to write.
    expect(changedSession(STORED, { startedAt: '2026-01-01T09:00:00.000Z' } as SessionChange, NOW)).toEqual({ ok: true, record: null, session: STORED })
  })

  it('writes only what changed into a session from before version 6: the fields it lacks stay missing', () => {
    const older = asVersion5Session(STORED) as object
    expect(written(older, { note: 'A note' })).toEqual({ ...older, note: 'A note', changedAt: CHANGED_AT })
    expect(changedSession(older, { deleted: true }, NOW)).toMatchObject({ ok: true, session: { taskName: '', note: '', deleted: true, changedAt: CHANGED_AT } })
  })

  it('keeps a field this version knows nothing about', () => {
    expect(written({ ...STORED, later: 'kept' }, { note: '' })).toEqual({ ...STORED, later: 'kept', note: '', changedAt: CHANGED_AT })
  })

  it.each<[string, SessionChange]>([
    ['nothing at all', {}],
    ['the values it has', { taskName: 'Reply to emails', tagId: AZ_104.id, note: 'Ask Sam', deleted: false }],
    ['fields that are undefined', { taskName: undefined, tagId: undefined, note: undefined, deleted: undefined }],
  ])('a change to %s writes nothing', (_what, change) => {
    expect(changedSession(STORED, change, NOW)).toEqual({ ok: true, record: null, session: STORED })
  })

  it('setting what a session from before version 6 already reads as writes nothing', () => {
    expect(changedSession(asVersion5Session(STORED), { taskName: '', note: '', deleted: false }, NOW)).toMatchObject({ ok: true, record: null })
  })

  it.each<[string, unknown, string]>([
    ['a name of 121 characters', { taskName: 'a'.repeat(121) }, 'task_name'],
    ['a name with a space at the end', { taskName: 'Plan ' }, 'task_name'],
    ['a name that is not text', { taskName: 7 }, 'fields'],
    ['a note of 100,001 characters', { note: 'a'.repeat(100_001) }, 'note'],
    ['a tag name instead of an ID', { tagId: 'Writing' }, 'tag_id'],
    ['a deleted flag as text', { deleted: 'yes' }, 'fields'],
    ['one good value and one bad one', { note: 'fine', taskName: 'Plan ' }, 'task_name'],
  ])('refuses %s, naming the check', (_what, change, check) => {
    expect(changedSession(STORED, change as SessionChange, NOW)).toEqual({ ok: false, check })
  })

  it('refuses to change a stored record that fails its own checks, even back to something good', () => {
    expect(changedSession({ ...STORED, focusedSeconds: 60 }, { note: 'x' }, NOW)).toEqual({ ok: false, check: 'stretch_sum' })
    expect(changedSession({ ...STORED, taskName: ' spaces ' }, { taskName: 'spaces' }, NOW)).toEqual({ ok: false, check: 'task_name' })
    expect(changedSession(undefined, { note: 'x' }, NOW)).toEqual({ ok: false, check: 'fields' })
  })

  it('accepts the longest name and note', () => {
    const change = { taskName: '📚'.repeat(120), note: '📚'.repeat(100_000) }
    expect(written(STORED, change)).toEqual({ ...STORED, ...change, changedAt: CHANGED_AT })
  })
})
