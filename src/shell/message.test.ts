import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { POMODORO_AND_DEEP_WORK } from '../testing/presets.ts'
import { heard } from '../testing/statusRegion.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import { createTimerStore } from '../timer/timerStore.ts'
import { type Holder, type Message, MESSAGE_MS, type MessageEvent, type MessageKind, messageFromRows, messageFromSettings, messageFromTagEdits, messageFromTags, messageFromTimer, messageStep, messageText, namesTask, NO_MESSAGE, offersUndo, showsInPopOut, timeLeft, undoesDelete, undoesTagDelete, undoMessage, UNDO_WORD } from './message.ts'
import { MessageBar } from './MessageBar.tsx'

// The message at the bottom and its Undo (spec 3.8, handoff 4.11; D-149,
// D-152): rules M1 to M3 and M6. What Undo brings back is in
// src/timer/undoStop.test.ts; how it looks and where focus goes, in a browser.

const say = (at: number): MessageEvent => ({ type: 'say', kind: 'stopped_early', at })
const hold = (by: Holder, at: number): MessageEvent => ({ type: 'hold', by, at })
const letGo = (by: Holder, at: number): MessageEvent => ({ type: 'let_go', by, at })
const CHANGED: MessageEvent = { type: 'changed' }

const after = (...events: MessageEvent[]): Message => events.reduce(messageStep, NO_MESSAGE)

/** The message once its own countdown has been looked at, at `at`. */
const timeUp = (message: Message, at: number): Message => messageStep(message, { type: 'time_up', count: message.count, at })

/** The moment it goes, given the message as it is: null while it is held. */
const goesAt = (message: Message): number | null => (message.since === null ? null : message.since + message.left)

/** Ctrl+Z has something to undo. */
const canUndo = (message: Message): boolean => offersUndo(message)

describe('the message shows for 7 seconds (M1, M2)', () => {
  it('says "Sessions under 15 minutes aren\'t saved.", with Undo', () => {
    expect(messageText(after(say(0)))).toBe("Sessions under 15 minutes aren't saved.")
    expect(canUndo(after(say(0)))).toBe(true)
    expect(UNDO_WORD).toBe('Undo')
  })

  it('is there from the moment it is said until 7 seconds later, and not a moment less', () => {
    const shown = after(say(1_000))
    expect(MESSAGE_MS).toBe(7_000)
    expect(shown).toMatchObject({ shown: true, kind: 'stopped_early' })
    expect(goesAt(shown)).toBe(8_000)
    // A countdown that wakes up early changes nothing.
    expect(timeUp(shown, 7_999)).toBe(shown)
    expect(timeUp(shown, 8_000).shown).toBe(false)
  })

  it('nothing shows, and nothing can be undone, before the first', () => {
    for (const event of [hold('pointer', 0), letGo('focus', 0), CHANGED, { type: 'used' }, { type: 'cleared' }, { type: 'time_up', count: 0, at: 0 }] as const) {
      expect(messageStep(NO_MESSAGE, event)).toBe(NO_MESSAGE)
    }
    expect(canUndo(NO_MESSAGE)).toBe(false)
  })
})

describe('holding it stops the countdown, which then goes on with what was left (M2)', () => {
  it.each(['pointer', 'focus'] as const)('the %s: held at 3 seconds for a minute, it goes 4 seconds after being let go', (by) => {
    const held = after(say(0), hold(by, 3_000))
    expect(goesAt(held)).toBeNull()
    expect(timeLeft(held, 63_000)).toBe(4_000)
    // While it is held no countdown can end it.
    expect(timeUp(held, 63_000)).toBe(held)
    const let_go = messageStep(held, letGo(by, 63_000))
    expect(goesAt(let_go)).toBe(67_000)
    expect(timeUp(let_go, 66_999).shown).toBe(true)
    expect(timeUp(let_go, 67_000).shown).toBe(false)
  })

  it('hold, let go, hold again: each time only the seconds it wasn’t held count', () => {
    const second = after(say(0), hold('pointer', 2_000), letGo('pointer', 10_000), hold('pointer', 13_000))
    // 2 seconds and 3 seconds have passed.
    expect(timeLeft(second, 99_000)).toBe(2_000)
    expect(goesAt(messageStep(second, letGo('pointer', 20_000)))).toBe(22_000)
  })

  it('held by both, it goes on only once both have let go, in either order', () => {
    const both = [say(0), hold('pointer', 1_000), hold('focus', 2_000)] as const
    for (const [first, last] of [
      ['pointer', 'focus'],
      ['focus', 'pointer'],
    ] as const) {
      const one = after(...both, letGo(first, 5_000))
      expect(goesAt(one)).toBeNull()
      expect(goesAt(messageStep(one, letGo(last, 9_000)))).toBe(15_000)
    }
  })

  it('in both windows at once (U2, D-189): letting go in one never lets go for the other', () => {
    const both = after(say(0), hold('pointer', 1_000), hold('popout_pointer', 2_000), hold('popout_focus', 2_500))
    const one = [letGo('pointer', 5_000), letGo('popout_focus', 6_000)].reduce(messageStep, both)
    expect(goesAt(one)).toBeNull()
    expect(goesAt(messageStep(one, letGo('popout_pointer', 9_000)))).toBe(15_000)
  })

  it('the same hold twice, or a let go that nothing held, changes nothing', () => {
    const held = after(say(0), hold('focus', 1_000))
    expect(messageStep(held, hold('focus', 2_000))).toBe(held)
    const free = after(say(0))
    expect(messageStep(free, letGo('pointer', 2_000))).toBe(free)
  })

  it('held to the last moment and let go after it: it goes at once, never with time below zero', () => {
    const late = after(say(0), hold('pointer', 9_000))
    expect(timeLeft(late, 9_000)).toBe(0)
    const free = messageStep(late, letGo('pointer', 10_000))
    expect(timeUp(free, 10_000).shown).toBe(false)
  })
})

describe('in the pop-out (U1, D-149, D-189)', () => {
  it('an early stop shows there too, as long as the message does; every other message shows only at the bottom', () => {
    const stopped = after(say(0))
    expect(showsInPopOut(stopped)).toBe(true)
    expect(showsInPopOut(timeUp(stopped, 7_000))).toBe(false)
    expect(showsInPopOut(NO_MESSAGE)).toBe(false)
    const others = ['preset_deleted', 'name_taken', 'session_deleted', 'session_moved', 'tag_removed', 'undo_failed', 'tag_deleted', 'tag_undo_failed', 'tag_name_taken', 'tags_full', 'save_failed'] as const
    for (const kind of others) {
      const message = after({ type: 'say', kind, name: 'X', at: 0 })
      expect(message.shown, kind).toBe(true)
      expect(showsInPopOut(message), kind).toBe(false)
    }
  })
})

describe('how long Undo works (M3)', () => {
  it('after the message has gone, until your next change', () => {
    const gone = timeUp(after(say(0)), 7_000)
    expect(gone).toMatchObject({ shown: false, held: [] })
    expect(canUndo(gone)).toBe(true)
    expect(canUndo(messageStep(gone, CHANGED))).toBe(false)
  })

  it('a change while it still shows leaves it and its Undo; both end together', () => {
    const changed = after(say(0), CHANGED)
    expect(changed.shown).toBe(true)
    expect(canUndo(changed)).toBe(true)
    // It counts on as before.
    expect(goesAt(changed)).toBe(7_000)
    const gone = timeUp(changed, 7_000)
    expect(gone.shown).toBe(false)
    expect(canUndo(gone)).toBe(false)
  })

  it('once used, or cleared by adding a preset or a tag, there is nothing left, shown or gone', () => {
    for (const event of [{ type: 'used' }, { type: 'cleared' }] as const) {
      for (const message of [after(say(0)), after(say(0), hold('pointer', 100)), timeUp(after(say(0)), 7_000)]) {
        const over = messageStep(message, event)
        expect(over).toEqual({ ...NO_MESSAGE, count: 1 })
        expect(canUndo(over)).toBe(false)
      }
    }
  })
})

describe('a second stop replaces it (M6)', () => {
  it('with the 7 seconds again, and nothing changed yet', () => {
    const second = after(say(0), CHANGED, say(5_000))
    expect(second).toMatchObject({ shown: true, changed: false, count: 2 })
    expect(goesAt(second)).toBe(12_000)
  })

  it('the first one’s countdown doesn’t end it', () => {
    const first = after(say(0))
    const second = messageStep(first, say(6_999))
    expect(messageStep(second, { type: 'time_up', count: first.count, at: 7_000 })).toBe(second)
    // Not even late: only its own count ends it.
    expect(messageStep(second, { type: 'time_up', count: first.count, at: 99_000 })).toBe(second)
  })

  it('under the pointer it is held from the start, and then has all of its 7 seconds', () => {
    const second = after(say(0), hold('pointer', 1_000), say(2_000))
    expect(goesAt(second)).toBeNull()
    expect(goesAt(messageStep(second, letGo('pointer', 30_000)))).toBe(37_000)
  })

  it('after one that has gone, what held the old one doesn’t hold it', () => {
    const second = messageStep(timeUp(after(say(0), hold('focus', 1), letGo('focus', 2)), 7_001), say(20_000))
    expect(goesAt(second)).toBe(27_000)
    expect(after(say(0), hold('pointer', 1), { type: 'used' }, say(5_000)).held).toEqual([])
  })

  it('is read out each time, though the words are the same (M5, D-109)', () => {
    const text = (message: Message) => ({ text: messageText(message), count: message.count })
    const first = after(say(0))
    const second = messageStep(first, say(3_000))
    const gone = timeUp(second, 10_000)
    const third = messageStep(gone, say(20_000))
    expect(heard([first, second, gone, third].map(text))).toEqual(Array(3).fill("Sessions under 15 minutes aren't saved."))
  })
})

// The timer store as the app has it, on a clock the test moves.
describe('what the timer and the tags say', () => {
  const MINUTE = 60_000
  function listening() {
    const clock = { now: Date.parse('2026-12-08T14:00:00Z') }
    const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
    store.setTagsInUse([AZ_104, WRITING])
    store.load(null, POMODORO_AND_DEEP_WORK)
    let before = store.getSnapshot()
    let message = NO_MESSAGE
    const heardEvents: MessageEvent['type'][] = []
    store.subscribe(() => {
      const event = messageFromTimer(before, store.getSnapshot(), clock.now)
      before = store.getSnapshot()
      if (event !== null) {
        heardEvents.push(event.type)
        message = messageStep(message, event)
      }
    })
    return {
      store,
      clock,
      wait(ms: number) {
        clock.now += ms
        store.tick()
        message = timeUp(message, clock.now)
      },
      stopAfter(ms: number) {
        store.act('start')
        this.wait(ms)
        store.stopWithUndo()
      },
      message: () => message,
      events: () => heardEvents.splice(0),
    }
  }

  it('Stop under 15 minutes says it; at 15 minutes it says nothing', () => {
    const app = listening()
    app.stopAfter(14 * MINUTE + 59_000)
    expect(app.message()).toMatchObject({ shown: true, kind: 'stopped_early', count: 1 })
    app.stopAfter(15 * MINUTE)
    expect(app.message()).toMatchObject({ shown: false, count: 1 })
  })

  it('Discard in the pop-out, Skip break and an hour on pause say nothing, and leave nothing to undo (U5, U7)', () => {
    const app = listening()
    app.stopAfter(5 * MINUTE)
    app.store.act('start')
    app.wait(5 * MINUTE)
    app.store.act('stop')
    app.wait(8_000)
    expect(canUndo(app.message())).toBe(false)

    app.store.act('start')
    app.wait(MINUTE)
    app.store.act('pause')
    app.wait(60 * MINUTE)
    expect(app.store.getSnapshot().view.status).toBe('idle')
    app.store.act('start')
    app.wait(25 * MINUTE)
    app.store.act('skip')
    expect(app.message()).toMatchObject({ kind: null, shown: false, count: 1 })
  })

  it('ticks, a day later too, are no change: Ctrl+Z still has its message', () => {
    const app = listening()
    app.stopAfter(MINUTE)
    app.events()
    for (let second = 0; second < 30; second += 1) {
      app.wait(1_000)
    }
    app.wait(24 * 60 * MINUTE)
    expect(app.events()).toEqual([])
    expect(app.message().shown).toBe(false)
    expect(canUndo(app.message())).toBe(true)
  })

  it('notes that only follow what is stored, because another tab changed one, are no change of yours (slice R6b, M5)', () => {
    const app = listening()
    app.stopAfter(MINUTE)
    app.events()
    app.wait(MESSAGE_MS)
    app.store.changeNotes((state) => ({ ...state, notes: [{ key: 'write', name: 'Write', text: 'From another tab', updatedAt: '2026-12-10T14:00:00.000Z', copiedTo: null }] }))
    expect(app.store.getSnapshot().state.notes).toHaveLength(1)
    expect(app.events()).toEqual([])
    expect(canUndo(app.message())).toBe(true)
    app.store.setNote('A letter of yours')
    expect(app.events()).toEqual(['changed'])
    expect(canUndo(app.message())).toBe(false)
  })

  it.each([
    ['a letter in the name', (app: ReturnType<typeof listening>) => app.store.setTaskName('R')],
    ['a tag picked', (app: ReturnType<typeof listening>) => app.store.setTag(AZ_104.id)],
    ['another preset', (app: ReturnType<typeof listening>) => app.store.switchPreset(POMODORO_AND_DEEP_WORK[1].id)],
    ['a one-off length', (app: ReturnType<typeof listening>) => app.store.editLength(50)],
    ['a new session', (app: ReturnType<typeof listening>) => app.store.act('start')],
  ] as const)('%s is a change: Ctrl+Z ends with the message, or at once after it', (_name, change) => {
    const shown = listening()
    shown.stopAfter(MINUTE)
    change(shown)
    expect(canUndo(shown.message())).toBe(true)
    shown.wait(MESSAGE_MS)
    expect(canUndo(shown.message())).toBe(false)

    const gone = listening()
    gone.stopAfter(MINUTE)
    gone.wait(MESSAGE_MS)
    expect(canUndo(gone.message())).toBe(true)
    change(gone)
    expect(canUndo(gone.message())).toBe(false)
  })

  it('a preset added clears it at once; one renamed is a change; one deleted has its own message (N1, D2)', () => {
    const app = listening()
    app.stopAfter(MINUTE)
    app.events()
    const draft = { name: 'Reading', focusMinutes: 30, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakAfter: 4 }
    expect(app.store.addPreset(draft)).toBeNull()
    expect(app.events()).toEqual(['cleared'])
    expect(app.message()).toMatchObject({ kind: null, shown: false })
    const added = app.store.getSnapshot().state.presetId
    app.store.editPreset(added, { ...draft, name: 'Read' })
    app.store.deletePreset(added)
    expect(app.events()).toEqual(['changed', 'say'])
    expect(messageText(app.message())).toBe('Deleted Read.')
  })

  it('Delete says which preset went, and Undo brings it back (D2)', () => {
    const app = listening()
    app.store.deletePreset(POMODORO_AND_DEEP_WORK[1].id)
    expect(messageText(app.message())).toBe('Deleted Deep work.')
    expect(canUndo(app.message())).toBe(true)
    expect(undoMessage(app.message(), app.store)).toBe('preset')
    expect(app.store.getSnapshot().state.presets[1]).toMatchObject({ name: 'Deep work', deleted: false })
    // Used once, there is nothing left in the store either.
    expect(undoMessage(app.message(), app.store)).toBeNull()
  })

  it('each kind brings back its own: a preset deleted after an early stop is what Undo is about', () => {
    const app = listening()
    app.stopAfter(MINUTE)
    app.store.deletePreset(POMODORO_AND_DEEP_WORK[1].id)
    expect(undoMessage(app.message(), app.store)).toBe('preset')
    expect(app.store.getSnapshot().view.status).toBe('idle')
    app.stopAfter(MINUTE)
    expect(messageText(app.message())).toBe("Sessions under 15 minutes aren't saved.")
    expect(undoMessage(app.message(), app.store)).toBe('session')
  })

  it('a name that is taken says so, with no Undo, and Ctrl+Z doesn’t bring back an older delete, shown or gone (M3)', () => {
    const app = listening()
    app.store.deletePreset(POMODORO_AND_DEEP_WORK[1].id)
    app.store.sayNameTaken('Short')
    expect(messageText(app.message())).toBe('You already have a preset called Short.')
    for (const wait of [0, MESSAGE_MS]) {
      app.wait(wait)
      expect(canUndo(app.message())).toBe(false)
      expect(undoMessage(app.message(), app.store)).toBeNull()
      expect(app.store.getSnapshot().state.presets[1].deleted).toBe(true)
    }
    expect(app.message().shown).toBe(false)
  })

  it('tags changed in this tab: an added one clears it, any other is a change, and nothing else is', () => {
    const tags = (made: number, added: number) => ({ tagChanges: { made, added } })
    expect(messageFromTags(tags(0, 0), tags(1, 1))).toEqual({ type: 'cleared' })
    expect(messageFromTags(tags(1, 1), tags(2, 1))).toEqual({ type: 'changed' })
    expect(messageFromTags(tags(2, 1), tags(2, 1))).toBeNull()
  })
})

describe('what the finished rows say (D-179)', () => {
  const rows = (changes: number, count = 0, kind: 'session_deleted' | 'undo_failed' | 'save_failed' = 'session_deleted', name = '') => ({ changes, news: count === 0 ? null : { count, kind, name } })
  /** The message after these states of the rows, in turn, one a second. */
  const heardFrom = (...states: ReturnType<typeof rows>[]): Message =>
    states.slice(1).reduce((message, state, index) => {
      const event = messageFromRows(states[index], state, index * 1_000)
      return event === null ? message : messageStep(message, event)
    }, NO_MESSAGE)

  it('a deleted session is named, or "Focus" without a name, with Undo (M1)', () => {
    for (const [name, words] of [['Reply to emails', 'Deleted Reply to emails.'], ['Focus', 'Deleted Focus.']]) {
      const message = heardFrom(rows(0), rows(0, 1, 'session_deleted', name))
      expect(messageText(message)).toBe(words)
      expect(canUndo(message)).toBe(true)
      expect(undoesDelete(message)).toBe(true)
    }
  })

  it('an Undo that couldn’t be saved says so, and can be tried again, also after it has gone (M3)', () => {
    const failed = heardFrom(rows(0), rows(0, 1, 'session_deleted', 'Write'), rows(0, 2, 'undo_failed'))
    expect(messageText(failed)).toBe("Couldn't save that. Try again.")
    for (const message of [failed, timeUp(failed, 60_000)]) {
      expect(canUndo(message)).toBe(true)
      expect(undoesDelete(message)).toBe(true)
    }
    // The same words again are read out again.
    expect(heardFrom(rows(0), rows(0, 1, 'undo_failed'), rows(0, 2, 'undo_failed')).count).toBe(2)
  })

  it('any other change that couldn’t be saved says the same, with nothing to undo: not an older delete either (M4)', () => {
    const failed = heardFrom(rows(0), rows(0, 1, 'session_deleted', 'Write'), rows(1, 1, 'session_deleted', 'Write'), rows(1, 2, 'save_failed'))
    expect(messageText(failed)).toBe("Couldn't save that. Try again.")
    for (const message of [failed, timeUp(failed, 60_000)]) {
      expect(canUndo(message)).toBe(false)
      expect(undoesDelete(message)).toBe(false)
    }
  })

  it('a rename or a letter in a note is your next change: a delete can’t be undone once its message has gone (M5)', () => {
    const shown = heardFrom(rows(0), rows(0, 1, 'session_deleted', 'Write'), rows(1, 1, 'session_deleted', 'Write'))
    expect(canUndo(shown)).toBe(true)
    expect(canUndo(timeUp(shown, 60_000))).toBe(false)
    const gone = timeUp(heardFrom(rows(0), rows(0, 1, 'session_deleted', 'Write')), 60_000)
    expect(canUndo(gone)).toBe(true)
    expect(canUndo(messageStep(gone, { type: 'changed' }))).toBe(false)
  })

  it('nothing else is: a field typed in, or a row held, changes nothing', () => {
    expect(messageFromRows(rows(1, 1), rows(1, 1), 0)).toBeNull()
  })

  it('the timer’s own Undo never brings back a session that was deleted', () => {
    const store = { undoStop: () => true, undoDelete: () => true }
    expect(undoMessage({ kind: 'session_deleted' }, store)).toBeNull()
    expect(undoMessage({ kind: 'undo_failed' }, store)).toBeNull()
    expect(undoMessage({ kind: 'save_failed' }, store)).toBeNull()
  })
})

describe('a session that left a tag’s page (S4, D-186)', () => {
  const news = (count: number, kind: 'session_moved' | 'tag_removed' | 'undo_failed', name = '') => ({ changes: 1, news: { count, kind, name } })
  const hears = (after_: ReturnType<typeof news>): Message => messageStep(NO_MESSAGE, messageFromRows({ changes: 1, news: null }, after_, 0) ?? CHANGED)

  it.each([
    ['session_moved', 'Reading', 'Moved to Reading.'],
    ['session_moved', '<b>', 'Moved to <b>.'],
    ['tag_removed', '', 'Tag removed.'],
  ] as const)('%s "%s": %s With an Undo that has to be saved, shown or gone', (kind, name, text) => {
    const message = hears(news(1, kind, name))
    expect(messageText(message)).toBe(text)
    for (const one of [message, timeUp(message, MESSAGE_MS)]) {
      expect([canUndo(one), undoesDelete(one), undoesTagDelete(one)]).toEqual([true, true, false])
    }
    expect(messageStep(timeUp(message, MESSAGE_MS), CHANGED)).toMatchObject({ kind: null })
  })

  it('a tag’s name is shown as it was typed', () => {
    const markup = renderToStaticMarkup(createElement(MessageBar, { message: hears(news(1, 'session_moved', '<b>')), onEvent: () => undefined, onUndo: () => undefined }))
    expect(markup.split('Moved to &lt;b&gt;.')).toHaveLength(3) // Shown, and read out.
    expect(markup).not.toContain('<b>')
  })

  it('the timer’s own Undo never moves one back', () => {
    const store = createTimerStore(() => ({ now: 0, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
    store.load(null, POMODORO_AND_DEEP_WORK)
    expect(undoMessage({ kind: 'session_moved' }, store)).toBeNull()
    expect(undoMessage({ kind: 'tag_removed' }, store)).toBeNull()
  })
})

describe('tags (D-186)', () => {
  const said = (kind: 'tag_deleted' | 'tag_undo_failed' | 'tag_name_taken' | 'tags_full' | 'save_failed', name = ''): Message => {
    const event = messageFromTagEdits({ news: null }, { news: { count: 1, kind, name } }, 0)
    return event === null ? NO_MESSAGE : messageStep(NO_MESSAGE, event)
  }

  it.each([
    ['tag_deleted', 'Piano', 'Deleted Piano. Its sessions stay in History.', true],
    ['tag_undo_failed', '', "Couldn't save that. Try again.", true],
    ['tags_full', '', 'You can have up to 30 tags.', false],
    ['tag_name_taken', 'Reading', 'You already have a tag called Reading.', false],
    ['save_failed', '', "Couldn't save that. Try again.", false],
  ] as const)('%s: its words, and whether it has an Undo', (kind, name, words, hasUndo) => {
    const message = said(kind, name)
    expect(messageText(message)).toBe(words)
    expect([canUndo(message), undoesTagDelete(message), undoesDelete(message)]).toEqual([hasUndo, hasUndo, false])
    // The timer has nothing of it to bring back.
    expect(undoMessage(message, { undoStop: () => true, undoDelete: () => true })).toBeNull()
    expect(namesTask(message)).toBe(false)
  })

  it('a name is shown as it was typed', () => {
    const message = said('tag_deleted', '<b>Reading</b>')
    const html = renderToStaticMarkup(createElement(MessageBar, { message, onEvent: () => undefined, onUndo: () => undefined }))
    expect(html).toContain('Deleted &lt;b&gt;Reading&lt;/b&gt;. Its sessions stay in History.')
    expect(html).not.toContain('<b>')
  })

  it('the same news says nothing again', () => {
    const news = { count: 3, kind: 'tag_deleted', name: 'Piano' } as const
    expect(messageFromTagEdits({ news }, { news }, 0)).toBeNull()
    expect(messageFromTagEdits({ news: null }, { news: null }, 0)).toBeNull()
  })

  it('the tag on the card that goes with a delete, or comes back with its Undo, is no change of yours; a pick is (U5)', () => {
    const store = createTimerStore(() => ({ now: 0, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
    store.setTagsInUse([AZ_104, WRITING])
    store.load(null, POMODORO_AND_DEEP_WORK)
    const step = (act: () => void): MessageEvent | null => {
      const before = store.getSnapshot()
      act()
      expect(store.getSnapshot().state).not.toBe(before.state)
      return messageFromTimer(before, store.getSnapshot(), 0)
    }
    expect(step(() => store.setTag(AZ_104.id))).toEqual(CHANGED)
    expect(step(() => store.setTagsInUse([WRITING]))).toBeNull()
    expect(step(() => store.setTagsInUse([AZ_104, WRITING]))).toBeNull()
    expect(step(() => store.startWithTag(WRITING.id))).toEqual(CHANGED)
  })
})

describe('where it sits', () => {
  it('moves right of the sidebar at the width where the sidebar shows, and is 24 px from the bottom', () => {
    const css = readFileSync(new URL('MessageBar.css', import.meta.url), 'utf8')
    expect(css).toMatch(/@media \(width >= 796px\) \{\s*\.message \{\s*left: calc\(50% \+ 118px\);/)
    expect(css).toMatch(/bottom: 24px;/)
  })

  it('is as wide as its words only in a narrow window, and never less than 16 px from an edge (D-179)', () => {
    const css = readFileSync(new URL('MessageBar.css', import.meta.url), 'utf8')
    expect(css).toMatch(/max-width: calc\(100% - 32px\);/)
    expect(css.split('max-content')).toHaveLength(2)
    expect(css).toMatch(/@media \(width < 796px\) \{\s*\.message \{\s*width: max-content;\s*\}\s*\}/)
  })

  it('stops after two lines only with a task’s name in it; every other message shows whole (D-179)', () => {
    const css = readFileSync(new URL('MessageBar.css', import.meta.url), 'utf8')
    expect(css.split('-webkit-line-clamp')).toHaveLength(2)
    expect(css).toMatch(/\.message-text-task \{[^}]*-webkit-line-clamp: 2;[^}]*overflow: hidden;/)
    expect(css.match(/\.message-text \{[^}]*\}/)?.[0]).not.toContain('overflow: hidden')
    const kinds: Readonly<Record<MessageKind, boolean>> = { session_deleted: true, session_moved: false, tag_removed: false, stopped_early: false, preset_deleted: false, name_taken: false, undo_failed: false, tag_deleted: false, tag_undo_failed: false, tag_name_taken: false, tags_full: false, save_failed: false }
    for (const [kind, isCut] of Object.entries(kinds) as [MessageKind, boolean][]) {
      const message = after({ type: 'say', kind, name: 'W'.repeat(24), at: 0 })
      expect(namesTask(message), kind).toBe(isCut)
      expect(renderToStaticMarkup(createElement(MessageBar, { message, onEvent: () => undefined, onUndo: () => undefined })).includes('message-text-task'), kind).toBe(isCut)
    }
  })

  it('its status line is always in the page, just before the message and its Undo, and fixed, so it makes no page taller', () => {
    const bar = (message: Message): string => renderToStaticMarkup(createElement(MessageBar, { message, onEvent: () => undefined, onUndo: () => undefined }))
    const line = (words: string): string => `<p class="message-status visually-hidden" role="status">${words}</p>`
    const words = messageText(after(say(0))).replace("'", '&#x27;')
    expect(bar(NO_MESSAGE)).toBe(line(''))
    expect(bar(after(say(0)))).toBe(`${line(words)}<div class="message"><span class="message-text" aria-hidden="true">${words}</span><button type="button" class="message-undo">${UNDO_WORD}</button></div>`)
    // One with nothing to undo has no button.
    const taken = after({ type: 'say', kind: 'name_taken', name: 'Short', at: 0 })
    expect(bar(taken)).toBe(`${line(messageText(taken))}<div class="message"><span class="message-text" aria-hidden="true">You already have a preset called Short.</span></div>`)
    // A name is shown as it was typed, and heard whole however short the message is cut (G1).
    const name = `<b>${'W'.repeat(100)}</b>`
    const long = bar(after({ type: 'say', kind: 'session_deleted', name, at: 0 }))
    expect(long.split(`Deleted &lt;b&gt;${'W'.repeat(100)}&lt;/b&gt;.`)).toHaveLength(3)
    expect(long).toContain(UNDO_WORD)
    // Both classes, so it wins over the position of .visually-hidden, whichever stylesheet comes first.
    const css = readFileSync(new URL('MessageBar.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.message-status\.visually-hidden \{\s*position: fixed;\s*\}/)
  })
})

describe('what a switch in Settings says (C2, C4)', () => {
  const news = (count: number) => ({ news: { count } })

  it('only that it couldn’t be saved, each time', () => {
    expect(messageFromSettings({ news: null }, news(1), 7)).toEqual({ type: 'say', kind: 'save_failed', at: 7 })
    expect(messageFromSettings(news(1), news(2), 9)).toEqual({ type: 'say', kind: 'save_failed', at: 9 })
  })

  it('nothing for a press, or a save that worked: that ends no Undo', () => {
    expect(messageFromSettings({ news: null }, { news: null }, 0)).toBeNull()
    expect(messageFromSettings(news(1), news(1), 0)).toBeNull()
  })
})
