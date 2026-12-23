import { describe, expect, it } from 'vitest'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { sessionOn } from '../testing/sessions.ts'
import { AZ_104, READING_DELETED, tagRecord, WRITING } from '../testing/tags.ts'
import { nameLength } from './names.ts'
import { checkSavedTimer, toSavedTimer } from './savedTimer.ts'
import type { Tag } from './tags.ts'
import { type EarlierTasks, type NameEdit, type NameEvent, nameFieldShown, nameKey, nameStep, type NameStep, runNameStep, tagOfTask } from './taskName.ts'
import { TIMER_ERRORS } from './timer.ts'
import { createTimerStore } from './timerStore.ts'
import { isTaskName, keptTaskName, typedTaskName } from './validation.ts'

// The task name on the card (D-147, D-174): rules N1 to N8, and what the
// field does on Enter, on Esc, when it is left, and when a session ends.

const SECOND = 1000
const MINUTE = 60 * SECOND

/** Tuesday 2026-12-08, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-08T14:00:00Z')

const READING = tagRecord(4, 'Reading')
const TAGS: readonly Tag[] = [AZ_104, READING, WRITING]

/**
 * The field as the card runs it: the real timer store on a clock the test
 * moves, and each event through nameStep, carried out by runNameStep.
 */
function card({ sessions = [], tags = TAGS }: Partial<EarlierTasks> = {}) {
  const clock = { now: T0 }
  let ids = 0
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => `session-${++ids}` }))
  store.setTagsInUse(tags)
  store.load(null, ONLY_POMODORO)
  let edit: NameEdit | null = null
  const page = {
    store,
    clock,
    edit: () => edit,
    state: () => store.getSnapshot().state,
    said: () => store.getSnapshot().announcement,
    fieldShown: () => nameFieldShown(edit, store.getSnapshot().view.mode),
    send(event: NameEvent): NameStep {
      const { state, view } = store.getSnapshot()
      const result = nameStep(edit, event, { name: state.taskName, mode: view.mode })
      edit = result.edit
      runNameStep(store, result, { sessions, tags })
      return result
    },
    /** Types `text` letter by letter, after what the field holds. */
    type(text: string): void {
      for (const letter of text) {
        page.send({ type: 'type', text: (edit?.text ?? page.state().taskName) + letter })
      }
    },
    /** Goes into the field and replaces what is there, letter by letter. */
    retype(text: string): void {
      page.send({ type: 'focus' })
      page.send({ type: 'type', text: '' })
      page.type(text)
    },
    wait(ms: number): void {
      clock.now += ms
      store.tick()
    },
  }
  return page
}

const LEAVE: NameEvent = { type: 'leave', focusMoved: true }

const EMAILS = sessionOn('2026-12-04', { taskName: 'Reply to emails', tagId: READING.id })

describe('the name is saved as you type it (N1)', () => {
  it('puts each letter on the card, without the spaces at the ends, while the field keeps them', () => {
    const page = card()
    page.send({ type: 'focus' })
    const names: string[] = []
    for (const letter of ' Go on ') {
      page.type(letter)
      names.push(page.state().taskName)
    }
    expect(names).toEqual(['', 'G', 'Go', 'Go', 'Go o', 'Go on', 'Go on'])
    expect(page.edit()?.text).toBe(' Go on ')
  })

  it.each(['Write ', '  Write', ' ', 'Write the copy'])('a timer saved with "%s" typed so far passes its own checks', (typed) => {
    const page = card()
    page.send({ type: 'type', text: typed })
    expect(checkSavedTimer(toSavedTimer(page.state(), T0), T0)).toMatchObject({ ok: true, value: { state: { taskName: typed.trim() } } })
  })

  it('a letter that changes the name is a timer step; a space at its end is none, and says nothing', () => {
    const page = card()
    page.send({ type: 'type', text: 'Write' })
    const before = page.store.getSnapshot()
    page.send({ type: 'type', text: 'Write ' })
    expect(page.store.getSnapshot()).toBe(before)
    page.send({ type: 'type', text: 'Write t' })
    expect(page.state()).not.toBe(before.state)
    expect(page.store.getSnapshot().announcementCount).toBe(0)
  })

  it('does nothing before the timer is loaded', () => {
    const store = createTimerStore(() => ({ now: T0, timeZone: 'America/Toronto', newId: () => 'session' }))
    store.setTagsInUse(TAGS)
    store.setTaskName('Write')
    expect(store.bringBackTag(READING.id)).toBe(false)
    expect(store.getSnapshot().state).toMatchObject({ taskName: '', tagId: null })
  })
})

describe('at most 120 characters (N2)', () => {
  const OF_120 = 'x'.repeat(119)

  it.each([
    { what: 'nothing', typed: '', kept: '' },
    { what: 'only spaces', typed: '    ', kept: '' },
    { what: '120 characters', typed: `${OF_120}y`, kept: `${OF_120}y` },
    { what: '121 characters', typed: `${OF_120}yz`, kept: `${OF_120}y` },
    { what: 'an emoji at the 120th', typed: `${OF_120}📚`, kept: `${OF_120}📚` },
    { what: 'more after an emoji at the 120th', typed: `${OF_120}📚 and more`, kept: `${OF_120}📚` },
    { what: 'a space at the 120th', typed: `${OF_120} and more`, kept: OF_120 },
    { what: 'spaces before 120 characters', typed: `   ${OF_120}yz`, kept: `${OF_120}y` },
    // "é" typed as "e" and an accent is one character, as nameLength counts it.
    { what: '120 accented letters in two parts each', typed: 'e\u0301'.repeat(120), kept: 'e\u0301'.repeat(120) },
    { what: '121 accented letters in two parts each', typed: 'e\u0301'.repeat(121), kept: '\u00e9'.repeat(120) },
  ])('$what: cut, never refused, and the name kept passes the check of a saved name', ({ typed, kept }) => {
    expect(keptTaskName(typed)).toBe(kept)
    expect(isTaskName(keptTaskName(typed))).toBe(true)
    const page = card()
    page.send({ type: 'type', text: typed })
    expect(page.state().taskName).toBe(kept)
    expect(nameLength(page.edit()!.text.trim())).toBeLessThanOrEqual(120)
  })

  it('a pasted line break becomes a space, whichever kind it is', () => {
    expect(typedTaskName('Write the\r\nlanding\npage\rcopy\u2028now\u2029')).toBe('Write the landing page copy now ')
    const page = card()
    page.send({ type: 'type', text: 'Write\nthe copy\n' })
    expect(page.state().taskName).toBe('Write the copy')
  })
})

describe('an earlier task brings back its tag, once you finish typing (N3, N4)', () => {
  it.each([
    ['Enter', { type: 'enter' }],
    ['leaving the field', LEAVE],
    ['Start with the cursor still in the field (F6)', { type: 'started' }],
  ] as const)('on %s, never at a letter before it', (_how, finish) => {
    const page = card({ sessions: [EMAILS] })
    page.retype('Reply to emails')
    expect(page.state()).toMatchObject({ taskName: 'Reply to emails', tagId: null })
    page.send(finish)
    expect(page.state()).toMatchObject({ taskName: 'Reply to emails', tagId: READING.id })
  })

  it('"Reply to emails from Dana" passes through "Reply to emails" and keeps the tag that was picked', () => {
    const page = card({ sessions: [EMAILS] })
    page.store.setTag(WRITING.id)
    page.retype('Reply to emails')
    page.type(' from Dana')
    expect(page.state().tagId).toBe(WRITING.id)
    page.send({ type: 'enter' })
    expect(page.state()).toMatchObject({ taskName: 'Reply to emails from Dana', tagId: WRITING.id })
  })

  it('takes the newest session with the name, ignoring capitals and whatever order they were saved in', () => {
    const of = (date: string, tag: Tag) => sessionOn(date, { taskName: 'Piano', tagId: tag.id })
    const [older, newest, oldest] = [of('2026-12-02', WRITING), of('2026-12-05', READING), of('2026-11-20', AZ_104)]
    const other = sessionOn('2026-12-07', { taskName: 'Piano lesson', tagId: AZ_104.id })
    for (const sessions of [
      [older, newest, oldest, other],
      [newest, other, oldest, older],
      [other, oldest, older, newest],
    ]) {
      expect(tagOfTask(' pIANO ', { sessions, tags: TAGS })).toBe(READING)
    }
    // Two sessions on one day: the later one.
    const later = sessionOn('2026-12-05', { taskName: 'Piano', tagId: WRITING.id, start: '2026-12-05T18:00:00.000Z' })
    expect(tagOfTask('Piano', { sessions: [later, newest], tags: TAGS })).toBe(WRITING)
  })

  it.each<{ why: string; name?: string; earlier: EarlierTasks }>([
    { why: 'there is no such task', name: 'Reply to email', earlier: { sessions: [EMAILS], tags: TAGS } },
    { why: 'its newest session had no tag', earlier: { sessions: [EMAILS, sessionOn('2026-12-06', { taskName: 'Reply to emails' })], tags: TAGS } },
    { why: 'its newest session had a tag deleted since', earlier: { sessions: [sessionOn('2026-12-06', { taskName: 'Reply to emails', tagId: READING_DELETED.id })], tags: TAGS } },
    { why: 'its tag is only a deleted record', earlier: { sessions: [sessionOn('2026-12-06', { taskName: 'Reply to emails', tagId: READING_DELETED.id })], tags: [READING_DELETED] } },
    { why: 'its only session is deleted', earlier: { sessions: [{ ...EMAILS, deleted: true }], tags: TAGS } },
    { why: "the sessions can't be read", earlier: { sessions: null, tags: TAGS } },
    { why: "the tags can't be read", earlier: { sessions: [EMAILS], tags: null } },
    { why: 'the name was emptied', name: '', earlier: { sessions: [sessionOn('2026-12-06', { tagId: READING.id })], tags: TAGS } },
    { why: 'the name is only spaces', name: '   ', earlier: { sessions: [sessionOn('2026-12-06', { tagId: READING.id })], tags: TAGS } },
  ])('the tag on the card stays if $why, and nothing is read out', ({ name = 'Reply to emails', earlier }) => {
    const page = card(earlier)
    page.store.setTagsInUse(TAGS)
    page.store.setTaskName('Something else')
    page.store.setTag(WRITING.id)
    page.retype(name)
    page.send({ type: 'enter' })
    expect(page.state()).toMatchObject({ taskName: name.trim(), tagId: WRITING.id })
    expect(page.store.getSnapshot().announcementCount).toBe(0)
  })

  it('looks at the newest session that isn’t deleted', () => {
    const deleted = { ...sessionOn('2026-12-06', { taskName: 'Reply to emails', tagId: WRITING.id }), deleted: true }
    expect(tagOfTask('Reply to emails', { sessions: [deleted, EMAILS], tags: TAGS })).toBe(READING)
  })

  it('never brings back a tag that is there only as a deleted record: not the look-up, and not the timer', () => {
    const tags = [READING_DELETED, WRITING]
    const sessions = [sessionOn('2026-12-06', { taskName: 'Reply to emails', tagId: READING_DELETED.id })]
    expect(tagOfTask('Reply to emails', { sessions, tags })).toBeNull()
    const page = card({ sessions, tags })
    page.store.setTagsInUse(tags)
    page.store.setTag(WRITING.id)
    expect(page.store.bringBackTag(READING_DELETED.id)).toBe(false)
    expect(page.state().tagId).toBe(WRITING.id)
  })
})

describe('only another name is looked up (N5)', () => {
  function pickedByHand() {
    const page = card({ sessions: [EMAILS] })
    page.store.setTaskName('Reply to emails')
    page.store.setTag(WRITING.id)
    return page
  }

  it.each([['Enter', { type: 'enter' }] as const, ['leaving it', LEAVE] as const, ['Start', { type: 'started' }] as const])(
    'going into the field and out again with %s leaves a tag picked by hand',
    (_how, finish) => {
      const page = pickedByHand()
      page.send({ type: 'focus' })
      page.send(finish)
      expect(page.state()).toMatchObject({ taskName: 'Reply to emails', tagId: WRITING.id })
    },
  )

  it('so does changing only capitals, and the new capitals stay', () => {
    const page = pickedByHand()
    page.retype('REPLY to emails')
    page.send({ type: 'enter' })
    expect(page.state()).toMatchObject({ taskName: 'REPLY to emails', tagId: WRITING.id })
  })

  it('so does typing something else and then the same name again', () => {
    const page = pickedByHand()
    page.retype('Piano')
    page.send({ type: 'type', text: 'reply to emails ' })
    page.send(LEAVE)
    expect(page.state()).toMatchObject({ taskName: 'reply to emails', tagId: WRITING.id })
  })

  it('a name looked up at Start isn’t looked up again when the field is left; a longer one is', () => {
    const dana = sessionOn('2026-12-01', { taskName: 'Reply to emails from Dana', tagId: AZ_104.id })
    const page = card({ sessions: [EMAILS, dana] })
    page.retype('Reply to emails')
    page.store.act('start')
    page.send({ type: 'started' })
    expect(page.state().tagId).toBe(READING.id)
    page.store.setTag(WRITING.id)
    page.send(LEAVE)
    expect(page.state().tagId).toBe(WRITING.id)

    page.retype('Reply to emails')
    page.send({ type: 'started' })
    page.type(' from Dana')
    page.send(LEAVE)
    expect(page.state().tagId).toBe(AZ_104.id)
  })
})

describe('on a break too (N6, N7)', () => {
  /** The session ended while its name was typed, and the field is still open. */
  function typingIntoTheBreak() {
    const page = card({ sessions: [EMAILS] })
    page.store.act('start')
    page.retype('Reply to')
    page.wait(25 * MINUTE)
    expect(page.store.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle' })
    return page
  }

  it('leaving a field that stayed open brings the tag back, and "Reading chosen" is read out', () => {
    const page = typingIntoTheBreak()
    page.type(' emails')
    expect(page.state().tagId).toBeNull()
    const { announcementCount } = page.store.getSnapshot()
    page.send(LEAVE)
    expect(page.state()).toMatchObject({ taskName: 'Reply to emails', tagId: READING.id })
    expect(page.said()).toBe('Reading chosen')
    expect(page.store.getSnapshot().announcementCount).toBe(announcementCount + 1)
  })

  it.each(['running', 'paused'] as const)('with the break %s as well', (status) => {
    const page = typingIntoTheBreak()
    page.store.act('start')
    if (status === 'paused') {
      page.store.act('pause')
    }
    page.type(' emails')
    page.send({ type: 'enter' })
    expect(page.store.getSnapshot()).toMatchObject({ state: { tagId: READING.id }, view: { mode: 'short_break', status } })
  })

  it('a tag picked by hand on a break is still refused', () => {
    const page = typingIntoTheBreak()
    expect(page.store.setTag(WRITING.id)).toBe(TIMER_ERRORS.tagOnBreak)
    expect(page.state().tagId).toBeNull()
  })

  it('during focus it is read out the same way, and a tag the card already has is not', () => {
    const page = card({ sessions: [EMAILS] })
    page.retype('Reply to emails')
    page.send({ type: 'enter' })
    expect(page.said()).toBe('Reading chosen')
    const { announcementCount } = page.store.getSnapshot()
    page.retype('Something new')
    page.send({ type: 'enter' })
    page.retype('Reply to emails')
    page.send({ type: 'enter' })
    expect(page.state().tagId).toBe(READING.id)
    expect(page.store.getSnapshot().announcementCount).toBe(announcementCount)
  })

  it('a tag that is no longer in use when it would come back changes nothing', () => {
    const page = card({ sessions: [EMAILS] })
    page.store.setTagsInUse([WRITING])
    page.retype('Reply to emails')
    page.send({ type: 'enter' })
    expect(page.state().tagId).toBeNull()
    expect(page.store.getSnapshot().announcementCount).toBe(0)
  })
})

describe('Enter, Esc and leaving the field (F2, F4)', () => {
  it('Enter keeps the name and moves focus to the main button', () => {
    const page = card()
    page.retype('Write the copy ')
    expect(page.send({ type: 'enter' })).toMatchObject({ edit: null, focus: 'primary' })
    expect(page.state().taskName).toBe('Write the copy')
  })

  it('Esc puts back the name from when you went into the field, looks nothing up, and moves focus to the main button', () => {
    const page = card({ sessions: [EMAILS] })
    page.store.setTaskName('Write the copy')
    page.retype('Reply to emails')
    expect(page.send({ type: 'escape' })).toEqual({ edit: null, name: 'Write the copy', lookUp: false, focus: 'primary' })
    expect(page.state()).toMatchObject({ taskName: 'Write the copy', tagId: null })
    // Leaving it afterwards, as focus moves on, does nothing more.
    expect(page.send(LEAVE)).toEqual({ edit: null, name: null, lookUp: false, focus: null })
  })

  it('Enter and Esc are the only keys with a meaning of their own; every other one types', () => {
    expect(nameKey({ key: 'Enter', isComposing: false })).toBe('enter')
    expect(nameKey({ key: 'Escape', isComposing: false })).toBe('escape')
    for (const key of ['s', ' ', 'Tab', 'z', 'ArrowLeft', 'Backspace']) {
      expect(nameKey({ key, isComposing: false })).toBeNull()
    }
  })

  it('an Enter or Esc that belongs to an input method’s composition does neither', () => {
    expect(nameKey({ key: 'Enter', isComposing: true })).toBeNull()
    expect(nameKey({ key: 'Escape', isComposing: true })).toBeNull()
  })

  it('leaving it during focus moves focus nowhere', () => {
    const page = card()
    page.retype('Write')
    expect(page.send({ type: 'leave', focusMoved: false }).focus).toBeNull()
  })

  it.each([
    { focusMoved: false, focus: 'primary' },
    { focusMoved: true, focus: null },
  ])('leaving it on a break: focus goes to the main button unless something else has it ($focusMoved)', ({ focusMoved, focus }) => {
    const page = card()
    page.store.act('start')
    page.retype('Wri')
    page.wait(25 * MINUTE)
    expect(page.fieldShown()).toBe(true)
    expect(page.send({ type: 'leave', focusMoved }).focus).toBe(focus)
    expect(page.fieldShown()).toBe(false)
  })
})

describe('a session that ends while you type its name (F3, F5)', () => {
  it('is saved with the name as it was at that moment; the field stays, and the next letters are the next name', () => {
    const page = card()
    page.store.act('start')
    page.wait(24 * MINUTE + 58 * SECOND)
    page.retype('Wri')
    page.wait(2 * SECOND)
    expect(page.store.getSnapshot()).toMatchObject({ records: [{ taskName: 'Wri', outcome: 'completed' }], view: { mode: 'short_break', status: 'idle' } })
    expect(page.fieldShown()).toBe(true)
    page.type('te')
    expect(page.edit()?.text).toBe('Write')
    expect(page.state().taskName).toBe('Write')
    expect(page.store.getSnapshot().records).toMatchObject([{ taskName: 'Wri' }])
  })

  it('a letter typed just after zero, before a tick noticed, is kept and isn’t in the session’s name', () => {
    const page = card()
    page.store.act('start')
    page.retype('Wri')
    page.clock.now += 25 * MINUTE
    page.type('t')
    expect(page.store.getSnapshot()).toMatchObject({ records: [{ taskName: 'Wri' }], state: { taskName: 'Writ' }, view: { mode: 'short_break' } })
    expect(page.said()).toBe('Focus session complete. Short break ready to start.')
  })

  it('a tag that comes back just after zero isn’t the tag of the session that ended', () => {
    const page = card({ sessions: [EMAILS] })
    page.store.setTag(WRITING.id)
    page.store.act('start')
    page.retype('Reply to emails')
    page.clock.now += 25 * MINUTE
    page.send({ type: 'enter' })
    expect(page.store.getSnapshot()).toMatchObject({ records: [{ taskName: 'Reply to emails', tagId: WRITING.id }], state: { tagId: READING.id } })
  })

  it('a field that was left before the end goes with it; one clicked into again stays', () => {
    const page = card()
    page.store.act('start')
    page.retype('Wri')
    page.send({ type: 'leave', focusMoved: false }) // Another window came to the front.
    expect(page.fieldShown()).toBe(true)
    page.wait(25 * MINUTE)
    expect(page.fieldShown()).toBe(false)

    page.store.act('skip')
    page.store.act('start')
    page.retype('Wri')
    page.send({ type: 'leave', focusMoved: false })
    page.send({ type: 'focus' }) // And this one again.
    page.wait(25 * MINUTE)
    expect(page.fieldShown()).toBe(true)
  })

  it('a letter that comes with no word of focus opens the field again, with the name so far', () => {
    const page = card()
    page.retype('Wri')
    page.send({ type: 'leave', focusMoved: false })
    page.type('te')
    expect(page.edit()).toEqual({ text: 'Write', before: 'Wri', settled: 'Wri' })
  })

  it('a session keeps the name it ended with when the card’s name changes later', () => {
    const page = card()
    page.store.setTaskName('Write the copy')
    page.store.act('start')
    page.wait(25 * MINUTE)
    page.store.act('skip')
    page.retype('Piano')
    page.send({ type: 'enter' })
    page.store.act('start')
    page.wait(25 * MINUTE)
    expect(page.store.getSnapshot().records.map((record) => record.taskName)).toEqual(['Write the copy', 'Piano'])
  })
})
