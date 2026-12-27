import { describe, expect, it } from 'vitest'
import { FakeNotifier, FakePage, FakePlayer } from '../testing/alerts.ts'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { AZ_104, READING_DELETED, tagRecord, WRITING } from '../testing/tags.ts'
import { startAlerter } from './alerter.ts'
import { livingNoteOf, noteOnCard } from './cardNote.ts'
import { type LivingNote, livingNote } from './notes.ts'
import { MAX_TAGS, type Tag, TAG_WORDS, undeleteTag } from './tags.ts'
import { startWithTag, TIMER_ERRORS } from './timer.ts'
import { createTimerStore } from './timerStore.ts'

// Start a session on a tag's page (S1 to S4), and the rule that brings a
// deleted tag back (U1 to U3), without a screen and without storage: that part
// is in storage/tagUndo.test.ts (spec 3.4, 3.6, 6.6; D-186).

const MINUTE = 60_000
const T0 = Date.parse('2026-12-08T14:00:00Z')

/** This tab's timer, with a name, a tag and a note on its card, and its alerts. */
function card({ name = 'Write', notes = [] as readonly LivingNote[], tag = AZ_104.id as string | null } = {}) {
  const clock = { now: T0 }
  const contextAt = () => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() })
  const store = createTimerStore(contextAt)
  store.setTagsInUse([AZ_104, WRITING])
  store.load(null, ONLY_POMODORO, { notes, known: notes, notesUnread: false, earlier: { sessions: [], tags: [AZ_104, WRITING] } })
  store.setTag(tag)
  store.setTaskName(name)
  store.finishName({ sessions: [], tags: [AZ_104, WRITING] })
  const player = new FakePlayer()
  const notifier = new FakeNotifier('granted')
  const page = new FakePage()
  page.focused = false
  startAlerter({ timer: store, chimeOn: () => true, notificationsAsked: () => true, markNotificationsAsked: () => undefined, popOutOpen: () => false, player, notifier, page })
  const passes = (minutes: number): void => {
    clock.now += minutes * MINUTE
    store.tick()
  }
  return {
    store,
    player,
    notifier,
    contextAt,
    passes,
    state: () => store.getSnapshot().state,
    view: () => store.getSnapshot().view,
    heard: () => store.getSnapshot().announcement,
    /** Whole sessions, the breaks between them skipped, with the last one's break on offer. */
    sessions: (count: number) => {
      for (let done = 0; done < count; done++) {
        if (store.getSnapshot().view.mode !== 'focus') {
          store.act('skip')
        }
        store.act('start')
        passes(25)
      }
    },
  }
}

describe('Start a session (S1 to S4)', () => {
  it('puts the tag on the card and empties the name, before a session (S1)', () => {
    const page = card()
    expect(page.store.startWithTag(WRITING.id)).toBe(true)
    expect(page.state()).toMatchObject({ tagId: WRITING.id, taskName: '', noteName: '', waiting: null })
    expect(page.view()).toMatchObject({ mode: 'focus', status: 'idle' })
  })

  it('the note stays with the old task, which has no finished sessions, and one without a name is on the card again (S1)', () => {
    const page = card({ notes: [livingNote('Write', 'Slides', T0)] })
    page.store.changeNotes((state) => ({ ...state, notes: [...state.notes, livingNote('', 'Loose', T0)] }))
    expect(noteOnCard(page.state())).toBe('Slides')
    page.store.startWithTag(WRITING.id)
    expect(noteOnCard(page.state())).toBe('Loose')
    expect(livingNoteOf(page.state().notes, 'Write')?.text).toBe('Slides')
  })

  it('without one the note is empty, also when a session without a name has a note (S1)', () => {
    const page = card({ name: '' })
    page.store.setNote('Nameless')
    page.sessions(1)
    expect(page.store.getSnapshot().records.at(-1)).toMatchObject({ taskName: '', note: 'Nameless' })
    page.store.setTaskName('Write')
    page.store.finishName({ sessions: page.store.getSnapshot().records, tags: [AZ_104, WRITING] })
    page.store.changeNotes((state) => ({ ...state, notes: state.notes.filter(({ key }) => key !== '') }))
    page.store.startWithTag(WRITING.id)
    expect(noteOnCard(page.state())).toBe('')
  })

  it('what was written while a name waits is that name’s', () => {
    const page = card({ notes: [livingNote('Write', 'Slides', T0)] })
    page.store.setTaskName('Plan')
    page.store.finishName({ sessions: null, tags: [AZ_104, WRITING] })
    page.store.setNote('Slides\nRooms')
    page.store.startWithTag(WRITING.id)
    expect(page.state()).toMatchObject({ waiting: null, taskName: '' })
    expect(livingNoteOf(page.state().notes, 'Write')?.text).toBe('Slides')
    expect(livingNoteOf(page.state().notes, 'Plan')?.text).toContain('Rooms')
  })

  describe.each(['on offer', 'running', 'paused'] as const)('with a break %s (S2)', (when) => {
    function onBreak(sessions: number) {
      const page = card()
      page.sessions(sessions)
      if (when !== 'on offer') {
        page.store.act('start')
        page.passes(1)
      }
      if (when === 'paused') {
        page.store.act('pause')
      }
      return page
    }

    it('it is skipped first, as Skip break does it, with no chime and no notification', () => {
      const page = onBreak(1)
      const [skipped, chimes, shown] = [onBreak(1), page.player.played.length, page.notifier.shown.length]
      skipped.store.act('skip')
      expect(page.store.startWithTag(WRITING.id)).toBe(true)
      expect(page.view()).toEqual({ ...skipped.view(), tagId: WRITING.id })
      expect(page.view()).toMatchObject({ mode: 'focus', status: 'idle', dots: 1, focusSession: 2 })
      expect(page.state().cycle).toEqual(skipped.state().cycle)
      expect(page.store.getSnapshot().lastEnd?.ended).toMatchObject({ type: 'break_ended', outcome: 'skipped' })
      expect([page.player.played.length, page.notifier.shown.length]).toEqual([chimes, shown])
    })

    it('a long one starts the round over', () => {
      const page = onBreak(4)
      expect(page.view()).toMatchObject({ mode: 'long_break', dots: 4 })
      page.store.startWithTag(WRITING.id)
      expect(page.view()).toMatchObject({ mode: 'focus', status: 'idle', dots: 0, focusSession: 1 })
    })
  })

  it('does nothing while a session runs or is paused (S3)', () => {
    const page = card()
    page.store.act('start')
    page.passes(5)
    for (const press of ['pause', 'resume'] as const) {
      const [before, heard] = [page.state(), page.heard()]
      expect(page.store.startWithTag(WRITING.id)).toBe(false)
      expect(page.state()).toBe(before)
      expect(page.heard()).toBe(heard)
      page.store.act(press)
    }
  })

  it('does nothing in a tab without the timer, for a deleted or unknown tag, and while the tags can’t be read (S3)', () => {
    const page = card()
    page.sessions(1)
    const before = page.state()
    expect(page.store.startWithTag(READING_DELETED.id)).toBe(false)
    page.store.setTagsInUse(null)
    expect(page.store.startWithTag(WRITING.id)).toBe(false)
    expect(page.state()).toBe(before)
    page.store.setTagsInUse([AZ_104, WRITING])
    page.store.unload()
    const without = page.state()
    expect(page.store.startWithTag(WRITING.id)).toBe(false)
    expect(page.state()).toBe(without)
  })

  it('a session that ends at that very moment is still saved, and its break is left alone', () => {
    const page = card()
    page.store.act('start')
    const late = { ...page.contextAt(), now: T0 + 25 * MINUTE }
    const step = startWithTag(page.state(), WRITING.id, [WRITING], late)
    expect(step).toMatchObject({ error: TIMER_ERRORS.alreadyEnded, ended: { type: 'focus_saved' }, state: { taskName: 'Write', timer: { mode: 'short_break' } } })
  })

  it('the tag is read out each time, also when it was on the card already (S4)', () => {
    const page = card()
    const count = page.store.getSnapshot().announcementCount
    page.store.startWithTag(WRITING.id)
    page.store.startWithTag(WRITING.id)
    expect(page.heard()).toBe('Writing chosen')
    expect(page.store.getSnapshot().announcementCount).toBe(count + 2)
  })
})

describe('bringing a deleted tag back, the rule (U1 to U3)', () => {
  const NOW = T0 + MINUTE
  const undeleted = (...others: readonly Tag[]) => undeleteTag([READING_DELETED, ...others], READING_DELETED.id, NOW)

  it('clears the flag, keeps the ID and counts as a change now (U1)', () => {
    expect(undeleted(WRITING)).toEqual({
      ok: true,
      changed: true,
      tag: { ...READING_DELETED, deleted: false, updatedAt: '2026-12-08T14:01:00.000Z' },
      tags: [{ ...READING_DELETED, deleted: false, updatedAt: '2026-12-08T14:01:00.000Z' }, WRITING],
    })
  })

  it('takes the next free number when its name is taken, whatever its capitals, and never more than 24 characters (U2)', () => {
    const nameWith = (...names: string[]): string | null => {
      const change = undeleted(...names.map((name, index) => tagRecord(index + 10, name)))
      return change.ok ? change.tag.name : null
    }
    expect(nameWith('READING')).toBe('Reading 2')
    expect(nameWith('Reading', 'reading 2')).toBe('Reading 3')
    const long = { ...tagRecord(5, 'W'.repeat(24)), deleted: true }
    const change = undeleteTag([long, tagRecord(6, 'w'.repeat(24))], long.id, NOW)
    expect(change).toMatchObject({ ok: true, tag: { name: `${'W'.repeat(22)} 2` } })
    // The name of another deleted tag is free.
    expect(undeleted({ ...tagRecord(12, 'Reading'), deleted: true })).toMatchObject({ tag: { name: 'Reading' } })
  })

  it('is refused with 30 others in use, and not with 29 (U3)', () => {
    const others = Array.from({ length: MAX_TAGS }, (_, n) => tagRecord(n + 10, `Tag ${n}`))
    expect(undeleted(...others)).toEqual({ ok: false, error: TAG_WORDS.tooMany })
    expect(undeleted(...others.slice(1))).toMatchObject({ ok: true })
  })

  it('leaves one that is in use as it is, and doesn’t know one that isn’t there', () => {
    expect(undeleteTag([WRITING], WRITING.id, NOW)).toEqual({ ok: true, changed: false, tag: WRITING, tags: [WRITING] })
    expect(undeleteTag([WRITING], AZ_104.id, NOW)).toEqual({ ok: false, error: TAG_WORDS.unknownTag })
  })
})
