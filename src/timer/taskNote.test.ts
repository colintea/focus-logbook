import { describe, expect, it } from 'vitest'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { sessionOn, type SessionOptions } from '../testing/sessions.ts'
import { type LivingNote, livingNote } from './notes.ts'
import { toSavedTimer } from './savedTimer.ts'
import type { SessionRecord } from './session.ts'
import { type AroundSession, type CardNames, cardNames, cardNamesIn, countingNamed, notesWithChange } from './taskNote.ts'
import { createTimerState, type TimerState } from './timer.ts'

// What a change to a finished session does to its task's living note (spec
// 3.5; D-148, D-178, D-179), as pure rules over what is stored around it. The
// numbers are slice R6b's checks. Through storage and between tabs:
// storage/finishedRows.test.ts.

const NOW = Date.parse('2026-12-08T14:00:00Z')
const LATER = '2026-12-08T14:01:00.000Z'
const then = Date.parse(LATER)

const session = (taskName: string, options: SessionOptions = {}, localDate = '2026-12-08'): SessionRecord => sessionOn(localDate, { taskName, ...options })
const note = (name: string, text: string, copiedTo: string | null = null): LivingNote => livingNote(name, text, NOW, copiedTo)
const EMPTY_CARD: CardNames = { names: [''], sharesNote: null }
const onCard = (...names: string[]): CardNames => ({ names, sharesNote: null })

/** The living notes that a change writes, by key, and the one Undo needs. */
function changed(before: SessionRecord, change: Partial<SessionRecord>, around: Partial<AroundSession> = {}) {
  const { notes, emptied } = notesWithChange(before, { ...before, ...change }, { others: [], notes: [], card: EMPTY_CARD, emptied: null, ...around }, then)
  return { texts: Object.fromEntries(notes.map(({ key, text }) => [key, text])), notes, emptied }
}

const OLDER = session('Write', { note: 'Draft' }, '2026-12-07')
const NEWEST = session('Write', { note: 'Slides' })
const LIVING = note('Write', 'Slides', NEWEST.id)

describe('a rename (L1, L2, L7)', () => {
  it('takes the note along if nothing else has the old name, with the session it was copied to', () => {
    const { notes, texts } = changed(NEWEST, { taskName: 'Report' }, { notes: [LIVING] })
    expect(texts).toEqual({ report: 'Slides', write: '' })
    expect(notes[0]).toEqual({ key: 'report', name: 'Report', text: 'Slides', updatedAt: LATER, copiedTo: NEWEST.id })
  })

  it.each<[string, Partial<AroundSession>]>([
    ['another session has the old name', { others: [OLDER] }],
    ['another session has it in other capitals', { others: [{ ...OLDER, taskName: 'WRITE' }] }],
    ['the task is on the card', { card: onCard('write') }],
    ['the note on the card is that one, while another name is typed', { card: onCard('Writ', 'Write') }],
    ['the new task has a note', { notes: [LIVING, note('Report', 'Numbers')] }],
  ])('changes no living note if %s', (_why, around) => {
    expect(changed(NEWEST, { taskName: 'Report' }, { notes: [LIVING], ...around }).notes).toEqual([])
  })

  it('goes over a note that was emptied, and one of only spaces', () => {
    for (const text of ['', ' \n']) {
      expect(changed(NEWEST, { taskName: 'Report' }, { notes: [LIVING, note('Report', text)] }).texts).toEqual({ report: 'Slides', write: '' })
    }
  })

  it('in other capitals it is the same task: its note keeps all but the name, also on the card and with other sessions', () => {
    const { notes } = changed(NEWEST, { taskName: 'WRITE' }, { notes: [LIVING], others: [OLDER], card: onCard('Write') })
    expect(notes).toEqual([{ ...LIVING, name: 'WRITE', updatedAt: LATER }])
  })

  it('without an old name, or without a note, there is nothing to take', () => {
    expect(changed(session('', { note: 'Ask Sam' }), { taskName: 'Write' }, { notes: [note('', 'Ask Sam')] }).notes).toEqual([])
    expect(changed(NEWEST, { taskName: 'Report' }).notes).toEqual([])
    expect(changed(NEWEST, { taskName: 'Report' }, { notes: [note('Write', '')] }).notes).toEqual([])
  })
})

describe('a note (L3, L4, L7)', () => {
  it('of the newest session with the same text changes both, and stays that session’s copy', () => {
    expect(changed(NEWEST, { note: 'Slides!' }, { notes: [LIVING], others: [OLDER] }).notes).toEqual([livingNote('Write', 'Slides!', then, NEWEST.id)])
  })

  it('keeps the name as the living note has it', () => {
    expect(changed({ ...NEWEST, taskName: 'write' }, { note: 'Slides!' }, { notes: [LIVING] }).notes).toMatchObject([{ name: 'Write' }])
  })

  it('of a task that never had a living one becomes it; an emptied one counts as the same as none', () => {
    expect(changed(NEWEST, { note: 'Slides!' }).texts).toEqual({ write: 'Slides!' })
    expect(changed({ ...NEWEST, note: '' }, { note: 'New' }, { notes: [note('Write', '')] }).texts).toEqual({ write: 'New' })
  })

  it.each<[string, SessionRecord, Partial<AroundSession>]>([
    ['an older session', OLDER, { notes: [LIVING], others: [NEWEST] }],
    ['an older session with the living note’s text', { ...OLDER, note: 'Slides' }, { notes: [LIVING], others: [NEWEST] }],
    ['the newest one, when the living note says something else', NEWEST, { notes: [note('Write', 'Newer')] }],
    ['the newest one, when the living note was emptied', NEWEST, { notes: [note('Write', '')] }],
    ['one without a name, when its break isn’t on', session('', { note: 'Ask Sam' }), { notes: [note('', 'Ask Sam')] }],
  ])('of %s changes only that session', (_which, before, around) => {
    expect(changed(before, { note: 'Other' }, around).notes).toEqual([])
  })

  it('without a name it is the card’s while its break is on (L4)', () => {
    const nameless = session('', { note: 'Ask Sam' })
    const card: CardNames = { names: [''], sharesNote: nameless.id }
    expect(changed(nameless, { note: 'Ask Sam now' }, { notes: [note('', 'Ask Sam', nameless.id)], card }).notes).toEqual([livingNote('', 'Ask Sam now', then, nameless.id)])
    // Another session's break.
    expect(changed(nameless, { note: 'x' }, { notes: [note('', 'Ask Sam')], card: { names: [''], sharesNote: OLDER.id } }).notes).toEqual([])
  })
})

describe('a delete and Undo (L5, L6, L7)', () => {
  it('empties the note with the task’s last session, and Undo brings it back as it was', () => {
    const gone = changed(NEWEST, { deleted: true }, { notes: [LIVING] })
    expect(gone.notes).toEqual([livingNote('Write', '', then)])
    expect(gone.emptied).toEqual(LIVING)
    const back = changed({ ...NEWEST, deleted: true }, { deleted: false }, { notes: gone.notes, emptied: gone.emptied })
    expect(back).toMatchObject({ notes: [{ ...LIVING, updatedAt: LATER }], emptied: null })
  })

  it.each<[string, Partial<AroundSession>]>([
    ['another session is left', { others: [OLDER] }],
    ['the task is on the card', { card: onCard('WRITE') }],
  ])('leaves it when %s', (_why, around) => {
    expect(changed(NEWEST, { deleted: true }, { notes: [LIVING], ...around })).toMatchObject({ notes: [], emptied: null })
  })

  it('a note that only the deleted session had stays the task’s, if the task has more', () => {
    expect(changed(NEWEST, { deleted: true }, { others: [OLDER] }).notes).toEqual([livingNote('Write', 'Slides', then, NEWEST.id)])
    // A newer one has its own.
    expect(changed(OLDER, { deleted: true }, { others: [NEWEST] }).notes).toEqual([])
    // Nobody is left who could ask for it.
    expect(changed(NEWEST, { deleted: true }).notes).toEqual([])
  })

  it('without a name, only a note that is exactly that session’s goes, and not from the card', () => {
    const nameless = session('', { note: 'Ask Sam' })
    const its = note('', 'Ask Sam', nameless.id)
    expect(changed(nameless, { deleted: true }, { notes: [its], card: onCard('Write') }).texts).toEqual({ '': '' })
    expect(changed(nameless, { deleted: true }, { notes: [its] }).notes).toEqual([])
    expect(changed(nameless, { deleted: true }, { notes: [note('', 'Later')], card: onCard('Write') }).notes).toEqual([])
  })

  it('Undo writes over no note written since, and brings nothing back that wasn’t emptied', () => {
    const deleted = { ...NEWEST, deleted: true }
    expect(changed(deleted, { deleted: false }, { notes: [note('Write', 'New')], emptied: LIVING }).notes).toEqual([])
    expect(changed(deleted, { deleted: false }, { notes: [note('Write', '')] }).notes).toEqual([])
  })

  it('renamed while it was deleted, its note comes back under that name, or under the old one if that has a note', () => {
    const deleted = { ...NEWEST, taskName: 'Report', deleted: true }
    expect(changed(deleted, { deleted: false }, { notes: [note('Write', '')], emptied: LIVING }).texts).toEqual({ report: 'Slides' })
    expect(changed(deleted, { deleted: false }, { notes: [note('Write', ''), note('Report', 'Numbers')], emptied: LIVING }).texts).toEqual({ write: 'Slides' })
    expect(changed(deleted, { deleted: false }, { notes: [note('Write', 'New'), note('Report', 'Numbers')], emptied: LIVING }).notes).toEqual([])
  })

  it('what changes in a deleted session changes no living note', () => {
    const deleted = { ...NEWEST, deleted: true }
    expect(changed(deleted, { note: 'x', taskName: 'Report' }, { notes: [LIVING] }).notes).toEqual([])
  })
})

describe('more than one change at once', () => {
  it('a new name first, then the note under it, then the delete', () => {
    expect(changed(NEWEST, { taskName: 'Report', note: 'Slides!' }, { notes: [LIVING] }).texts).toEqual({ report: 'Slides!', write: '' })
    const gone = changed(NEWEST, { taskName: 'Report', note: 'Slides!', deleted: true }, { notes: [LIVING] })
    expect(gone.texts).toEqual({ report: '', write: '' })
    expect(gone.emptied).toMatchObject({ name: 'Report', text: 'Slides!' })
  })
})

describe('the name on the card (C3)', () => {
  const state = (some: Partial<TimerState>): TimerState => ({ ...createTimerState(ONLY_POMODORO), ...some })
  const waiting = { name: 'Read', text: '', from: '', notesUnread: false, tagPicked: false, copiedTo: null }

  it('is the one typed, the one its note belongs to, and the one that waits', () => {
    expect(cardNames(state({ taskName: 'Rea', noteName: 'Write' }))).toEqual({ names: ['Rea', 'Write'], sharesNote: null })
    expect(cardNames(state({ taskName: 'Re', noteName: 'Write', waiting })).names).toEqual(['Re', 'Write', 'Read'])
  })

  it('shares its note with the session its break follows, only without a name', () => {
    expect(cardNames(state({ follows: NEWEST.id })).sharesNote).toBe(NEWEST.id)
    expect(cardNames(state({ taskName: 'Write', noteName: 'Write', follows: NEWEST.id })).sharesNote).toBeNull()
    expect(cardNames(state({ follows: NEWEST.id, taskName: 'Read', waiting })).sharesNote).toBeNull()
  })

  it('is read from the saved timer, checked as on load: one that fails counts as an empty card', () => {
    const saved = toSavedTimer(state({ taskName: 'Write', noteName: 'Write' }), NOW)
    expect(cardNamesIn(saved, then).names).toEqual(['Write', 'Write'])
    for (const broken of [undefined, null, { version: 5 }, { ...saved, state: { ...saved.state, taskName: 5 } }]) {
      expect(cardNamesIn(broken, then)).toEqual({ names: [''], sharesNote: null })
    }
  })
})

describe('the sessions that count (C2)', () => {
  it('are those with one of the names, in any capitals, without deleted ones and ones that fail their checks', () => {
    const upper = session('WRITE')
    const records = [OLDER, upper, session('Read'), { ...NEWEST, deleted: true }, { ...session('Write'), focusedSeconds: 1 }, null, 'Write', { taskName: 5 }]
    expect(countingNamed(records, ['write', 'Report'])).toEqual([OLDER, upper])
  })

  it('one saved before sessions had names has none', () => {
    const { taskName: _taskName, note: _note, deleted: _deleted, changedAt: _changedAt, ...old } = session('')
    expect(countingNamed([old], [''])).toMatchObject([{ id: old.id, taskName: '' }])
    expect(countingNamed([old], ['Write'])).toEqual([])
  })
})
