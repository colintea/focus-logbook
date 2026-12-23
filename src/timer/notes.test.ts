import { describe, expect, it } from 'vitest'
import { checkNoteRecord, checkStoredNotes, type LivingNote, livingNote, type NoteCheck, noteFor } from './notes.ts'

// Spec 3.7 and 14 (D-147, D-173): one living note per task name, compared as
// preset and tag names are; an emptied one is kept with empty text and counts
// as no note.

/** Half a second past a whole one: a time is stored rounded down (spec 10.1). */
const NOW = Date.parse('2026-12-19T15:00:00.500Z')
const EMAILS = livingNote('Reply to emails', '- Ask Sam', NOW)

describe('a living note record (N1, N2)', () => {
  it('holds the key, the name as typed without the spaces at its ends, the text exactly as typed, and the time', () => {
    expect(livingNote('  Reply to emails ', ' - Ask Sam\n', NOW)).toEqual({
      key: 'reply to emails',
      name: 'Reply to emails',
      text: ' - Ask Sam\n',
      updatedAt: '2026-12-19T15:00:00.000Z',
      copiedTo: null,
    })
  })

  it('names that differ only in capitals or spaces at the ends share one key', () => {
    expect(livingNote(' reply to EMAILS ', '', NOW).key).toBe(EMAILS.key)
    // An accent is part of the name, in one form however it was typed.
    const typedTwoWays = ['Caf\u00e9 menu', 'CAFE\u0301 MENU'].map((name) => livingNote(name, '', NOW).key)
    expect(typedTwoWays).toEqual(['caf\u00e9 menu', 'caf\u00e9 menu'])
    expect(livingNote('Cafe menu', '', NOW).key).toBe('cafe menu')
  })

  it("a session without a name has a note of its own, under ''", () => {
    expect(livingNote('', 'x', NOW)).toMatchObject({ key: '', name: '' })
    expect(livingNote('   ', 'x', NOW)).toMatchObject({ key: '', name: '' })
  })
})

describe('noteFor: the note of a task (N2, N4)', () => {
  const nameless = livingNote('', 'No name yet', NOW)
  const notes = [EMAILS, nameless]

  it('finds it by name, ignoring capitals and the spaces at the ends', () => {
    expect(noteFor(notes, 'Reply to emails')).toBe(EMAILS)
    expect(noteFor(notes, ' reply to EMAILS ')).toBe(EMAILS)
    expect(noteFor(notes, 'Reply to email')).toBeNull()
    expect(noteFor(notes, '')).toBe(nameless)
  })

  it('an emptied or deleted note is kept with empty text and counts as no note (D-173)', () => {
    const emptied = livingNote('Reply to emails', '', NOW)
    expect(checkNoteRecord(emptied)).toEqual({ ok: true, value: emptied })
    expect(noteFor([emptied], 'Reply to emails')).toBeNull()
    // Only empty text is no note: spaces are kept as typed.
    expect(noteFor([livingNote('Reply to emails', ' ', NOW)], 'Reply to emails')).not.toBeNull()
  })
})

describe('checkNoteRecord: a stored note is untrusted input (N3, spec 9)', () => {
  const broken = (changes: Partial<Record<keyof LivingNote, unknown>>): unknown => ({ ...EMAILS, ...changes })
  const without = (name: keyof LivingNote): unknown => {
    const copy: Partial<LivingNote> = { ...EMAILS }
    delete copy[name]
    return copy
  }

  it('passes a good note, returning only the checked fields', () => {
    expect(checkNoteRecord(broken({}))).toEqual({ ok: true, value: EMAILS })
    expect(checkNoteRecord({ ...EMAILS, deleted: true })).toEqual({ ok: true, value: EMAILS })
  })

  it.each([
    ['a name of no characters', '', 'x'],
    ['a name of 120 characters', 'a'.repeat(120), 'x'],
    ['a name of 120 emoji', '📚'.repeat(120), 'x'],
    ['no text', 'Plan', ''],
    ['a text of 5,000 characters', 'Plan', 'a'.repeat(5000)],
    ['a text of 5,000 emoji', 'Plan', '📚'.repeat(5000)],
    ['a text of 5,001 characters: two that were kept as one can be longer than one you typed (D-178)', 'Plan', 'a'.repeat(5001)],
    ['a text of 100,000 characters', 'Plan', 'a'.repeat(100_000)],
    ['a text of 100,000 emoji', 'Plan', '📚'.repeat(100_000)],
  ])('passes %s', (_what, name, text) => {
    const note = livingNote(name, text, NOW)
    expect(checkNoteRecord(note)).toEqual({ ok: true, value: note })
  })

  it('says which session has a copy of exactly this text: a UUID, or null, which is also what a record from before says (V3, D-178)', () => {
    const copied = { ...EMAILS, copiedTo: '3f2c9a4e-0000-4000-8000-000000000001' }
    expect(checkNoteRecord(copied)).toEqual({ ok: true, value: copied })
    expect(checkNoteRecord(without('copiedTo'))).toEqual({ ok: true, value: { ...EMAILS, copiedTo: null } })
    expect(checkNoteRecord(broken({ copiedTo: undefined }))).toEqual({ ok: true, value: { ...EMAILS, copiedTo: null } })
  })

  const BAD: readonly [NoteCheck, string, unknown][] = [
    ['fields', 'nothing', undefined],
    ['fields', 'null', null],
    ['fields', 'a list', [EMAILS]],
    ['fields', 'no key', without('key')],
    ['fields', 'no name', without('name')],
    ['fields', 'no text', without('text')],
    ['fields', 'no time', without('updatedAt')],
    ['fields', 'a text that is null', broken({ text: null })],
    ['fields', 'a time as a number', broken({ updatedAt: NOW })],
    ['fields', 'inherited fields', Object.create(EMAILS)],
    ['task_name', 'a name of 121 characters', livingNote('a'.repeat(121), 'x', NOW)],
    ['task_name', 'a name of 121 emoji', livingNote('📚'.repeat(121), 'x', NOW)],
    ['task_name', 'a name with a space at the end', broken({ name: 'Reply to emails ' })],
    ['note', 'a text of 100,001 characters', livingNote('Plan', 'a'.repeat(100_001), NOW)],
    ['note', 'a text of 100,001 emoji', livingNote('Plan', '📚'.repeat(100_001), NOW)],
    ['key', "another task's key", broken({ key: 'plan the week' })],
    ['key', 'the name as typed instead of its key', broken({ key: 'Reply to emails' })],
    ['key', 'an empty key on a named note', broken({ key: '' })],
    ['timestamps', 'a time without milliseconds', broken({ updatedAt: '2026-12-19T15:00:00Z' })],
    ['timestamps', 'a time that is not a whole second', broken({ updatedAt: '2026-12-19T15:00:00.500Z' })],
    ['copied_to', 'a copy in something that is no session ID', broken({ copiedTo: 'session-1' })],
    ['copied_to', 'a copy in an empty ID', broken({ copiedTo: '' })],
    ['copied_to', 'a copy in a number', broken({ copiedTo: 7 })],
    ['copied_to', 'a copy marked as true', broken({ copiedTo: true })],
  ]

  it.each(BAD)('fails "%s": %s', (check, _what, input) => {
    expect(checkNoteRecord(input)).toEqual({ ok: false, check })
  })

  it('has a bad note for every check', () => {
    const checks: readonly NoteCheck[] = ['fields', 'task_name', 'note', 'key', 'timestamps', 'copied_to']
    expect(new Set(BAD.map(([check]) => check))).toEqual(new Set(checks))
  })

  it('checkStoredNotes keeps the ones that pass, emptied ones included, and names each failed check, never the note', () => {
    const emptied = livingNote('Plan', '', NOW)
    expect(checkStoredNotes([EMAILS, broken({ key: 'marker-9f3a' }), emptied, 'marker-9f3a'])).toEqual({
      notes: [EMAILS, emptied],
      failedChecks: ['key', 'fields'],
    })
  })
})
