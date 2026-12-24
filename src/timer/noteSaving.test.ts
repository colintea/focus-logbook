import { describe, expect, it } from 'vitest'
import { sessionOn, type SessionOptions } from '../testing/sessions.ts'
import type { NotesOnCard } from './cardNote.ts'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { type LivingNote, livingNote } from './notes.ts'
import {
  type BreakWrite,
  checkHandedNote,
  checkHandedChange,
  checkHandedWrite,
  decideNotes,
  handedNote,
  hasNotesToSave,
  neededForNotes,
  neededForTimer,
  notesNextTo,
  type NotesToSave,
  noteLeftToEmpty,
  noteToEmpty,
  withNotesRead,
  withStoredNotes,
} from './noteSaving.ts'
import { toSavedTimer } from './savedTimer.ts'
import { createTimerState } from './timer.ts'

// What one save writes of the notes, decided from what is stored at that
// moment (spec 3.5, 3.7; D-172, D-178), and what the timer has after it. The
// numbers are slice R6a's checks.

const NOW = Date.parse('2026-12-08T14:00:00Z')
const LATER = NOW + 60_000
const A = '00000000-0000-4000-8000-00000000000a'
const B = '00000000-0000-4000-8000-00000000000b'

const note = (name: string, text: string, copiedTo: string | null = null): LivingNote => livingNote(name, text, NOW, copiedTo)
const session = (id: string, taskName: string, options: SessionOptions = {}) => ({ ...sessionOn('2026-12-08', { taskName, ...options }), id })
const write = (sessionId: string, name: string, text: string, was = ''): BreakWrite => ({ sessionId, name, text, was })
const job = (some: Partial<NotesToSave>): NotesToSave => ({ notes: [], writes: [], empties: null, sessions: [], replacing: null, ...some })
const decide = (some: Partial<NotesToSave>, notes: readonly unknown[] = [], sessions: readonly unknown[] = []) => decideNotes(job(some), { notes, sessions }, LATER)

describe('a new timer that replaces a saved one that was never read (W2, D-176)', () => {
  /** That one, with "Read" waiting on a card that has the note of "Write". */
  const timer = (text: string, notesUnread = false) =>
    toSavedTimer({ ...createTimerState(ONLY_POMODORO), taskName: 'Read', noteName: 'Write', waiting: { name: 'Read', text, from: null, notesUnread, tagPicked: false, copiedTo: null } }, NOW)
  const replace = (record: unknown, notes: readonly LivingNote[], { notes: changed = [], here = notes }: { notes?: NotesToSave['notes']; here?: readonly LivingNote[] } = {}) =>
    decideNotes(job({ notes: changed, replacing: { notes: here } }), { notes, sessions: [], timer: record }, LATER)

  it('takes the words that waited there to their task’s note', () => {
    const [write, read] = [note('Write', 'Slides'), note('Read', 'Pages')]
    expect(neededForTimer(timer('Slides new'), LATER)).toEqual(['write', 'read'])
    const decided = replace(timer('Slides new'), [write, read])
    expect(decided.notes).toMatchObject([{ key: 'read', text: 'Pages\n\nnew' }])
    // The timer here gets that note as it is stored.
    const state = { ...createTimerState(ONLY_POMODORO), notes: [write, read] }
    expect(withStoredNotes(state, decided).notes).toEqual([write, decided.notes[0]])
    // Also one it had none of.
    expect(replace(timer('Slides new'), [write]).notes).toMatchObject([{ key: 'read', text: 'new' }])
    expect(withStoredNotes({ ...state, notes: [write] }, replace(timer('Slides new'), [write])).notes).toMatchObject([{ key: 'write' }, { key: 'read', text: 'new' }])
  })

  it('also next to what was written here for that task, and in a tab that couldn’t read the notes', () => {
    const [write, read] = [note('Write', 'Slides'), note('Read', 'Pages')]
    expect(replace(timer('Slides new'), [write, read], { notes: [{ note: note('Read', 'Pages here'), base: read }] }).notes).toMatchObject([{ key: 'read', text: 'Pages here\n\nnew' }])
    expect(decideNotes(job({ replacing: { notes: [], notesUnread: true } }), { notes: [write, read], sessions: [], timer: timer('Slides new') }, LATER).notes).toMatchObject([{ key: 'read', text: 'Pages\n\nnew' }])
    // Written over a note that couldn't be read then either: all of it, rather than nothing.
    expect(replace(timer('new', true), [write, read]).notes).toMatchObject([{ key: 'read', text: 'Pages\n\nnew' }])
  })

  it('writes nothing if no name waited there, nothing was written, or it can’t be read or fails a check', () => {
    const notes = [note('Write', 'Slides'), note('Read', 'Pages')]
    for (const record of [toSavedTimer(createTimerState(ONLY_POMODORO), NOW), timer('Slides'), undefined, { version: 5 }]) {
      expect(replace(record, notes).notes).toEqual([])
    }
    expect(neededForTimer(undefined, LATER)).toEqual([])
  })
})

describe('a living note next to the stored one (S4)', () => {
  it('replaces the version it was made from, and is written when there was none', () => {
    const base = note('Write', 'Slides')
    const changed = note('Write', 'Slides!')
    expect(decide({ notes: [{ note: changed, base }] }, [base]).notes).toEqual([changed])
    expect(decide({ notes: [{ note: changed, base: null }] }).notes).toEqual([changed])
  })

  it('is put under a stored one that is another version by now', () => {
    const elsewhere = note('Write', 'From another tab')
    for (const base of [note('Write', 'Slides'), null]) {
      expect(decide({ notes: [{ note: note('Write', 'Mine'), base }] }, [elsewhere]).notes).toMatchObject([{ text: 'From another tab\n\nMine', copiedTo: null }])
    }
  })

  it('a tab that could not read the notes only ever adds: never replaces, never empties (W6)', () => {
    const stored = note('Write', 'Slides')
    expect(decide({ notes: [{ note: note('Write', 'Mine'), base: undefined }] }, [stored]).notes).toMatchObject([{ text: 'Slides\n\nMine' }])
    expect(decide({ notes: [{ note: note('Write', ''), base: undefined }] }, [stored]).notes).toEqual([stored])
    expect(decide({ notes: [{ note: note('Write', 'Slides'), base: undefined }] }, [stored]).notes).toMatchObject([{ text: 'Slides' }])
  })

  it('a joined one is not cut at 5,000 (V4)', () => {
    const { notes } = decide({ notes: [{ note: note('Write', 'b'.repeat(5000)), base: undefined }] }, [note('Write', 'a'.repeat(5000))])
    expect(notes[0].text).toBe(`${'a'.repeat(5000)}\n\n${'b'.repeat(5000)}`)
  })

  it('a stored one that fails its checks counts as none', () => {
    const mine = note('Write', 'Mine')
    expect(decide({ notes: [{ note: mine, base: null }] }, [{ ...note('Write', 'Slides'), updatedAt: 'x' }]).notes).toEqual([mine])
  })

  it('asks for the notes and the sessions it goes by', () => {
    const some = job({ notes: [{ note: note('Write', 'x', A), base: null }], writes: [write(B, 'Write', 'x')], empties: note('', 'y', A) })
    expect(neededForNotes(some)).toEqual({ noteKeys: ['write', ''], sessionIds: [B, A] })
    expect(hasNotesToSave(some)).toBe(true)
    expect(hasNotesToSave(job({ sessions: [session(A, 'Write')] }))).toBe(false)
  })
})

describe('what was written in a break (B4)', () => {
  it.each<readonly [string, SessionOptions & { readonly taskName?: string }, string]>([
    ['its note is empty', {}, ''],
    ['its note is still what this tab stored', { note: 'Slides' }, 'Slides'],
    ['its name differs only in capitals', { taskName: 'WRITE' }, ''],
  ])('a stored session takes it when %s', (_when, options, was) => {
    const decided = decide({ writes: [write(A, 'Write', 'Slides and more', was)] }, [], [session(A, 'Write', options)])
    expect(decided.sessions).toMatchObject([{ id: A, note: 'Slides and more', changedAt: '2026-12-08T14:01:00.000Z' }])
    expect(decided.refused.size).toBe(0)
    expect(decided.sessionNotes.get(A)).toBe('Slides and more')
  })

  it.each<readonly [string, unknown]>([
    ['it was deleted', session(A, 'Write', { deleted: true })],
    ['it has another name', session(A, 'Read')],
    ['its note was changed elsewhere', session(A, 'Write', { note: 'Edited' })],
    ['it fails its checks', { ...session(A, 'Write'), focusedSeconds: 3 }],
  ])('but not when %s, and the save says so', (_when, stored) => {
    const text = 'Slides and more'
    const decided = decide({ notes: [{ note: note('Write', text, A), base: null }], writes: [write(A, 'Write', text, 'Slides')] }, [], [stored])
    expect(decided.sessions).toEqual([])
    expect([...decided.refused]).toEqual([A])
    // The words stay with the task, and no session is said to have a copy (V3).
    expect(decided.notes).toMatchObject([{ text, copiedTo: null }])
  })

  it('nor when it is not there at all', () => {
    expect([...decide({ writes: [write(A, 'Write', 'x')] }).refused]).toEqual([A])
  })

  it('written twice, it changes nothing the second time', () => {
    const decided = decide({ writes: [write(A, 'Write', 'Slides', '')] }, [], [session(A, 'Write', { note: 'Slides' })])
    expect(decided.sessions).toEqual([])
    expect(decided.refused.size).toBe(0)
  })

  it('a session saved now gets the whole of a note that was joined in the same save (N8)', () => {
    const decided = decide(
      { notes: [{ note: note('Write', 'Mine', A), base: undefined }], sessions: [session(A, 'Write', { note: 'Mine' }), session(B, 'Write', { note: 'Mine' })] },
      [note('Write', 'Stored')],
    )
    expect(decided.sessions).toMatchObject([
      { id: A, note: 'Stored\n\nMine' },
      { id: B, note: 'Mine' },
    ])
    expect(decided.notes).toMatchObject([{ text: 'Stored\n\nMine', copiedTo: A }])
  })
})

describe('which session has a copy (V3)', () => {
  it('is stored only if that one has exactly the text by then', () => {
    const mine = note('Write', 'Slides', A)
    const base = note('Write', 'Slide')
    const saved = (stored: unknown[]) => decide({ notes: [{ note: mine, base }] }, [base], stored).notes[0].copiedTo
    expect(saved([session(A, 'Write', { note: 'Slides' })])).toBe(A)
    expect(saved([session(A, 'Write', { note: 'Slide' })])).toBeNull()
    expect(saved([session(A, 'Write', { note: 'Slides', deleted: true })])).toBeNull()
    expect(saved([])).toBeNull()
  })

  it('a note that did not change keeps the one it says, also after that session’s copy was edited or deleted (C2)', () => {
    const stored = note('Write', 'Slides', A)
    const decided = decide({ notes: [{ note: stored, base: undefined }] }, [stored], [session(A, 'Write', { note: 'Edited' })])
    expect(decided.notes).toEqual([stored])
  })
})

describe('the note without a name (E1, E2)', () => {
  const loose = note('', 'Loose', A)

  it('is emptied once its session has exactly this text', () => {
    const decided = decide({ empties: loose }, [loose], [session(A, '', { note: 'Loose' })])
    expect(decided.notes).toMatchObject([{ key: '', text: '', copiedTo: null }])
  })

  it('in the same save as that session, or as its last words', () => {
    expect(decide({ empties: loose, notes: [{ note: loose, base: null }], sessions: [session(A, '', { note: 'Loose' })] }).notes).toMatchObject([{ text: '' }])
    const last = decide({ empties: loose, notes: [{ note: loose, base: note('', 'Loo') }], writes: [write(A, '', 'Loose', 'Loo')] }, [note('', 'Loo')], [session(A, '', { note: 'Loo' })])
    expect(last.notes).toMatchObject([{ text: '' }])
    expect(last.sessions).toMatchObject([{ note: 'Loose' }])
  })

  it.each<readonly [string, unknown[]]>([
    ['has other words', [session(A, '', { note: 'Loo' })]],
    ['was deleted', [session(A, '', { note: 'Loose', deleted: true })]],
    ['was never saved', []],
  ])('stays when that session %s, and goes with the next one', (_when, sessions) => {
    expect(decide({ empties: loose }, [loose], sessions).notes).toEqual([{ ...loose, copiedTo: null }])
  })

  it('stays when more was added to the stored one meanwhile', () => {
    const joined = note('', 'Loose\n\nmore', null)
    expect(decide({ empties: loose }, [joined], [session(A, '', { note: 'Loose' })]).notes).toEqual([])
  })

  it('is only the one a session got, with its break over, and nobody in it', () => {
    const state = { noteName: '', waiting: null, follows: null, notes: [loose] }
    expect(noteToEmpty(state)).toBe(loose)
    expect(noteToEmpty({ ...state, follows: A })).toBeNull()
    expect(noteToEmpty({ ...state, noteName: 'Write' })).toBeNull()
    expect(noteToEmpty({ ...state, notes: [note('', 'Loose')] })).toBeNull()
    expect(noteToEmpty({ ...state, notes: [note('', '', A)] })).toBeNull()
  })
})

describe('the timer after a save, and after the notes are read', () => {
  const state = (notes: readonly LivingNote[], some: Partial<NotesOnCard> = {}): NotesOnCard => ({ taskName: 'Write', noteName: 'Write', waiting: null, follows: null, notes, ...some })

  it('has a joined note as it is stored, and what was typed meanwhile in it (N8)', () => {
    const sent = note('Write', 'Mine')
    const now = note('Write', 'Stored\n\nMine')
    const saved = { stored: [{ sent, now }], refused: new Set<string>() }
    expect(withStoredNotes(state([sent]), saved).notes).toEqual([now])
    expect(withStoredNotes(state([note('Write', 'Mine and more')]), saved).notes).toMatchObject([{ text: 'Stored\n\nMine and more' }])
  })

  it('is the very same state when nothing was decided differently', () => {
    const sent = note('Write', 'Mine')
    const before = state([sent])
    expect(withStoredNotes(before, { stored: [{ sent, now: sent }], refused: new Set() })).toBe(before)
  })

  it('an emptied note you wrote in again meanwhile keeps what you wrote (E2)', () => {
    const sent = note('', 'Loose', A)
    const again = note('', 'Loose!')
    expect(withStoredNotes({ ...state([again]), noteName: '' }, { stored: [{ sent, now: note('', '') }], refused: new Set() }).notes).toEqual([again])
  })

  it('what is written while a name waits goes on in the whole of a joined note', () => {
    const waiting = { name: 'Read', text: 'Mine and more', from: 'Mine', notesUnread: true, tagPicked: false, copiedTo: B }
    const sent = note('Write', 'Mine')
    const after = withStoredNotes(state([sent], { waiting }), { stored: [{ sent, now: note('Write', 'Stored\n\nMine') }], refused: new Set([B]) })
    expect(after.waiting).toEqual({ ...waiting, from: 'Stored\n\nMine', text: 'Stored\n\nMine and more', notesUnread: false, copiedTo: null })
  })

  it('once the notes can be read, what was written here is added to them, and typing goes on (W6)', () => {
    const mine = note('Write', 'Mine')
    const read = [note('Write', 'Stored'), note('Read', 'Chapter 3')]
    const after = withNotesRead(state([mine], { notesUnread: true }), read, [{ note: mine, base: undefined }])
    expect(after.notesUnread).toBeUndefined()
    expect(after.notes).toMatchObject([{ text: 'Stored\n\nMine' }, { text: 'Chapter 3' }])
  })

  it('a handed-over note replaces only the version it was made from (S4)', () => {
    const stored = [note('Write', 'Stored')]
    expect(notesNextTo(stored, [{ note: note('Write', 'New'), base: stored[0] }])).toMatchObject([{ text: 'New' }])
    expect(notesNextTo(stored, [{ note: note('Write', 'New'), base: note('Write', 'Older') }])).toMatchObject([{ text: 'Stored\n\nNew' }])
    expect(notesNextTo(stored, [{ note: note('Write', ''), base: undefined }])).toBe(stored)
  })
})

describe('what another tab hands over is checked first (S3, V4)', () => {
  const good = note('Write', 'Slides', A)

  it('a note with the version it was made from, known or not, or none', () => {
    const base = note('Write', 'Slide')
    expect(checkHandedNote(structuredClone(handedNote({ note: good, base })))).toEqual({ ok: true, value: { note: good, base } })
    expect(checkHandedNote(structuredClone(handedNote({ note: good, base: null })))).toEqual({ ok: true, value: { note: good, base: null } })
    expect(checkHandedNote(structuredClone(handedNote({ note: good, base: undefined })))).toEqual({ ok: true, value: { note: good, base: undefined } })
    // A version that fails its checks counts as not known, so both notes are kept.
    expect(checkHandedNote({ note: good, madeFrom: { ...base, key: 'x' } })).toEqual({ ok: true, value: { note: good, base: undefined } })
  })

  it.each<readonly [string, unknown]>([
    ['fields', null],
    ['fields', 'Slides'],
    ['fields', { note: 5 }],
    ['fields', []],
    ['task_name', { note: { ...good, name: ' Write' } }],
    ['note', { note: { ...good, text: 'a'.repeat(100_001) } }],
    ['key', { note: { ...good, key: 'x' } }],
    ['timestamps', { note: { ...good, updatedAt: 'today' } }],
    ['copied_to', { note: { ...good, copiedTo: 'x' } }],
  ])('a note that fails the "%s" check is left out', (check, input) => {
    expect(checkHandedNote(input)).toEqual({ ok: false, check })
  })

  it('what was written in a break', () => {
    const written = write(A, 'Write', 'a'.repeat(100_000), 'x')
    expect(checkHandedWrite({ ...written, more: 1 })).toEqual({ ok: true, value: written })
    expect(checkHandedWrite({ ...written, sessionId: 'x' })).toEqual({ ok: false, check: 'session_id' })
    expect(checkHandedWrite({ ...written, name: 'a'.repeat(121) })).toEqual({ ok: false, check: 'task_name' })
    expect(checkHandedWrite({ ...written, text: 'a'.repeat(100_001) })).toEqual({ ok: false, check: 'note' })
    expect(checkHandedWrite({ ...written, was: 'a'.repeat(100_001) })).toEqual({ ok: false, check: 'note' })
    expect(checkHandedWrite({ ...written, was: undefined })).toEqual({ ok: false, check: 'fields' })
    expect(checkHandedWrite(undefined)).toEqual({ ok: false, check: 'fields' })
  })

  it('what a session was before it was renamed or deleted there (C6, D-179)', () => {
    const change = { sessionId: A, was: 'Write', note: 'Slides', empties: true }
    expect(checkHandedChange({ ...change, more: 1 })).toEqual({ ok: true, value: change })
    expect(checkHandedChange({ ...change, was: '', note: '' })).toEqual({ ok: true, value: { ...change, was: '', note: '' } })
    expect(checkHandedChange({ ...change, sessionId: 'x' })).toEqual({ ok: false, check: 'session_id' })
    expect(checkHandedChange({ ...change, was: 'a'.repeat(121) })).toEqual({ ok: false, check: 'task_name' })
    expect(checkHandedChange({ ...change, note: 'a'.repeat(100_001) })).toEqual({ ok: false, check: 'note' })
    for (const input of [undefined, null, 'Write', [], { ...change, note: 5 }, { ...change, empties: 'yes' }, { sessionId: A, was: 'Write', empties: true }]) {
      expect(checkHandedChange(input)).toEqual({ ok: false, check: 'fields' })
    }
  })
})

describe('a session that was renamed or deleted while it waited to be saved (C5, C6, D-179)', () => {
  const write = session(A, 'Report', { note: 'Slides!' })
  const card = { names: [''], sharesNote: null }
  const changed = { sessions: [{ sessionId: A, was: 'Write', note: 'Slides', empties: false }], card, notes: [note('Write', 'Slides', A)] }
  /** The save of `sessions`, next to these stored notes and sessions. */
  const save = (some: Partial<NotesToSave>, notes: readonly unknown[], around: readonly unknown[] = []) => decideNotes(job(some), { notes, sessions: [], around }, LATER)

  it('needs both names’ notes and every session; a save with nothing renamed or deleted doesn’t', () => {
    expect(neededForNotes(job({ sessions: [write], changed }))).toMatchObject({ noteKeys: ['write', 'report'], allSessions: true })
    expect(neededForNotes(job({ sessions: [write] }))).not.toHaveProperty('allSessions')
    expect(hasNotesToSave(job({ changed }))).toBe(true)
  })

  it('takes the note along by the same rules, and then what was written after the rename', () => {
    const living = note('Write', 'Slides', A)
    expect(save({ sessions: [write], changed }, [living]).notes).toMatchObject([{ key: 'report', text: 'Slides!', copiedTo: A }, { key: 'write', text: '' }])
    // Another session has the old name: that task's note stays, as it was at the rename.
    expect(save({ sessions: [write], changed }, [living], [session(B, 'Write')]).notes).toMatchObject([{ key: 'report', text: 'Slides!' }])
    // So with the task on the card.
    expect(save({ sessions: [write], changed: { ...changed, card: { names: ['Write'], sharesNote: null } } }, [living]).notes).toMatchObject([{ key: 'report', text: 'Slides!' }])
  })

  it('a delete empties it, and says so for Undo; two that go together count for each other until they are gone', () => {
    const living = note('Write', 'Slides', A)
    const gone = { ...session(A, 'Write', { note: 'Slides' }), deleted: true, changedAt: '2026-12-08T14:00:30.000Z' }
    const other = { ...session(B, 'Write'), deleted: true, changedAt: gone.changedAt }
    const deletes = { ...changed, sessions: [{ ...changed.sessions[0], empties: true }, { sessionId: B, was: 'Write', note: '', empties: true }] }
    const one = save({ sessions: [gone], changed: deletes }, [living])
    expect(one.notes).toMatchObject([{ key: 'write', text: '' }])
    expect(one.emptied.get(A)).toMatchObject({ text: 'Slides' })
    const both = save({ sessions: [gone, other], changed: deletes }, [living])
    expect(both.notes).toMatchObject([{ key: 'write', text: '' }])
    expect([...both.emptied].map(([id, { text }]) => [id, text])).toEqual(expect.arrayContaining([[A, 'Slides'], [B, 'Slides']]))
    expect(save({ sessions: [gone], changed: deletes }, [living], [session(B, 'Write')]).notes).toEqual([])
    // Its task was on the card at the delete, wherever the card is now.
    expect(save({ sessions: [gone], changed }, [living]).notes).toEqual([])
    // Written in since the delete: those words stay.
    expect(save({ sessions: [gone], changed: deletes }, [{ ...living, text: 'More', updatedAt: '2026-12-08T14:00:31.000Z' }]).notes).toEqual([])
  })
})

describe('the note without a name after Work on this again (W2, D-179)', () => {
  const its = note('', 'Ask Sam', A)
  const state = { noteName: 'Write', waiting: null, follows: null, notes: [its] }

  it('is emptied like one on the card once its session has it, and only then', () => {
    expect(noteLeftToEmpty(state)).toEqual(its)
    expect(noteLeftToEmpty({ ...state, follows: A })).toBeNull()
    expect(noteLeftToEmpty({ ...state, notes: [note('', 'Ask Sam')] })).toBeNull()
    // On the card, noteToEmpty decides.
    expect(noteLeftToEmpty({ ...state, noteName: '' })).toBeNull()
  })
})
