import { describe, expect, it } from 'vitest'
import { DEEP_WORK, POMODORO_AND_DEEP_WORK, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { POMODORO } from './defaults.ts'
import {
  currentPresets,
  changeName,
  heldTo,
  JUST_ADDED,
  limitsLine,
  listView,
  menuView,
  movedAnnouncement,
  moveKey,
  nextInMenu,
  nextNumber,
  nextRow,
  numberKey,
  onceLimits,
  onePresetView,
  PRESETS_CLOSED,
  PRESET_LIST_WORDS,
  type PresetsEvent,
  type PresetsFocus,
  type PresetsState,
  presetsStep,
  presetButton,
  roundBlocks,
  roundLine,
  roundMinutes,
  rowToFocus,
  runPresetsCommands,
  selectedAnnouncement,
  sessionsText,
  spokenNumber,
  typedDigits,
} from './presetList.ts'
import { type Preset, PRESET_WORDS, presetsInUse } from './presets.ts'
import { createTimerStore } from './timerStore.ts'
import { LIMITS, type PresetField, type PresetLengths } from './validation.ts'

// The list of presets, one of them in its place, and "Just this once" (handoff
// 4.3, spec 6.1; D-150, D-177, D-195), without a screen: slice R15's rules L3,
// L5 to L8, L10, C1 to C6, F1 to F5, F9, F10, O3 and O5, and slice R5's M, V and
// T. What the timer does with each change is in presetUse.test.ts, and how it
// looks and where focus really goes, in a browser.

const MINUTE = 60_000
/** Thursday 2026-12-10, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-10T14:00:00Z')

const SHORT = presetRecord('11111111-1111-4111-8111-111111111111', 'Short', { focusMinutes: 15, shortBreakMinutes: 3, longBreakMinutes: 10, longBreakAfter: 4 }, 2)
const THREE: readonly Preset[] = [POMODORO_PRESET, DEEP_WORK, SHORT]

/** The presets on a loaded store, wired as the page wires them: an open field is held by the store (TimerStore.holdField). */
function page(presets: readonly Preset[] = THREE, { unread = false } = {}) {
  const clock = { now: T0 }
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
  store.load(null, presets)
  let presetsNow: PresetsState = PRESETS_CLOSED
  let focus: PresetsFocus | null = null
  const state = () => store.getSnapshot().state

  function send(...events: PresetsEvent[]): void {
    for (const event of events) {
      const step = presetsStep(presetsNow, event, { state: state(), unread })
      ;({ presets: presetsNow, focus } = step)
      store.holdField(presetsNow.field === null && presetsNow.once === null ? null : () => send({ type: 'finish' }))
      runPresetsCommands(store, step.commands)
    }
  }
  return {
    store,
    clock,
    send,
    state,
    /** What is open now, as the page shows it. */
    now: () => currentPresets(presetsNow, state()),
    list: () => listView({ state: state(), unread }),
    /** The preset being changed, or null: the list shows. */
    one: () => onePresetView(currentPresets(presetsNow, state()), { state: state(), unread }),
    /** Where the last event sent focus. */
    focus: () => focus,
    names: () => presetsInUse(state().presets).map(({ name }) => name),
    inUse: () => state().presets.find(({ id }) => id === state().presetId)?.name,
    minutes: () => store.getSnapshot().view.plannedMinutes,
    news: () => store.getSnapshot().presetNews,
    /** What is read out by running `act`, or null. */
    said(act: () => void): string | null {
      const before = store.getSnapshot().announcementCount
      act()
      const { announcement, announcementCount } = store.getSnapshot()
      return announcementCount === before ? null : announcement
    },
    id: (name: string): string => presetsInUse(state().presets).find((item) => item.name === name)?.id ?? 'none',
    pick(name: string): void {
      send({ type: 'pick', presetId: this.id(name) })
    },
    /** The list is open, and its pencil is pressed. */
    change(name: string): void {
      send({ type: 'change', presetId: this.id(name) })
    },
    /** The names of the rows with a tick. */
    ticked(): readonly string[] {
      return (this.list()?.rows ?? []).filter((row) => row.ticked).map((row) => row.name)
    },
  }
}

type Page = ReturnType<typeof page>

/** A press on the preset's name, or E: it opens the list, and closes it. */
const OPEN: PresetsEvent = { type: 'toggle' }
const BACK: PresetsEvent = { type: 'back' }
const typeName = (text: string): PresetsEvent => ({ type: 'type', field: 'name', text })
const inName: PresetsEvent = { type: 'focus', field: 'name' }
const inField = (field: PresetField): PresetsEvent => ({ type: 'focus', field })
const typeIn = (field: PresetField, text: string): PresetsEvent => ({ type: 'type', field, text })
const stepIn = (field: PresetField, by: 1 | -1): PresetsEvent => ({ type: 'step', field, by })

/** Short is in use, and in the list's place. */
function onShort(): Page {
  const app = page()
  app.send(OPEN)
  app.pick('Short')
  app.send(OPEN)
  app.change('Short')
  return app
}

/** Pomodoro is in use, and Short in the list's place. */
function onOther(): Page {
  const app = page()
  app.send(OPEN)
  app.change('Short')
  return app
}

describe('minus and plus (V1)', () => {
  it.each([
    ['focusMinutes', 27, 25, 30],
    ['focusMinutes', 25, 20, 30],
    ['focusMinutes', 15, 15, 20],
    ['focusMinutes', 16, 15, 20],
    ['focusMinutes', 179, 175, 180],
    ['focusMinutes', 180, 175, 180],
    ['shortBreakMinutes', 5, 4, 10],
    ['shortBreakMinutes', 4, 3, 5],
    ['shortBreakMinutes', 6, 5, 10],
    ['shortBreakMinutes', 1, 1, 2],
    ['shortBreakMinutes', 30, 25, 30],
    ['longBreakMinutes', 5, 5, 10],
    ['longBreakMinutes', 60, 55, 60],
    ['longBreakAfter', 4, 3, 5],
    ['longBreakAfter', 5, 4, 6],
    ['longBreakAfter', 2, 2, 3],
    ['longBreakAfter', 8, 7, 8],
  ] as const)('%s %i: %i and %i', (field, value, less, more) => {
    expect([nextNumber(field, value, -1), nextNumber(field, value, 1)]).toEqual([less, more])
  })

  it('change the preset in use at once, and the clock with it; at a limit they change nothing', () => {
    const app = onShort()
    app.send(stepIn('focusMinutes', 1), stepIn('focusMinutes', 1))
    expect(app.minutes()).toBe(25)
    app.send(stepIn('focusMinutes', -1), stepIn('focusMinutes', -1), stepIn('focusMinutes', -1))
    expect(app.state().preset.focusMinutes).toBe(15)
    expect(app.one()?.numbers[0]).toMatchObject({ less: { atLimit: true }, more: { atLimit: false } })
    const before = app.state()
    expect(app.said(() => app.send(stepIn('focusMinutes', -1)))).toBeNull()
    expect(app.state()).toBe(before)
  })

  it('from a number typed in the field, an arrow goes on from there, held to its limits first', () => {
    const app = onShort()
    app.send(inField('focusMinutes'), typeIn('focusMinutes', '27'), stepIn('focusMinutes', -1))
    expect(app.one()?.numbers[0].text).toBe('25')
    app.send(typeIn('focusMinutes', '9'), stepIn('focusMinutes', 1))
    expect(app.state().preset.focusMinutes).toBe(20)
    app.send(typeIn('focusMinutes', ''), stepIn('focusMinutes', 1))
    expect(app.state().preset.focusMinutes).toBe(25)
  })
})

describe('numbers as they are typed (V2, V3)', () => {
  it('only digits get in, three at most', () => {
    expect(['25', '2x5', ' 40 ', '-15', '2.5', 'ten', '1234', '٣٠'].map(typedDigits)).toEqual(['25', '25', '40', '15', '25', '', '123', ''])
  })

  it.each([
    ['focusMinutes', '14', 15, '15', '180', '181', 180],
    ['shortBreakMinutes', '0', 1, '1', '30', '31', 30],
    ['longBreakMinutes', '4', 5, '5', '60', '61', 60],
    ['longBreakAfter', '1', 2, '2', '8', '9', 8],
  ] as const)('%s: %s waits and becomes %i, %s and %s count as you type, %s waits and becomes %i', (field, under, lowest, min, max, over, highest) => {
    for (const inside of [min, max]) {
      const app = onShort()
      app.send(inField(field), typeIn(field, inside))
      expect(app.state().preset[field]).toBe(Number(inside))
    }
    for (const [outside, held] of [
      [under, lowest],
      [over, highest],
    ] as const) {
      const app = onShort()
      const before = app.state().preset[field]
      app.send(inField(field), typeIn(field, outside))
      expect(app.state().preset[field]).toBe(before)
      expect(app.one()?.numbers.find((number) => number.field === field)?.text).toBe(outside)
      app.send({ type: 'finish' })
      expect(app.state().preset[field]).toBe(held)
      expect(app.one()?.numbers.find((number) => number.field === field)?.text).toBe(String(held))
    }
  })

  it('an emptied field goes back to the number from before you went into it', () => {
    const app = onShort()
    app.send(inField('focusMinutes'), typeIn('focusMinutes', '45'), typeIn('focusMinutes', ''), { type: 'finish' })
    expect(app.state().preset.focusMinutes).toBe(15)
  })

  it('Enter keeps the number and leads to Back; Esc puts back the one from before, and the cursor stays (F3, F4)', () => {
    const kept = onShort()
    kept.send(inField('focusMinutes'), typeIn('focusMinutes', '200'), { type: 'enter' })
    expect([kept.state().preset.focusMinutes, kept.focus(), kept.now().field]).toEqual([180, 'back', null])

    const back = onShort()
    back.send(inField('focusMinutes'), typeIn('focusMinutes', '45'), stepIn('focusMinutes', 1), { type: 'escape' })
    expect([back.state().preset.focusMinutes, back.focus(), back.one()?.numbers[0].text]).toEqual([15, null, '15'])
    expect(back.now()).toMatchObject({ editing: SHORT.id, field: { kind: 'focusMinutes' } })
  })
})

describe('the line under the strip (V4, V5)', () => {
  it.each<[PresetLengths, number, string, string]>([
    [POMODORO, 130, '2h 10m with breaks', '2 hours 10 minutes with breaks'],
    // The longest and the shortest there can be.
    [{ focusMinutes: 180, shortBreakMinutes: 30, longBreakMinutes: 60, longBreakAfter: 8 }, 1710, '28h 30m with breaks', '28 hours 30 minutes with breaks'],
    [{ focusMinutes: 15, shortBreakMinutes: 1, longBreakMinutes: 5, longBreakAfter: 2 }, 36, '36m with breaks', '36 minutes with breaks'],
  ])('%o: %i minutes', (lengths, minutes, text, spoken) => {
    expect(roundMinutes(lengths)).toBe(minutes)
    expect(roundLine(lengths)).toEqual({ text, spoken })
    // The strip shows the same round, and ends with the long break.
    const blocks = roundBlocks(lengths)
    expect(blocks.reduce((sum, block) => sum + block.minutes, 0)).toBe(minutes)
    expect(blocks).toHaveLength(2 * lengths.longBreakAfter)
    expect(blocks.at(-1)).toEqual({ kind: 'break', minutes: lengths.longBreakMinutes })
  })

  it('shows the limits of the number you are in, and the round again once you leave', () => {
    expect((Object.keys(LIMITS) as PresetField[]).map((field) => limitsLine(field)).toSorted()).toEqual(
      ['15 to 180 minutes.', '1 to 30 minutes.', '5 to 60 minutes.', '2 to 8 sessions.'].toSorted(),
    )
    const app = onShort()
    expect(app.one()?.line.text).toBe('1h 19m with breaks')
    app.send(inField('longBreakAfter'))
    expect(app.one()?.line).toEqual({ text: '2 to 8 sessions.', spoken: '2 to 8 sessions.' })
    app.send(inName)
    expect(app.one()?.line.text).toBe('1h 19m with breaks')
  })
})

describe('what is read out (P9)', () => {
  it('the number after minus or plus, and the preset picked; nothing while you type', () => {
    expect([spokenNumber('focusMinutes', 30), spokenNumber('shortBreakMinutes', 1), spokenNumber('longBreakAfter', 5)]).toEqual(['30 minutes', '1 minute', '5 sessions'])
    const app = page()
    app.send(OPEN)
    expect(app.said(() => app.pick('Short'))).toBe('Short selected')
    app.send(OPEN)
    app.change('Short')
    expect(app.said(() => app.send(stepIn('focusMinutes', 1)))).toBe('20 minutes')
    expect(app.said(() => app.send(inField('focusMinutes'), typeIn('focusMinutes', '50'), { type: 'enter' }))).toBeNull()
    expect(app.said(() => app.send(inName, typeName('Shorter'), { type: 'finish' }))).toBeNull()
  })

  it('a pick replaces what was read out before it, and the next change of the timer replaces that (D-99)', () => {
    const app = page()
    app.store.act('start')
    app.clock.now += 20 * MINUTE
    app.store.act('stop')
    app.store.act('skip')
    expect(app.store.getSnapshot().announcement).not.toBe('')
    app.send(OPEN)
    app.pick('Deep work')
    expect(app.store.getSnapshot().announcement).toBe('Deep work selected')
    app.store.act('start')
    expect(app.store.getSnapshot().announcement).toBe('Focus started.')
  })

  it('a pick the timer refuses isn’t read out as selected: the reason is (D-90)', () => {
    const app = page()
    app.store.act('start')
    const { state } = app.store.getSnapshot()
    runPresetsCommands(app.store, [{ type: 'pick', presetId: DEEP_WORK.id, announcement: selectedAnnouncement(DEEP_WORK) }])
    expect(app.store.getSnapshot().announcement).toBe(PRESET_WORDS.focusUnderWay)
    expect(app.store.getSnapshot().state).toBe(state)
  })

  it('nothing says that the list opened or closed: focus moves into it and out of it (F9)', () => {
    const app = page()
    expect(app.said(() => app.send(OPEN))).toBeNull()
    expect(app.said(() => app.send(OPEN))).toBeNull()
    expect(app.said(() => app.send(OPEN, { type: 'change', presetId: SHORT.id }, BACK, { type: 'close' }))).toBeNull()
  })
})

describe('a name as it is typed (M1)', () => {
  it('each letter of "Shorter" beside a "Short": what is stored after each one', () => {
    const app = page()
    app.send(OPEN)
    app.change('Deep work')
    app.send(inName)
    const stored = ['S', 'Sh', 'Sho', 'Shor', 'Short', 'Shorte', 'Shorter'].map((typed) => {
      app.send(typeName(typed))
      expect(app.one()?.nameText).toBe(typed)
      return app.names()[1]
    })
    expect(stored).toEqual(['S', 'Sh', 'Sho', 'Shor', 'Shor', 'Shorte', 'Shorter'])
    expect(app.news()).toBeNull()
  })

  it('a taken one waits in the field: the timer isn’t even asked to store it', () => {
    const app = page()
    app.send(OPEN)
    app.change('Deep work')
    app.send(inName, typeName('Shor'))
    expect(presetsStep(app.now(), typeName('Short'), { state: app.state(), unread: false }).commands).toEqual([])
  })

  it('without the spaces at its ends, 24 Unicode characters at most, and never empty', () => {
    const app = onShort()
    app.send(inName, typeName('  Read  '))
    expect([app.names()[2], app.one()?.nameText]).toEqual(['Read', '  Read  '])
    app.send(typeName('A'.repeat(24)))
    expect(app.names()[2]).toBe('A'.repeat(24))
    app.send(typeName('🍅'.repeat(25)))
    expect(app.names()[2]).toBe('🍅'.repeat(24))
    for (const empty of ['', '   ']) {
      app.send(typeName(empty))
      expect(app.names()[2]).toBe('🍅'.repeat(24))
    }
  })
})

// Slice R12's K12 (D-190).
describe('a full name (24)', () => {
  const FULL = 'Deep work before breakfast'.slice(0, 24)

  function onFull(): Page {
    const app = onShort()
    app.send(inName, typeName(FULL))
    expect([FULL.length, app.names()[2]]).toEqual([24, FULL])
    return app
  }

  it('takes no letter in the middle, at the start or at the end, and keeps its end', () => {
    for (const at of [0, 4, 24]) {
      const app = onFull()
      app.send(typeName(`${FULL.slice(0, at)}x${FULL.slice(at)}`))
      expect([app.one()?.nameText, app.names()[2]], `at ${at}`).toEqual([FULL, FULL])
    }
  })

  it('takes as much of a paste as fits, and a letter in place of another', () => {
    const app = onFull()
    app.send(typeName(FULL.slice(2)), typeName(`Sleepy${FULL.slice(2)}`))
    expect(app.names()[2]).toBe(`Sl${FULL.slice(2)}`)
    app.send(typeName(`Tl${FULL.slice(2)}`))
    expect(app.names()[2]).toBe(`Tl${FULL.slice(2)}`)
  })
})

describe('leaving a name (M2 to M5)', () => {
  it.each<[string, (app: Page) => void]>([
    ['Tab or a click', (app) => app.send({ type: 'finish' })],
    ['Enter', (app) => app.send({ type: 'enter' })],
    ['Back', (app) => app.send(BACK)],
    ['closing the list', (app) => app.send(OPEN)],
    ['a press beside it', (app) => app.send({ type: 'press_beside', onStart: false })],
    ['a press on Start focus', (app) => app.send({ type: 'press_beside', onStart: true })],
    ['Tab past its end', (app) => app.send({ type: 'left' })],
    ['N', (app) => app.send({ type: 'notes_toggled' })],
    ['the tag list', (app) => app.send({ type: 'tag_list_opened' })],
    ['another page', (app) => app.send({ type: 'leave_page' })],
    ['Start', (app) => app.store.act('start')],
    ['a pick in the pop-out', (app) => void app.store.switchPreset(POMODORO_PRESET.id)],
    ['Use here in another tab', (app) => void app.store.unload()],
  ])('%s: an emptied one goes back to the one from before; so does a taken one, and the message names the other as it is written', (_how, leave) => {
    const emptied = onShort()
    emptied.send(inName, typeName('Sho'), typeName(''))
    leave(emptied)
    expect(emptied.names()[2]).toBe('Short')
    expect(emptied.news()).toBeNull()

    const taken = onShort()
    taken.send(inName, typeName('Shor'), typeName(' deep WORK '))
    leave(taken)
    expect(taken.names()[2]).toBe('Short')
    expect(taken.news()).toMatchObject({ kind: 'name_taken', name: 'Deep work' })
  })

  it('plus finishes it too', () => {
    const app = onShort()
    app.send(inName, typeName(''), { type: 'add' })
    expect(app.names()).toEqual(['Pomodoro', 'Deep work', 'Short', 'New preset'])
  })

  it('Delete finishes it first, so Undo brings back the finished name', () => {
    const app = onShort()
    app.send(inName, typeName(''), { type: 'delete' })
    expect(app.news()).toMatchObject({ kind: 'preset_deleted', name: 'Short' })
    app.store.undoDelete()
    expect(app.names()).toEqual(['Pomodoro', 'Deep work', 'Short'])
  })

  it('Esc puts back the old name with no message, and the cursor stays; Enter keeps the new one, and leads to Back (F3, F4)', () => {
    const app = onShort()
    app.send(inName, typeName('Shor'), typeName('Deep work'), { type: 'escape' })
    expect([app.names()[2], app.news(), app.focus(), app.one()?.nameText]).toEqual(['Short', null, null, 'Short'])
    expect(app.now().field).toMatchObject({ kind: 'name', text: 'Short' })
    app.send(typeName('Shorter'), { type: 'enter' })
    expect([app.names()[2], app.news(), app.focus(), app.now().field]).toEqual(['Shorter', null, 'back', null])
  })

  it('its own name in other capitals isn’t taken', () => {
    const app = onShort()
    app.send(inName, typeName('SHORT'), { type: 'finish' })
    expect([app.names()[2], app.news()]).toEqual(['SHORT', null])
  })

  it('the browser saying again that the field has focus keeps what Esc would put back', () => {
    const app = onShort()
    app.send(inName, typeName('Shorter'), inName, { type: 'escape' })
    expect(app.names()[2]).toBe('Short')
  })
})

describe('opening and closing (L7, F1, F3, F5)', () => {
  it('the name or E opens it, with focus on the row in use, and closes it, with focus on the main button; so does Esc', () => {
    for (const close of [OPEN, { type: 'close' }] as const) {
      const app = page()
      app.send(OPEN)
      expect([app.now().open, app.now().editing, app.focus()]).toEqual([true, null, 'row_in_use'])
      app.send(close)
      expect([app.now(), app.focus()]).toEqual([PRESETS_CLOSED, 'primary'])
    }
  })

  it('the name and E close it from one preset too, in one step', () => {
    const app = onOther()
    app.send(OPEN)
    expect([app.now(), app.focus()]).toEqual([PRESETS_CLOSED, 'primary'])
  })

  it('the pencil leads to Back; Back and Esc lead to that preset’s row (F2)', () => {
    for (const back of [BACK, { type: 'close' }] as const) {
      const app = onOther()
      expect([app.now().editing, app.focus(), app.one()?.nameText]).toEqual([SHORT.id, 'back', 'Short'])
      app.send(back)
      expect([app.now().open, app.now().editing, app.focus()]).toEqual([true, null, { row: SHORT.id }])
    }
  })

  it('that is the row of the one in use if the preset is gone (F2)', () => {
    const app = page()
    expect([rowToFocus({ row: SHORT.id }, app.state()), rowToFocus('row_in_use', app.state()), rowToFocus({ row: 'gone' }, app.state())]).toEqual([SHORT.id, POMODORO_PRESET.id, POMODORO_PRESET.id])
    app.store.deletePreset(SHORT.id)
    expect(rowToFocus({ row: SHORT.id }, app.state())).toBe(POMODORO_PRESET.id)
  })

  it('Esc goes one step at a time: what you typed, then the list, then it closes (F3)', () => {
    for (const typing of [[inName, typeName('Shorter')], [inField('focusMinutes'), typeIn('focusMinutes', '40')], [inField('focusMinutes'), typeIn('focusMinutes', '4')], [inField('focusMinutes'), typeIn('focusMinutes', '')]]) {
      const app = onOther()
      const { name, focusMinutes } = SHORT
      app.send(...typing, { type: 'escape' })
      expect([app.now().editing, app.now().field?.kind, app.focus()]).toEqual([SHORT.id, typing[0].type === 'focus' ? typing[0].field : '', null])
      expect(app.state().presets.find(({ id }) => id === SHORT.id)).toMatchObject({ name, focusMinutes })
      app.send({ type: 'escape' })
      expect([app.now().open, app.now().editing, app.now().field, app.focus()]).toEqual([true, null, null, { row: SHORT.id }])
      app.send({ type: 'close' })
      expect([app.now().open, app.focus()]).toEqual([false, 'primary'])
    }
  })

  it('Esc in a field with nothing changed leads to the list at once (F3)', () => {
    for (const field of [inName, inField('longBreakAfter')]) {
      const app = onOther()
      app.send(field, { type: 'escape' })
      expect([app.now().open, app.now().editing, app.focus()]).toEqual([true, null, { row: SHORT.id }])
    }
  })

  it('a press beside it, and Tab past its ends, move no focus: that is where the press or Tab went (L7)', () => {
    for (const event of [{ type: 'press_beside', onStart: false }, { type: 'left' }] as const) {
      const app = page()
      app.send(OPEN, event)
      expect([app.now(), app.focus()]).toEqual([PRESETS_CLOSED, null])
      // Closed, it stays closed.
      app.send(event)
      expect([app.now(), app.focus()]).toEqual([PRESETS_CLOSED, null])
    }
  })

  it('N closes it, with focus on the main button, for it was in the list; closed, N moves none (F5)', () => {
    const app = page()
    app.send(OPEN, { type: 'notes_toggled' })
    expect([app.now(), app.focus()]).toEqual([PRESETS_CLOSED, 'primary'])
    app.send({ type: 'notes_toggled' })
    expect([app.now(), app.focus()]).toEqual([PRESETS_CLOSED, null])
  })

  it('the card’s tag list opening closes it, finishes the name you were typing, and takes away a new preset nobody touched (D-186, slice R8b: P7)', () => {
    const naming = onShort()
    naming.send(inName, typeName('Sprint'), { type: 'tag_list_opened' })
    // Focus goes to the list's field, so not here, and nothing is read out.
    expect([naming.now().open, naming.focus(), naming.names().includes('Sprint')]).toEqual([false, null, true])

    const adding = page()
    adding.send(OPEN, { type: 'add' })
    expect(adding.names()).toHaveLength(4)
    adding.send({ type: 'tag_list_opened' })
    expect([adding.now().open, adding.names()]).toEqual([false, page().names()])
    // One you did something with stays.
    adding.send(OPEN, { type: 'add' }, stepIn('focusMinutes', 1), { type: 'tag_list_opened' })
    expect(adding.names()).toHaveLength(4)

    // Closed, it stays closed.
    const closed = page()
    closed.send({ type: 'tag_list_opened' })
    expect([closed.now().open, closed.focus()]).toEqual([false, null])
  })

  it('only before a focus session: a start closes it, and it stays closed in a session, on a break and while one is on offer', () => {
    const app = page()
    app.send(OPEN)
    app.store.act('start')
    expect(app.now().open).toBe(false)
    const closed = (): void => {
      app.send(OPEN)
      expect(app.now().open).toBe(false)
    }
    closed()
    app.clock.now += 25 * MINUTE
    app.store.tick()
    expect(app.store.getSnapshot().view).toMatchObject({ mode: 'short_break', status: 'idle' })
    closed()
    app.store.act('start')
    closed()
    // It doesn't come back by itself with the next session.
    app.store.act('skip')
    expect(app.now().open).toBe(false)
  })
})

describe('the list (L3, L5, L6)', () => {
  it('has the presets in order, with a tick on the one in use and "4 × 25 min"', () => {
    const app = onShort()
    expect(app.list()?.rows).toEqual([
      { id: POMODORO_PRESET.id, name: 'Pomodoro', sessions: '4 × 25 min', ticked: false },
      { id: DEEP_WORK.id, name: 'Deep work', sessions: '2 × 50 min', ticked: false },
      { id: SHORT.id, name: 'Short', sessions: '4 × 15 min', ticked: true },
    ])
    expect([sessionsText({ longBreakAfter: 8, focusMinutes: 180 }), changeName(SHORT), PRESET_LIST_WORDS.list, PRESET_LIST_WORDS.names]).toEqual(['8 × 180 min', 'Change Short', 'Presets', 'Preset'])
  })

  it('no row has a tick while "Just this once" is set, until a pick: also of the one in use, which ends it', () => {
    const app = page()
    app.store.editLength(40)
    expect([app.minutes(), app.ticked()]).toEqual([40, []])
    app.send(OPEN)
    expect(app.said(() => app.pick('Pomodoro'))).toBe('Pomodoro selected')
    expect([app.minutes(), app.ticked(), app.now(), app.focus()]).toEqual([25, ['Pomodoro'], PRESETS_CLOSED, 'primary'])
  })

  it('a pick uses the preset, closes the list and leads to the main button', () => {
    const app = page()
    app.send(OPEN)
    app.pick('Short')
    expect([app.inUse(), app.minutes(), app.now(), app.focus()]).toEqual(['Short', 15, PRESETS_CLOSED, 'primary'])
    // Closed, there is nothing to pick.
    app.pick('Deep work')
    expect(app.inUse()).toBe('Short')
  })

  it('no New preset at 12, and no trash can with one left; the last can’t be deleted (C5)', () => {
    const app = page([POMODORO_PRESET])
    app.send(OPEN)
    app.change('Pomodoro')
    expect([app.list()?.canAdd, app.one()?.canDelete]).toEqual([true, false])
    app.send({ type: 'delete' })
    expect(app.names()).toEqual(['Pomodoro'])
    for (let count = 2; count <= 12; count += 1) {
      app.send(BACK, { type: 'add' }, typeName(`Preset ${count}`))
    }
    expect(app.names()).toHaveLength(12)
    expect([app.list()?.canAdd, app.one()?.canDelete]).toEqual([false, true])
    app.send(BACK, { type: 'add' })
    expect([app.names().length, app.now().editing]).toEqual([12, null])
  })

  it('Up, Down, Home and End go over the rows and New preset, and stop at the ends (F1)', () => {
    const key = (name: string, index: number, held: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey', boolean>> = {}) =>
      nextRow({ key: name, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...held }, index, 4)
    expect([key('ArrowDown', 0), key('ArrowDown', 3), key('ArrowUp', 1), key('ArrowUp', 0), key('Home', 2), key('End', 1)]).toEqual([1, 3, 0, 0, 0, 3])
    expect([key('ArrowLeft', 1), key('Enter', 1), key('ArrowDown', 1, { altKey: true }), key('ArrowUp', 1, { metaKey: true }), key('Home', 1, { ctrlKey: true })]).toEqual([null, null, null, null, null])
  })
})

describe('changing one (C1 to C6)', () => {
  it('its name and its four numbers', () => {
    const app = onOther()
    expect(app.one()).toMatchObject({ id: SHORT.id, nameText: 'Short', canDelete: true })
    expect(app.one()?.numbers.map(({ label, text, unit }) => [label, text, unit])).toEqual([
      ['Focus', '15', 'min'],
      ['Short break', '3', 'min'],
      ['Sessions', '4', ''],
      ['Long break', '10', 'min'],
    ])
  })

  it('one that isn’t in use: the clock, the dots, the name on the card and the preset in use stay (C3)', () => {
    const app = onOther()
    const { preset, presetId, timer } = app.state()
    app.send(stepIn('focusMinutes', 1), stepIn('longBreakAfter', 1), inField('focusMinutes'), typeIn('focusMinutes', '45'), inName, typeName('Shorter'), { type: 'enter' })
    expect(app.state().presets.find(({ id }) => id === SHORT.id)).toMatchObject({ name: 'Shorter', focusMinutes: 45, longBreakAfter: 5 })
    expect(app.state()).toMatchObject({ preset, presetId, timer })
    expect([app.minutes(), presetButton(app.state(), true).text, app.ticked()]).toEqual([25, 'Pomodoro', ['Pomodoro']])
    // Nor does the pencil put it in use, or the way back.
    app.send(BACK, OPEN)
    expect(app.inUse()).toBe('Pomodoro')
  })

  it('one that isn’t in use leaves "Just this once" alone', () => {
    const app = page()
    app.store.editLength(40)
    app.send(OPEN)
    app.change('Short')
    app.send(stepIn('focusMinutes', 1), BACK, { type: 'close' })
    expect([app.minutes(), app.state().justOnce, app.ticked()]).toEqual([40, true, []])
  })

  it('New preset is in use at once, and shows here with its name to be typed (C4)', () => {
    const app = page()
    app.send(OPEN, { type: 'add' })
    expect([app.inUse(), app.focus(), app.now().open, app.one()?.nameText]).toEqual(['New preset', 'name', true, 'New preset'])
    // It goes by its own ID as soon as it has one.
    expect(app.now().editing).toBe(app.state().presetId)
    expect(app.now().editing).not.toBe(JUST_ADDED)
    // And stays once it is somebody's.
    app.send(stepIn('focusMinutes', 1))
    expect([app.one()?.numbers[0].text, app.minutes()]).toEqual(['30', 30])
  })

  it.each<[string, readonly PresetsEvent[]]>([
    ['Back', [BACK]],
    ['Esc', [{ type: 'close' }]],
    ['Esc in its name', [inName, { type: 'escape' }]],
    ['the name or E', [OPEN]],
    ['a press beside it', [{ type: 'press_beside', onStart: false }]],
    ['Tab past its end', [{ type: 'left' }]],
    ['N', [{ type: 'notes_toggled' }]],
    ['the tag list', [{ type: 'tag_list_opened' }]],
    ['another page', [{ type: 'leave_page' }]],
  ])('%s: a new preset nobody touched goes, and the one before is in use again; one that was changed stays (C4)', (_how, events) => {
    const app = onShort()
    app.send(BACK, { type: 'add' }, ...events)
    expect([app.names(), app.inUse(), app.minutes()]).toEqual([['Pomodoro', 'Deep work', 'Short'], 'Short', 15])

    const changed = onShort()
    changed.send(BACK, { type: 'add' }, stepIn('focusMinutes', 1), ...events)
    expect([changed.names().at(-1), changed.inUse()]).toEqual(['New preset', 'New preset'])
  })

  it('a press on Start focus starts what the clock shows: an untouched new preset stays for it, and is then yours (L8, D-177)', () => {
    const app = page()
    app.send(OPEN)
    app.pick('Deep work')
    app.send(OPEN, { type: 'add' })
    expect(app.minutes()).toBe(25)
    app.send({ type: 'press_beside', onStart: true })
    expect([app.now(), app.minutes(), app.names().length]).toEqual([PRESETS_CLOSED, 25, 4])
    app.store.act('start')
    expect(app.store.getSnapshot().view).toMatchObject({ status: 'running', plannedMinutes: 25 })
    app.store.dropUntouched()
    expect([app.names().at(-1), app.inUse()]).toEqual(['New preset', 'New preset'])
  })

  it('the trash can takes the one shown, not the one in use, and leads to the row in use (C5)', () => {
    const app = onOther()
    app.send({ type: 'delete' })
    expect([app.names(), app.inUse(), app.focus()]).toEqual([['Pomodoro', 'Deep work'], 'Pomodoro', 'row_in_use'])
    expect(app.now()).toEqual({ ...PRESETS_CLOSED, open: true })
    expect(app.news()).toMatchObject({ kind: 'preset_deleted', name: 'Short' })

    const inUse = onShort()
    inUse.send({ type: 'delete' })
    expect([inUse.inUse(), inUse.focus(), inUse.names(), inUse.now().open]).toEqual(['Pomodoro', 'row_in_use', ['Pomodoro', 'Deep work'], true])
  })

  it('if it goes, by a pick in the pop-out say, the list shows (F10)', () => {
    const app = page()
    app.send(OPEN, { type: 'add' }, inName, typeName('New preset'))
    app.store.switchPreset(SHORT.id)
    expect([app.now(), app.one(), app.names().length]).toEqual([{ ...PRESETS_CLOSED, open: true }, null, 3])
  })

  it('a pick in the pop-out leaves one that stays where it is, with what is typed in it', () => {
    const app = onOther()
    app.send(inField('focusMinutes'), typeIn('focusMinutes', '4'))
    app.store.switchPreset(DEEP_WORK.id)
    expect([app.now().editing, app.inUse()]).toEqual([SHORT.id, 'Deep work'])
  })

  it('a pick between sessions: the next one earns the long break once the count reaches the new preset’s sessions (D-90)', () => {
    const app = page()
    for (const session of [1, 2]) {
      app.store.act('start')
      app.clock.now += 25 * MINUTE
      app.store.tick()
      // Pomodoro has its long break after 4.
      expect(app.store.getSnapshot().view, `session ${session}`).toMatchObject({ mode: 'short_break', status: 'idle' })
      app.store.act('skip')
    }
    app.send(OPEN)
    app.pick('Deep work')
    app.store.act('start')
    app.clock.now += 50 * MINUTE
    app.store.tick()
    // Deep work has it after 2, and it is 20 minutes long.
    expect(app.store.getSnapshot().view).toMatchObject({ mode: 'long_break', status: 'idle', plannedMinutes: 20 })
  })

  it('plus again adds nothing, and goes back to the name (N5)', () => {
    const app = page()
    app.send(OPEN, { type: 'add' }, { type: 'add' })
    expect([app.names().length, app.focus()]).toEqual([4, 'name'])
    app.send(inName, typeName('Read'), { type: 'add' })
    expect(app.names()).toEqual(['Pomodoro', 'Deep work', 'Short', 'Read', 'New preset'])
  })
})

describe('moving a preset (O3, O5)', () => {
  const idOf = (app: Page, name: string): string => presetsInUse(app.state().presets).find((item) => item.name === name)?.id ?? 'none'
  const drop = (app: Page, name: string, toIndex: number): void => app.send({ type: 'drop', presetId: idOf(app, name), toIndex })
  const move = (app: Page, name: string, by: 1 | -1): void => app.send({ type: 'move', presetId: idOf(app, name), by })

  it('letting go of a row gives it its place, says so, and leaves the list open with focus on that row; what is in use stays in use (O3)', () => {
    const app = page()
    app.send(OPEN)
    expect(app.said(() => drop(app, 'Short', 1))).toBe('Short, 2 of 3')
    expect([app.names(), app.inUse(), app.focus()]).toEqual([['Pomodoro', 'Short', 'Deep work'], 'Pomodoro', { row: SHORT.id }])
    expect(app.said(() => drop(app, 'Pomodoro', 2))).toBe('Pomodoro, 3 of 3')
    expect([app.names(), app.inUse(), app.now()]).toEqual([['Short', 'Deep work', 'Pomodoro'], 'Pomodoro', { ...PRESETS_CLOSED, open: true }])
  })

  it('only the moved preset’s record changes', () => {
    const app = page()
    app.send(OPEN)
    const before = app.state().presets
    drop(app, 'Short', 0)
    const { presets } = app.state()
    expect(before.filter((preset) => !presets.includes(preset)).map(({ name }) => name)).toEqual(['Short'])
  })

  it('letting go where it was, and putting it back, change nothing and say nothing; focus goes to that row, and the list stays open', () => {
    const app = page()
    app.send(OPEN)
    const { presets } = app.state()
    expect(app.said(() => drop(app, 'Short', 2))).toBeNull()
    expect(app.focus()).toEqual({ row: SHORT.id })
    app.send(OPEN, OPEN)
    expect(app.said(() => app.send({ type: 'put_back', presetId: SHORT.id }))).toBeNull()
    expect([app.focus(), app.state().presets === presets, app.now().open]).toEqual([{ row: SHORT.id }, true, true])
  })

  it('Alt with Up or Down moves it one place, says so, and leaves focus on it; the ends don’t wrap around', () => {
    const app = page()
    app.send(OPEN)
    expect(app.said(() => move(app, 'Short', -1))).toBe('Short, 2 of 3')
    expect(app.said(() => move(app, 'Short', -1))).toBe('Short, 1 of 3')
    expect([app.names(), app.focus()]).toEqual([['Short', 'Pomodoro', 'Deep work'], null])
    expect(app.said(() => move(app, 'Short', -1))).toBeNull()
    expect(app.said(() => move(app, 'Deep work', 1))).toBeNull()
    expect(app.names()).toEqual(['Short', 'Pomodoro', 'Deep work'])
  })

  it('only Alt with Up or Down is that key (O5)', () => {
    const key = (name: string, held: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>> = { altKey: true }) =>
      moveKey({ key: name, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...held })
    expect([key('ArrowUp'), key('ArrowDown'), key('ArrowLeft'), key('ArrowRight'), key('Home')]).toEqual([-1, 1, null, null, null])
    expect([key('ArrowUp', {}), key('ArrowDown', { altKey: true, ctrlKey: true }), key('ArrowDown', { altKey: true, metaKey: true }), key('ArrowDown', { altKey: true, shiftKey: true })]).toEqual([null, null, null, null])
  })

  it('with one preset there is nowhere to move it; a preset that is gone moves nothing', () => {
    const app = page([POMODORO_PRESET])
    app.send(OPEN)
    expect(app.said(() => move(app, 'Pomodoro', 1))).toBeNull()
    expect(app.said(() => app.send({ type: 'drop', presetId: 'none', toIndex: 0 }))).toBeNull()
    expect(app.names()).toEqual(['Pomodoro'])
  })

  it('a move the timer refuses isn’t read out as one: the reason is (W1)', () => {
    const app = page()
    app.store.act('start')
    const { presets } = app.state()
    runPresetsCommands(app.store, [{ type: 'move', presetId: SHORT.id, toIndex: 0, announcement: movedAnnouncement(SHORT, 0, 3) }])
    expect(app.store.getSnapshot().announcement).toBe(PRESET_WORDS.focusUnderWay)
    expect(app.state().presets).toBe(presets)
  })
})

describe('presets that can’t be read (U1)', () => {
  it('there is nothing in it but one line, with focus on the list; nothing says it, and no event changes a preset (L10)', () => {
    const app = page(THREE, { unread: true })
    expect(PRESET_LIST_WORDS.unread).toBe("Presets can't be changed right now.")
    expect(app.said(() => app.send(OPEN))).toBeNull()
    expect([app.now().open, app.focus(), app.list(), app.one()]).toEqual([true, 'row_in_use', null, null])
    const before = app.state()
    app.send({ type: 'change', presetId: SHORT.id }, { type: 'pick', presetId: SHORT.id }, { type: 'add' }, { type: 'delete' }, inName, typeName('X'), stepIn('focusMinutes', 1), { type: 'finish' })
    expect([app.state() === before, app.now()]).toEqual([true, { ...PRESETS_CLOSED, open: true }])
  })

  it('"Just this once" still works', () => {
    const app = page(THREE, { unread: true })
    app.send({ type: 'clock' }, { type: 'once_type', text: '40' }, { type: 'enter' })
    expect(app.minutes()).toBe(40)
  })
})

describe('"Just this once" (O5, T1, T3, T4)', () => {
  /** The timer before a run in `mode`, reached as you would. */
  function before(mode: 'focus' | 'short_break' | 'long_break'): Page {
    const app = page()
    for (let done = 0; mode !== 'focus' && done < (mode === 'short_break' ? 1 : 4); done += 1) {
      if (app.store.getSnapshot().view.mode !== 'focus') {
        app.store.act('skip')
      }
      app.store.act('start')
      app.clock.now += 25 * MINUTE
      app.store.tick()
    }
    expect(app.store.getSnapshot().view).toMatchObject({ mode, status: 'idle' })
    return app
  }
  const typeOnce = (text: string): PresetsEvent => ({ type: 'once_type', text })

  it.each([
    ['focus', '15 to 180 minutes', [['14', 15], ['15', 15], ['180', 180], ['181', 180]]],
    ['short_break', '1 to 30 minutes', [['0', 1], ['1', 1], ['30', 30], ['31', 30]]],
    ['long_break', '5 to 60 minutes', [['4', 5], ['5', 5], ['60', 60], ['61', 60]]],
  ] as const)('%s, %s: held to the limits, and the preset stays as it is', (mode, limits, cases) => {
    expect(onceLimits(mode)).toBe(limits)
    for (const [typed, held] of cases) {
      const app = before(mode)
      const { preset, presets } = app.state()
      app.send({ type: 'clock' }, typeOnce(typed), { type: 'enter' })
      expect([typed, app.minutes(), app.focus(), app.now().once]).toEqual([typed, held, 'primary', null])
      expect(app.state()).toMatchObject({ preset, presets })
    }
  })

  it('opens with the length on the clock, which follows as you type; a number outside the limits waits', () => {
    const app = page()
    app.send({ type: 'clock' })
    expect([app.now().once?.text, app.focus()]).toEqual(['25', 'once'])
    app.send(typeOnce('4'))
    expect(app.minutes()).toBe(25)
    app.send(typeOnce('40'))
    expect(app.minutes()).toBe(40)
    app.send(typeOnce(''))
    expect(app.minutes()).toBe(40)
  })

  it('Enter, a press elsewhere and the clock keep the length; Esc puts back the one from before, marked as it was', () => {
    for (const [keep, focus] of [
      [{ type: 'enter' }, 'primary'],
      [{ type: 'once_leave' }, null],
      [{ type: 'clock' }, 'clock'],
    ] as const) {
      const app = page()
      app.send({ type: 'clock' }, typeOnce('200'), keep)
      expect([app.minutes(), app.focus(), app.now().once]).toEqual([180, focus, null])
    }
    const app = page()
    app.send({ type: 'clock' }, typeOnce('40'), { type: 'escape' })
    expect([app.minutes(), app.state().justOnce, app.focus()]).toEqual([25, undefined, 'clock'])
    app.send({ type: 'clock' }, typeOnce('40'), { type: 'enter' }, { type: 'clock' }, typeOnce('50'), { type: 'escape' })
    expect([app.minutes(), app.state().justOnce]).toEqual([40, true])
  })

  it('Esc keeps a length marked although the preset was stepped to the same number meanwhile', () => {
    const app = page()
    const stepPomodoro = (): void => {
      app.send(OPEN)
      app.change('Pomodoro')
      app.send(stepIn('focusMinutes', 1))
    }
    app.send({ type: 'clock' }, typeOnce('30'), { type: 'enter' })
    stepPomodoro()
    expect(app.state()).toMatchObject({ justOnce: true, preset: { focusMinutes: 30 } })
    app.send({ type: 'clock' }, typeOnce('45'), { type: 'escape' })
    stepPomodoro()
    expect([app.minutes(), app.state().preset.focusMinutes, app.state().justOnce]).toEqual([30, 35, true])
  })

  it('an emptied field goes back to the length from before', () => {
    const app = page()
    app.send({ type: 'clock' }, typeOnce('40'), typeOnce(''), { type: 'once_leave' })
    expect([app.minutes(), app.state().justOnce]).toEqual([25, undefined])
  })

  it('the arrows step it, and say so', () => {
    const app = page()
    app.send({ type: 'clock' })
    expect(app.said(() => app.send({ type: 'once_step', by: 1 }))).toBe('30 minutes')
    expect([app.minutes(), app.now().once?.text]).toEqual([30, '30'])
    app.send(typeOnce('9'), { type: 'once_step', by: -1 })
    expect(app.minutes()).toBe(15)
    expect(app.said(() => app.send({ type: 'once_step', by: -1 }))).toBeNull()
  })

  it('opening the list closes it, and opening it closes the list (T4, D-195)', () => {
    const app = page()
    app.send({ type: 'clock' }, typeOnce('200'), OPEN)
    expect(app.now()).toMatchObject({ open: true, once: null })
    expect(app.minutes()).toBe(180)
    app.send({ type: 'clock' })
    expect(app.now()).toMatchObject({ open: false, once: { text: '180' } })
  })

  it('a start in the pop-out finishes it and closes it, for a session and for a break; so does Skip break', () => {
    for (const mode of ['focus', 'short_break'] as const) {
      const app = before(mode)
      app.send({ type: 'clock' }, typeOnce('999'))
      app.store.act('start')
      expect(app.now().once).toBeNull()
      expect(app.store.getSnapshot().view).toMatchObject({ status: 'running', plannedMinutes: mode === 'focus' ? 180 : 30 })
    }
    const app = before('short_break')
    app.send({ type: 'clock' })
    app.store.act('skip')
    expect(app.now().once).toBeNull()
  })

  it('a pick in the pop-out closes it, and what was typed in it doesn’t reach the new preset (D-121)', () => {
    const app = page()
    app.send({ type: 'clock' }, typeOnce('40'))
    app.store.switchPreset(DEEP_WORK.id)
    expect(app.now().once).toBeNull()
    expect(app.minutes()).toBe(50)
    // The box is gone from the page by then; a late blur of its field changes nothing.
    app.send({ type: 'finish' })
    expect([app.minutes(), app.state().justOnce ?? false]).toEqual([50, false])
  })

  it('another window coming to the front finishes the number and leaves the box open', () => {
    const app = page()
    app.send({ type: 'clock' }, typeOnce('9'), { type: 'finish' })
    expect([app.minutes(), app.now().once?.text]).toEqual([15, '15'])
  })

  it('doesn’t open once the run has started', () => {
    const app = page()
    app.store.act('start')
    app.send({ type: 'clock' })
    expect(app.now().once).toBeNull()
  })
})

describe('the preset’s name on the card (C2, C3)', () => {
  it('is the preset in use, or "Just this once" while such a length is set', () => {
    const app = page(POMODORO_AND_DEEP_WORK)
    const holds = 'Preset: 25 min focus, 5 min break, 15 min long break after 4 sessions'
    expect(presetButton(app.state(), true)).toEqual({ text: 'Pomodoro', name: 'Preset: Pomodoro', description: `${holds} (E)` })
    expect(presetButton(app.state(), false).description).toBe(holds)
    app.store.editLength(40)
    expect(presetButton(app.state(), true)).toMatchObject({ text: 'Just this once', name: 'Preset: Just this once' })
    app.store.editLength(25)
    expect(presetButton(app.state(), true).text).toBe('Pomodoro')
  })
})

it('the keys of a number’s field: the arrows, Enter and Esc, but not those that belong to an input method', () => {
  const key = (name: string, isComposing = false) => numberKey({ key: name, isComposing })
  expect(['ArrowUp', 'ArrowDown', 'Enter', 'Escape', '5', 'ArrowLeft', 'Tab'].map((name) => key(name))).toEqual(['more', 'less', 'enter', 'escape', null, null, null])
  expect([key('Enter', true), key('Escape', true)]).toEqual([null, null])
})

it('heldTo gives the nearest limit', () => {
  expect([14, 15, 100, 180, 181].map((value) => heldTo(LIMITS.focusMinutes, value))).toEqual([15, 15, 100, 180, 180])
})

// Slice R10's checks M1 to M6 and M8 (spec 6.11, D-188). Where the menu opens
// is in menuPlace.test.ts, and where focus really goes in a browser.
describe('the menu in distraction-free', () => {
  const MENU: PresetsEvent = { type: 'menu' }
  const LEAVE: PresetsEvent = { type: 'once_leave' }
  const type = (text: string): PresetsEvent => ({ type: 'once_type', text })
  const pickIn = (app: Page, name: string): void => app.send({ type: 'menu_pick', presetId: app.state().presets.find((preset) => preset.name === name)?.id ?? 'none' })
  const menu = (app: Page, unread = false) => menuView({ state: app.state(), unread })
  const checked = (app: Page): readonly string[] => (menu(app)?.presets ?? []).filter((preset) => preset.checked).map(({ name }) => name)

  /** Before a session, with the menu open and 40 typed in the number. */
  function at40(): Page {
    const app = page()
    app.send(MENU, type('40'))
    expect(app.minutes()).toBe(40)
    return app
  }

  it('has the presets in order, with their lengths and a check on the one in use', () => {
    expect(menu(page())).toEqual({
      presets: [
        { id: POMODORO_PRESET.id, name: 'Pomodoro', lengths: '25 min, 5 min break', checked: true, inUse: true },
        { id: DEEP_WORK.id, name: 'Deep work', lengths: '50 min, 10 min break', checked: false, inUse: false },
        { id: SHORT.id, name: 'Short', lengths: '15 min, 3 min break', checked: false, inUse: false },
      ],
      canAdd: true,
    })
  })

  it('opens before a session with focus on the preset in use, or on the number while a one-off length is set (M1, M2)', () => {
    const app = page()
    app.send(MENU)
    expect([app.now().once?.text, app.now().open, app.focus()]).toEqual(['25', false, 'menu_preset'])
    app.send(type('40'), MENU, MENU)
    expect([app.now().once?.text, app.focus()]).toEqual(['40', 'once'])
  })

  it('on a break only "Just this once" opens, with focus in it, and not at all while the clock runs (M1)', () => {
    const app = page()
    app.store.act('start')
    app.send(MENU)
    expect(app.now().once).toBeNull()
    app.clock.now += 25 * MINUTE
    app.store.tick()
    app.send(MENU)
    expect([app.now().once?.mode, app.now().once?.text, app.focus()]).toEqual(['short_break', '5', 'once'])
    app.store.act('start')
    expect(app.now().once).toBeNull()
  })

  it('Up and Down stop at the ends (M2)', () => {
    expect([nextInMenu(0, -1, 3), nextInMenu(0, 1, 3), nextInMenu(1, 1, 3), nextInMenu(2, 1, 3), nextInMenu(0, 1, 1)]).toEqual([0, 1, 2, 2, 0])
  })

  it('a pick uses the preset, reads it out, closes the menu and goes to the main button (M3)', () => {
    const app = page()
    app.send(MENU)
    expect(app.said(() => pickIn(app, 'Short'))).toBe('Short selected')
    expect([app.inUse(), app.minutes(), app.now(), app.focus()]).toEqual(['Short', 15, PRESETS_CLOSED, 'primary'])
  })

  it('so does the preset in use, which ends a one-off length; until then none has the check (M3)', () => {
    const app = at40()
    expect(checked(app)).toEqual([])
    expect(app.said(() => pickIn(app, 'Pomodoro'))).toBe('Pomodoro selected')
    expect([app.minutes(), app.state().justOnce === true, app.focus(), checked(app)]).toEqual([25, false, 'primary', ['Pomodoro']])
    // With nothing to end it changes nothing, and says so all the same.
    app.send(MENU)
    expect(app.said(() => pickIn(app, 'Pomodoro'))).toBe('Pomodoro selected')
    expect([app.minutes(), app.now()]).toEqual([25, PRESETS_CLOSED])
  })

  it('Esc puts back the length from before, marked as it was (M4, M5)', () => {
    const app = page()
    app.send(MENU, type('40'), { type: 'escape' })
    expect([app.minutes(), app.state().justOnce === true, app.now(), app.focus()]).toEqual([25, false, PRESETS_CLOSED, 'clock'])
    app.send(MENU, type('40'), LEAVE, MENU, type('90'), { type: 'escape' })
    expect([app.minutes(), app.state().justOnce]).toEqual([40, true])
  })

  it('E or a press on the clock, Enter in the number and a press beside the menu keep it (M4, M5)', () => {
    for (const [event, focus] of [[MENU, 'clock'], [{ type: 'enter' }, 'primary'], [LEAVE, null]] as const) {
      const app = at40()
      app.send(event)
      expect([app.minutes(), app.now(), app.focus()]).toEqual([40, PRESETS_CLOSED, focus])
    }
  })

  it('a number that waits is held to its limits by all of those', () => {
    for (const event of [MENU, { type: 'enter' }, LEAVE] as const) {
      const app = page()
      app.send(MENU, type('5'), event)
      expect(app.minutes()).toBe(15)
    }
  })

  it('there is a New preset, but not at 12 (M6)', () => {
    const many = (count: number): readonly Preset[] =>
      Array.from({ length: count }, (_, index) => presetRecord(`${String(index).padStart(8, '0')}-1111-4111-8111-111111111111`, `Preset ${index}`, POMODORO, index))
    expect([menu(page(many(11)))?.canAdd, menu(page(many(12)))?.canAdd]).toEqual([true, false])
  })

  it('with presets that can’t be read it has none of that, says why, and "Just this once" still works (M8)', () => {
    const app = page(THREE, { unread: true })
    expect(menu(app, true)).toBeNull()
    expect(app.said(() => app.send(MENU))).toBe("Presets can't be changed right now.")
    expect(app.focus()).toBe('once')
    pickIn(app, 'Short')
    expect(app.now().once).not.toBeNull()
    app.send(type('40'), { type: 'enter' })
    expect([app.minutes(), app.inUse()]).toEqual([40, 'Pomodoro'])
  })
})
