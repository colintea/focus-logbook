import { describe, expect, it } from 'vitest'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { sessionOn, type SessionOptions } from '../testing/sessions.ts'
import { AZ_104, READING_DELETED, tagRecord } from '../testing/tags.ts'
import { hasNote, noteOnCard, notesWithWaiting, putTaskOnCard, withNotesAround, withRowNote } from './cardNote.ts'
import { type LivingNote, livingNote } from './notes.ts'
import type { SessionRecord } from './session.ts'
import type { Tag } from './tags.ts'
import { type NameEdit, type NameEvent, nameStep, runNameStep } from './taskName.ts'
import type { TimerAction } from './display.ts'
import { createTimerStore } from './timerStore.ts'

// Spec 3.5, 3.7 and 14, "Task names and notes" (D-147, D-169, D-172, D-178):
// whose note is on the card, what a name that waits does, what each session
// copies, and a note without a name. All of it on the timer store, without
// storage. The numbers are slice R6a's checks; K1 to K10 are slice R17's (D-196).

const MINUTE = 60_000
/** Tuesday 2026-12-08, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-08T14:00:00Z')
const READING = tagRecord(4, 'Reading')
const TAGS: readonly Tag[] = [AZ_104, READING]

const idOf = (count: number): string => `00000000-0000-4000-8000-${String(count).padStart(12, '0')}`

interface CardOptions {
  /** The saved sessions, or null while they can't be read. */
  readonly sessions?: readonly SessionRecord[] | null
  readonly notes?: readonly LivingNote[]
  readonly notesUnread?: boolean
}

/** The card as its screen runs it, on a clock the test moves, with what a name is looked up in. */
function card({ sessions = [], notes = [], notesUnread = false }: CardOptions = {}) {
  const clock = { now: T0 }
  let ids = 0
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => idOf(++ids) }))
  store.setTagsInUse(TAGS)
  store.load(null, ONLY_POMODORO, { notes, notesUnread, earlier: { sessions: [], tags: [] } })
  let edit: NameEdit | null = null
  const page = {
    store,
    clock,
    /** The saved sessions; the ones that end here are added, as the session log adds the ones it hasn't read back yet. */
    saved: sessions,
    state: () => store.getSnapshot().state,
    records: () => store.getSnapshot().records,
    note: () => noteOnCard(page.state()),
    /** The living note of a task, or undefined if it never had one. */
    noteOf: (name: string) => page.state().notes.find(({ key }) => key === name.toLowerCase())?.text,
    earlier: () => ({ sessions: page.saved === null ? null : [...page.saved, ...page.records()], tags: TAGS }),
    send(event: NameEvent): void {
      const { state, view } = store.getSnapshot()
      const step = nameStep(edit, event, { name: state.taskName, mode: view.mode })
      edit = step.edit
      runNameStep(store, step, page.earlier())
    },
    /** Types a name letter by letter, without finishing it. */
    type(name: string): void {
      page.send({ type: 'focus' })
      for (let length = 0; length <= name.length; length++) {
        page.send({ type: 'type', text: name.slice(0, length) })
      }
    },
    enter(name: string): void {
      page.type(name)
      page.send({ type: 'enter' })
    },
    /** What the note says now, with the cursor in it. */
    write(text: string): void {
      page.send({ type: 'leave', focusMoved: true })
      store.holdNote(true)
      store.setNote(text)
    },
    leave(): void {
      store.holdNote(false)
    },
    press: (action: TimerAction) => store.act(action),
    passes(minutes: number): void {
      clock.now += minutes * MINUTE
      store.tick()
    },
    /** A whole focus session, from Start to zero. */
    session(): SessionRecord {
      store.act('start')
      page.passes(25)
      return page.records()[page.records().length - 1]
    },
    /** The sessions or the notes can be read at last: the name that waits is looked up. */
    readable(read: { readonly sessions?: readonly SessionRecord[]; readonly notes?: readonly LivingNote[] }): void {
      page.saved = read.sessions ?? page.saved
      if (read.notes !== undefined) {
        const { notes: stored } = read
        store.changeNotes((state) => withNotesAround({ ...state, notesUnread: undefined }, stored, stored))
      }
      store.finishName(page.earlier())
    },
  }
  return page
}

const earlierSession = (taskName: string, options: SessionOptions = {}): SessionRecord => sessionOn('2026-12-01', { taskName, ...options })
const noteOf = (name: string, text: string, copiedTo: string | null = null): LivingNote => livingNote(name, text, T0, copiedTo)

describe('whose note is on the card', () => {
  it('a finished name brings its note and its tag, together (N1)', () => {
    const page = card({ sessions: [earlierSession('Write', { tagId: READING.id })], notes: [noteOf('Write', 'Slides')] })
    page.enter('write ')
    expect(page.state()).toMatchObject({ taskName: 'write', noteName: 'write', tagId: READING.id })
    expect(page.note()).toBe('Slides')
    expect(page.store.getSnapshot().announcement).toBe('Reading chosen')
  })

  it.each<readonly [string, (page: ReturnType<typeof card>) => void]>([
    ['Enter', (page) => page.send({ type: 'enter' })],
    ['leaving the field', (page) => page.send({ type: 'leave', focusMoved: true })],
    [
      'Start, with the cursor still in the field',
      (page) => {
        page.press('start')
        page.send({ type: 'started' })
      },
    ],
  ])('%s finishes it, and nothing before that (N1)', (_how, finish) => {
    const page = card({ sessions: [earlierSession('Reply', { tagId: READING.id }), earlierSession('Reply to Dana')], notes: [noteOf('Reply', 'one'), noteOf('Reply to Dana', 'two')] })
    page.type('Reply to Dana')
    expect(page.state()).toMatchObject({ taskName: 'Reply to Dana', noteName: '', tagId: null })
    expect(page.note()).toBe('')
    finish(page)
    expect(page.state()).toMatchObject({ noteName: 'Reply to Dana', tagId: null })
    expect(page.note()).toBe('two')
  })

  it('an emptied name leaves the task its note, and starts with none', () => {
    const page = card({ sessions: [earlierSession('Write')], notes: [noteOf('Write', 'Slides')] })
    page.enter('Write')
    page.enter('')
    expect([page.note(), page.noteOf('write')]).toEqual(['', 'Slides'])
  })

  it('the note stays with a task that has finished sessions (N3)', () => {
    const page = card({ sessions: [earlierSession('Write'), earlierSession('Read')], notes: [noteOf('Write', 'Slides'), noteOf('Read', 'Chapter 3')] })
    page.enter('Write')
    page.write('Slides\nfor Friday')
    page.enter('Read')
    expect(page.note()).toBe('Chapter 3')
    expect(page.noteOf('write')).toBe('Slides\nfor Friday')
  })

  it('also when its only session just finished here, and is not in the list yet (N3)', () => {
    const page = card()
    page.enter('Write')
    page.write('Slides')
    page.session()
    page.enter('Read')
    expect(page.note()).toBe('')
    expect(page.noteOf('write')).toBe('Slides')
    expect(page.noteOf('read')).toBeUndefined()
  })

  it('a deleted session does not count (N3)', () => {
    const page = card({ sessions: [earlierSession('Write', { deleted: true })], notes: [noteOf('Write', 'Slides')] })
    page.enter('Write')
    page.enter('Read')
    expect(page.note()).toBe('Slides')
    expect(page.noteOf('write')).toBe('')
  })

  it('from a task without sessions it comes along, under the note the new task has (N4)', () => {
    const page = card({ sessions: [earlierSession('Read')], notes: [noteOf('Read', 'Chapter 3')] })
    page.enter('Write')
    page.write('Slides')
    page.enter('Plan')
    expect([page.note(), page.noteOf('write')]).toEqual(['Slides', ''])
    page.enter('Read')
    expect([page.note(), page.noteOf('plan')]).toEqual(['Chapter 3\n\nSlides', ''])
  })

  it('and so does a note written before there was a name (N4)', () => {
    const page = card({ sessions: [earlierSession('Read')], notes: [noteOf('Read', 'Chapter 3')] })
    page.write('Ask Dana')
    page.enter('Read')
    expect([page.note(), page.noteOf('')]).toEqual(['Chapter 3\n\nAsk Dana', ''])
  })

  it('a task that never had a living note starts with the one of its newest session that has one; an emptied one is empty (N5)', () => {
    const sessions = [
      earlierSession('Write', { note: 'older', start: '2026-12-01T15:00:00.000Z' }),
      earlierSession('Write', { note: 'newer', start: '2026-12-02T15:00:00.000Z' }),
      earlierSession('Write', { note: 'deleted', start: '2026-12-03T15:00:00.000Z', deleted: true }),
      earlierSession('Write', { note: ' ', start: '2026-12-04T15:00:00.000Z' }),
    ]
    const page = card({ sessions })
    page.enter('Write')
    expect(page.note()).toBe('newer')
    // That session has exactly this text already, and the next one gets it too (C2, D-196).
    expect(page.session().note).toBe('newer')

    const emptied = card({ sessions, notes: [noteOf('Write', '')] })
    emptied.enter('Write')
    expect(emptied.note()).toBe('')
  })

  it('the same name again, or one that differs only in capitals or spaces at its ends, moves nothing (N6)', () => {
    const page = card({ notes: [noteOf('Write', 'Slides')] })
    page.enter('Write')
    const { notes } = page.state()
    for (const name of ['Write', 'WRITE', ' write ']) {
      page.enter(name)
      expect(page.state().notes).toBe(notes)
      expect(page.note()).toBe('Slides')
    }
    page.type('Write now')
    page.send({ type: 'escape' })
    expect(page.state()).toMatchObject({ taskName: 'write', notes })
  })

  it('a note that comes along is never added to itself (N7)', () => {
    const page = card({ sessions: [earlierSession('Read')], notes: [noteOf('Read', 'Ask Dana\nChapter 3')] })
    page.write('Ask Dana')
    page.enter('Read')
    expect(page.note()).toBe('Ask Dana\nChapter 3')
    page.enter('')
    page.write('Before\nAsk Dana\nChapter 3\nAfter')
    page.enter('Read')
    expect(page.note()).toBe('Before\nAsk Dana\nChapter 3\nAfter')
  })
})

describe('a name that waits, because the sessions or the notes can not be read', () => {
  it('the tag and the note on the card stay, and it is looked up once both can be read (W1)', () => {
    const page = card({ sessions: null, notes: [noteOf('', 'Loose'), noteOf('Read', 'Chapter 3')] })
    page.store.setTag(AZ_104.id)
    page.enter('Read')
    expect(page.state()).toMatchObject({ taskName: 'Read', noteName: '', tagId: AZ_104.id, waiting: { name: 'Read', text: 'Loose' } })
    page.readable({ sessions: [earlierSession('Read', { tagId: READING.id })] })
    expect(page.state()).toMatchObject({ noteName: 'Read', tagId: READING.id, waiting: null })
    expect(page.note()).toBe('Chapter 3\n\nLoose')
  })

  it('what was written since goes under the new task’s note, and the old one keeps what it had (W3)', () => {
    const old = noteOf('Write', 'Slides\nfor Friday')
    const page = card({ notes: [old, noteOf('Read', 'Chapter 3')], sessions: [earlierSession('Write'), earlierSession('Read')] })
    page.enter('Write')
    page.saved = null
    page.enter('Read')
    page.write('Slides\npage 40\nfor Friday')
    page.readable({ sessions: [earlierSession('Write'), earlierSession('Read')] })
    expect([page.note(), page.noteOf('write')]).toEqual(['Chapter 3\n\npage 40', 'Slides\nfor Friday'])
  })

  it('with nothing written, neither changes (W3)', () => {
    const notes = [noteOf('Write', 'Slides'), noteOf('Read', 'Chapter 3')]
    const page = card({ notes, sessions: [earlierSession('Write'), earlierSession('Read')] })
    page.enter('Write')
    page.saved = null
    page.enter('Read')
    page.readable({ sessions: [earlierSession('Write'), earlierSession('Read')] })
    expect(page.state().notes).toEqual(notes)
    expect(page.note()).toBe('Chapter 3')
  })

  it('back at the first name, everything written is that task’s (W4)', () => {
    const page = card({ notes: [noteOf('Write', 'Slides')], sessions: [earlierSession('Write')] })
    page.enter('Write')
    page.saved = null
    page.enter('Read')
    page.write('Slides\nfor Friday')
    page.enter('Plan')
    page.write('Slides\nfor Friday\nand Monday')
    page.enter('write')
    expect(page.state().waiting).toBeNull()
    expect(page.note()).toBe('Slides\nfor Friday\nand Monday')
    expect(page.state().notes).toHaveLength(1)
  })

  it('while another name is typed over it, nothing is looked up for either (N1)', () => {
    const page = card({ sessions: null, notes: [noteOf('Read', 'Chapter 3')] })
    page.enter('Read')
    page.write('mine')
    page.type('Rea')
    expect(page.state()).toMatchObject({ taskName: 'Rea', waiting: { name: 'Read', text: 'mine' } })
    page.saved = [earlierSession('Read')]
    page.send({ type: 'type', text: 'Read' })
    page.send({ type: 'enter' })
    expect(page.note()).toBe('Chapter 3\n\nmine')
  })

  it('a tag picked meanwhile is not replaced, also when it is the one that was there; one picked for another name does not count (W5)', () => {
    const sessions = [earlierSession('Read', { tagId: READING.id })]
    const picked = card({ sessions: null })
    picked.store.setTag(AZ_104.id)
    picked.enter('Read')
    picked.store.setTag(AZ_104.id)
    picked.readable({ sessions })
    expect(picked.state().tagId).toBe(AZ_104.id)

    const none = card({ sessions: null })
    none.enter('Read')
    none.store.setTag(AZ_104.id)
    none.store.setTag(null)
    none.readable({ sessions })
    expect(none.state().tagId).toBeNull()

    const other = card({ sessions: null })
    other.enter('Plan')
    other.store.setTag(AZ_104.id)
    other.enter('Read')
    other.readable({ sessions })
    expect(other.state().tagId).toBe(READING.id)
  })

  it('a deleted tag never comes back', () => {
    const page = card({ sessions: null })
    page.enter('Read')
    page.readable({ sessions: [earlierSession('Read', { tagId: READING_DELETED.id })] })
    expect(page.state().tagId).toBeNull()
  })

  it('in a tab that could not read the notes, its text goes under the stored one (W6)', () => {
    const page = card({ notesUnread: true })
    page.write('mine')
    page.enter('Read')
    page.write('mine\nand more')
    page.readable({ notes: [noteOf('', 'Loose\n\nmine'), noteOf('Read', 'Chapter 3')], sessions: [earlierSession('Read')] })
    expect([page.note(), page.noteOf('')]).toEqual(['Chapter 3\n\nLoose\n\nmine\nand more', ''])
  })

  it('a session that ends meanwhile copies what was written since, not the old task’s words (W3, C1)', () => {
    const page = card({ notes: [noteOf('Write', 'Slides')], sessions: [earlierSession('Write')] })
    page.enter('Write')
    page.saved = null
    page.enter('Read')
    page.write('Slides\npage 40')
    expect(page.session()).toMatchObject({ taskName: 'Read', note: 'page 40' })
    page.press('skip')
    expect(page.session().note).toBe('page 40')
    page.readable({ sessions: [earlierSession('Write')] })
    expect([page.note(), page.noteOf('write')]).toEqual(['page 40', 'Slides'])
  })

  it('when another timer takes its place, what was written stays with its task (W3)', () => {
    const notes = [noteOf('Write', 'Slides')]
    const waiting = { name: 'Read', text: 'Slides\npage 40', from: 'Slides', notesUnread: false, tagPicked: false, copiedTo: null }
    expect(notesWithWaiting({ noteName: 'Write', waiting, notes }, T0)).toEqual([...notes, noteOf('Read', 'page 40')])
    expect(notesWithWaiting({ noteName: 'Write', waiting: { ...waiting, text: 'Slides' }, notes }, T0)).toBe(notes)
  })

  it('words that were added to the old note elsewhere are not taken for something you took out (W6)', () => {
    const known = [noteOf('Write', 'Slides')]
    const state = { taskName: 'Read', noteName: 'Write', follows: null, notes: known, waiting: { name: 'Read', text: 'Slides\npage 40', from: null, notesUnread: false, tagPicked: false, copiedTo: null } }
    const next = withNotesAround(state, known, [noteOf('Write', 'Slides\n\nAsk Dana')])
    expect(next.waiting).toMatchObject({ from: 'Slides\n\nAsk Dana', text: 'Slides\npage 40\n\nAsk Dana' })
  })
})

describe('each session’s copy', () => {
  it('has the note as it ends, if it has text, changed since the last copy or not (C1, C2, D-196)', () => {
    const page = card()
    page.enter('Write')
    page.write('Slides')
    expect(page.session().note).toBe('Slides')
    page.press('skip')
    expect(page.session().note).toBe('Slides')
    page.press('skip')
    page.write('Slides!')
    expect(page.session().note).toBe('Slides!')
  })

  it('goes by which session has a copy, not by comparing texts: the same text typed again is a change (C1)', () => {
    const page = card()
    page.enter('Write')
    page.write('Slides')
    page.session()
    page.press('skip')
    page.write('Slides!')
    page.write('Slides')
    expect(page.session().note).toBe('Slides')
  })

  it.each(['', '  \n'])('a note of only spaces is no note: %j (C1)', (text) => {
    const page = card()
    page.write(text)
    expect(hasNote(page.state())).toBe(false)
    expect(page.session().note).toBe('')
  })

  it('stopping under 15 minutes copies nothing and leaves the note alone, and so does its Undo (C3)', () => {
    const page = card()
    page.enter('Write')
    page.write('Slides')
    const { notes } = page.state()
    page.press('start')
    page.passes(14)
    page.store.stopWithUndo()
    expect(page.records()).toEqual([])
    expect(page.state().notes).toBe(notes)
    page.write('Slides\nmore')
    expect(page.store.undoStop()).toBe(true)
    expect(page.note()).toBe('Slides\nmore')
    page.press('resume')
    page.passes(11)
    expect(page.records()).toMatchObject([{ note: 'Slides\nmore' }])
  })

  it('one that ends while you type gets the text as it is then, and the letter after it is written in its break (C4)', () => {
    const page = card()
    page.enter('Write')
    page.press('start')
    page.clock.now += 20 * MINUTE
    page.write('Slides')
    page.clock.now += 6 * MINUTE
    page.write('Slides!')
    expect(page.records()).toMatchObject([{ note: 'Slides' }])
    expect(page.state()).toMatchObject({ timer: { mode: 'short_break' }, follows: page.records()[0].id })
    expect(page.note()).toBe('Slides!')
  })

  it('one that ends while its name is being typed gets nothing of the old task’s note', () => {
    const page = card({ sessions: [earlierSession('Write')], notes: [noteOf('Write', 'Slides')] })
    page.enter('Write')
    page.press('start')
    page.type('Read')
    page.passes(25)
    expect(page.records()).toMatchObject([{ taskName: 'Read', note: '' }])
  })
})

describe('a copy with every session that has a task name (D-196)', () => {
  /** What each session that ended here has as its note, in order. */
  const copies = (page: ReturnType<typeof card>): readonly string[] => page.records().map(({ note }) => note)

  it('four in a row without typing have four copies, and the living note says the last one has it (K1, K8)', () => {
    const page = card()
    page.enter('Write')
    page.write('Slides')
    page.leave()
    for (let count = 1; count <= 4; count++) {
      const { id } = page.session()
      expect(copies(page)).toEqual(Array.from({ length: count }, () => 'Slides'))
      expect(page.state().notes).toMatchObject([{ text: 'Slides', copiedTo: id }])
      page.press('skip')
    }
  })

  it('also after a session of another task in between, and after an hour on pause (K2)', () => {
    const page = card({ sessions: [earlierSession('Read')], notes: [noteOf('Read', 'Pages')] })
    page.enter('Write')
    page.write('Slides')
    page.session()
    page.press('skip')
    page.enter('Read')
    page.session()
    page.press('skip')
    page.enter('Write')
    page.session()
    page.press('skip')
    page.press('start')
    page.passes(20)
    page.press('pause')
    page.passes(60)
    expect(page.records()).toMatchObject([
      { taskName: 'Write', note: 'Slides' },
      { taskName: 'Read', note: 'Pages' },
      { taskName: 'Write', note: 'Slides' },
      { taskName: 'Write', note: 'Slides', outcome: 'auto_ended' },
    ])
  })

  it.each(['', ' ', '  \n'])('a note that says %j gets none under a name either, also after an earlier session had a copy (K3)', (text) => {
    const page = card()
    page.enter('Write')
    page.write(text)
    expect(page.session().note).toBe('')
    page.press('skip')
    page.write('Slides')
    page.leave()
    page.session()
    page.press('skip')
    page.write(text)
    page.leave()
    page.session()
    expect(copies(page)).toEqual(['', 'Slides', ''])
  })

  it('one under 15 minutes copies nothing and leaves the note as it is, with the session that has it (K4)', () => {
    const page = card()
    page.enter('Write')
    page.write('Slides')
    page.leave()
    const { id } = page.session()
    page.press('skip')
    const { notes } = page.state()
    page.press('start')
    page.passes(14)
    page.press('stop')
    expect(page.records()).toHaveLength(1)
    expect(page.state().notes).toBe(notes)
    expect(notes).toMatchObject([{ text: 'Slides', copiedTo: id }])
    page.session()
    expect(copies(page)).toEqual(['Slides', 'Slides'])
  })

  it('without a name, a second session while you are still in the note gets none (K5)', () => {
    const page = card()
    page.write('Loose')
    const { id } = page.session()
    page.press('skip')
    page.session()
    expect(copies(page)).toEqual(['Loose', ''])
    expect(page.state().notes).toMatchObject([{ key: '', text: 'Loose', copiedTo: id }])
  })

  it('while a name waits, two sessions get what was written since, and the words are in its note once (K6)', () => {
    const page = card({ notes: [noteOf('Write', 'Slides'), noteOf('Read', 'Pages')], sessions: [earlierSession('Write'), earlierSession('Read')] })
    page.enter('Write')
    page.saved = null
    page.enter('Read')
    page.write('Slides\npage 40')
    page.leave()
    page.session()
    page.press('skip')
    page.session()
    expect(page.records()).toMatchObject([
      { taskName: 'Read', note: 'page 40' },
      { taskName: 'Read', note: 'page 40' },
    ])
    page.readable({ sessions: [earlierSession('Write'), earlierSession('Read')] })
    expect([page.note(), page.noteOf('write')]).toEqual(['Pages\n\npage 40', 'Slides'])
  })

  it('while a name waits with nothing written since, neither of two sessions gets the old task’s words (K6)', () => {
    const page = card({ notes: [noteOf('Write', 'Slides')], sessions: [earlierSession('Write')] })
    page.enter('Write')
    page.saved = null
    page.enter('Read')
    page.session()
    page.press('skip')
    page.session()
    expect(copies(page)).toEqual(['', ''])
  })

  it('one that ends while another name is being typed gets none, also when the task before it has copies (K7)', () => {
    const page = card()
    page.enter('Write')
    page.write('Slides')
    page.leave()
    page.session()
    page.press('skip')
    page.press('start')
    page.type('Read')
    page.passes(25)
    expect(page.records()).toMatchObject([
      { taskName: 'Write', note: 'Slides' },
      { taskName: 'Read', note: '' },
    ])
  })
})

describe('which session a break follows', () => {
  it('starting, pausing and resuming the break do not change it, and skipping ends it (B2)', () => {
    const page = card()
    page.enter('Write')
    const { id } = page.session()
    for (const action of ['start', 'pause', 'resume'] as const) {
      page.press(action)
      expect(page.state().follows).toBe(id)
    }
    page.write('Slides')
    expect(page.state().notes).toMatchObject([{ text: 'Slides', copiedTo: id }])
    page.leave()
    page.press('skip')
    expect(page.state().follows).toBeNull()
    page.write('Slides!')
    expect(page.state().notes).toMatchObject([{ text: 'Slides!', copiedTo: null }])
  })

  it('what is written under another name is that task’s alone, until you are back at the first one (B4)', () => {
    const page = card()
    page.enter('Write')
    const { id } = page.session()
    page.enter('Read')
    page.write('Chapter 3')
    expect(page.state().notes).toMatchObject([{ key: 'read', copiedTo: null }])
    page.enter('Write')
    page.write('Slides')
    expect(page.state().notes).toMatchObject([{ key: 'read', copiedTo: null }, { key: 'write', copiedTo: id }])
  })

  it('a session without a name never gets the note of a task you enter in its break', () => {
    const page = card({ sessions: [earlierSession('Write')], notes: [noteOf('Write', 'Slides')] })
    page.write('Loose')
    page.session()
    page.enter('Write')
    expect(page.state().notes).toMatchObject([{ key: 'write', text: 'Slides\n\nLoose', copiedTo: null }, { key: '', text: '' }])
  })
})

describe('a note without a task name', () => {
  it('while you type in it when the break ends, or skip it, it stays and still goes to that session, until you leave it (E3)', () => {
    for (const end of ['skip', 'zero'] as const) {
      const page = card()
      page.write('Loose')
      const { id } = page.session()
      if (end === 'skip') {
        page.press('skip')
      } else {
        page.press('start')
        page.passes(5)
      }
      expect(page.state()).toMatchObject({ timer: { mode: 'focus' }, follows: id })
      page.write('Loose ends')
      expect(page.state().notes).toMatchObject([{ text: 'Loose ends', copiedTo: id }])
      page.leave()
      expect(page.state().follows).toBeNull()
    }
  })

  it('and so after a session that ended by itself, which has no break (E3)', () => {
    const page = card()
    page.press('start')
    page.passes(20)
    page.write('Loose')
    page.press('pause')
    page.passes(61)
    expect(page.records()).toMatchObject([{ outcome: 'auto_ended', note: 'Loose' }])
    expect(page.state()).toMatchObject({ timer: { mode: 'focus' }, follows: page.records()[0].id })
    page.leave()
    expect(page.state().follows).toBeNull()
  })

  it('one with a name does not: what is written after the break is for the next session', () => {
    const page = card()
    page.enter('Write')
    page.write('Slides')
    page.session()
    page.press('skip')
    expect(page.state().follows).toBeNull()
  })

  it('after a session under 15 minutes it stays on the card (E4)', () => {
    const page = card()
    page.write('Loose')
    page.leave()
    page.press('start')
    page.passes(10)
    page.press('stop')
    expect(page.note()).toBe('Loose')
    expect(page.state().notes).toMatchObject([{ copiedTo: null }])
  })
})

describe('the limit, on the store', () => {
  it('5,000 characters are taken and 5,001 not, and a full note keeps its end (V4, T1)', () => {
    const page = card()
    page.write('📚'.repeat(5000))
    expect(page.note()).toBe('📚'.repeat(5000))
    page.write(`a${'📚'.repeat(5000)}`)
    expect(page.note()).toBe('📚'.repeat(5000))
    page.write('a'.repeat(6000))
    expect(page.note()).toBe('a'.repeat(5000))
  })
})

describe('Work on this again (W1, W2, D-179)', () => {
  const at = (taskName: string, options: SessionOptions = {}): SessionRecord => sessionOn('2026-12-07', { taskName, ...options })

  it.each([
    ['a task with finished sessions', 'Plan', [at('Plan')]],
    ['a name with none', 'Plan', []],
    ['no name', '', []],
  ])('the note of %s stays where it was', (_whose, name, others) => {
    const write = at('Write', { note: 'Slides', tagId: AZ_104.id })
    const page = card({ sessions: [write, ...others], notes: [livingNote('Write', 'Slides', T0, write.id)] })
    page.enter(name)
    page.write('Rooms')
    page.leave()
    expect(page.store.workOnAgain(write, page.earlier().sessions ?? [])).toBe(true)
    expect(page.state()).toMatchObject({ taskName: 'Write', noteName: 'Write', tagId: AZ_104.id, waiting: null })
    expect(page.note()).toBe('Slides')
    expect(page.noteOf(name)).toBe('Rooms')
  })

  it('that session’s own tag comes, not the task’s last one; none, and a deleted one, take the card’s away', () => {
    const [first, last] = [at('Write', { tagId: AZ_104.id }), sessionOn('2026-12-08', { taskName: 'Write', tagId: READING.id })]
    const page = card({ sessions: [first, last] })
    const heard = () => page.store.getSnapshot().announcement
    page.store.workOnAgain(first, [first, last])
    expect(page.state().tagId).toBe(AZ_104.id)
    expect(heard()).toBe('AZ-104 study chosen')
    page.store.workOnAgain({ ...last, tagId: READING_DELETED.id }, [first, last])
    expect(page.state().tagId).toBeNull()
    expect(heard()).toBe('No tag chosen')
    page.store.workOnAgain(last, [first, last])
    page.store.workOnAgain({ ...last, tagId: null }, [first, last])
    expect(page.state().tagId).toBeNull()
  })

  it('reads the tag out once, and only another one than the card had, or none after one (R2, R3; slice R12, S2)', () => {
    const [plan, write, read, none] = [at('Plan', { tagId: AZ_104.id }), at('Write', { tagId: AZ_104.id }), at('Read', { tagId: READING.id }), at('Call Sam')]
    const page = card({ sessions: [plan, write, read, none] })
    const press = (task: SessionRecord) => {
      const before = page.store.getSnapshot().announcementCount
      const taken = page.store.workOnAgain(task, [plan, write, read, none])
      const { announcement, announcementCount } = page.store.getSnapshot()
      return [taken, announcementCount - before, announcement]
    }
    expect(press(plan)).toEqual([true, 1, 'AZ-104 study chosen'])
    // The same tag: what was read out before is still there, and isn't this press's.
    expect(press(write)).toEqual([true, 0, 'AZ-104 study chosen'])
    expect(press(read)).toEqual([true, 1, 'Reading chosen'])
    expect(press(none)).toEqual([true, 1, 'No tag chosen'])
    expect(press(none)).toEqual([true, 0, 'No tag chosen'])
  })

  it('a break that ends with the press is read out, but it isn’t the tag (R3)', () => {
    const write = at('Write', { tagId: AZ_104.id })
    const page = card({ sessions: [write] })
    page.store.workOnAgain(write, [write])
    page.press('start')
    page.passes(25)
    page.press('start')
    page.clock.now += 5 * MINUTE // Over by now, but no tick has noticed yet.
    const before = page.store.getSnapshot().announcementCount
    expect(page.store.workOnAgain(write, [write])).toBe(true)
    expect(page.store.getSnapshot().announcementCount).toBe(before + 1)
    expect(page.store.getSnapshot().announcement).not.toBe('AZ-104 study chosen')
  })

  it('is refused while a session runs or is paused, and works on a break (W3)', () => {
    const write = at('Write', { tagId: AZ_104.id })
    const page = card({ sessions: [write] })
    page.enter('Plan')
    page.press('start')
    const running = page.state()
    expect(page.store.workOnAgain(write, [write])).toBe(false)
    page.press('pause')
    expect(page.store.workOnAgain(write, [write])).toBe(false)
    expect(page.state()).toMatchObject({ taskName: running.taskName, tagId: running.tagId })
    page.press('resume')
    page.passes(25)
    page.press('start')
    expect(page.store.workOnAgain(write, [write])).toBe(true)
    expect(page.state()).toMatchObject({ taskName: 'Write', tagId: AZ_104.id, timer: { mode: 'short_break', countdown: { status: 'running' } } })
  })

  it('what was written while a name waited is that name’s, and the task starts with its newest session’s note', () => {
    const page = card({ sessions: null, notes: [livingNote('Plan', 'Rooms', T0)] })
    page.enter('Plan')
    page.enter('Read')
    page.write(`${page.note()}Pages`)
    const write = at('Write', { note: 'Slides' })
    const state = putTaskOnCard(page.state(), 'Write', [write], T0)
    expect(state).toMatchObject({ taskName: 'Write', noteName: 'Write', waiting: null })
    expect(noteOnCard(state)).toBe('Slides')
    expect(state.notes.find(({ key }) => key === 'read')?.text).toContain('Pages')
  })
})

describe('what is written in the row of the session that ended, while its name waits (T1, D-179)', () => {
  const ended = sessionOn('2026-12-08', { taskName: 'Write', note: 'Slides' })
  const waiting = { name: 'Write', text: 'Rooms\n\nSlides', from: 'Rooms', notesUnread: false, tagPicked: false, copiedTo: ended.id }

  it('is on the card too, next to what the old task’s note says', () => {
    expect(withRowNote({ waiting }, { ...ended, note: 'Slides done' }, 'Slides').waiting?.text).toBe('Rooms\n\nSlides done')
  })

  it.each([
    ['no name waits', null],
    ['another one does', { ...waiting, name: 'Read' }],
    ['what is on the card isn’t that session’s', { ...waiting, copiedTo: null }],
    ['it isn’t known what the note said before', { ...waiting, from: null }],
  ])('nothing changes there when %s', (_when, state) => {
    const before = { waiting: state }
    expect(withRowNote(before, { ...ended, note: 'Slides done' }, 'Slides')).toBe(before)
  })
})
