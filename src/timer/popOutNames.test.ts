import { describe, expect, it } from 'vitest'
import { DEEP_WORK, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { currentNames, type NamesEvent, namesStep, type NamesStep, namesView } from './popOutNames.ts'
import { PRESETS_CLOSED, type PresetsEvent, type PresetsState, presetsStep, presetButton, runPresetsCommands } from './presetList.ts'
import type { Preset } from './presets.ts'
import { createTimerStore } from './timerStore.ts'

// The presets' names in the pop-out (slice R11; handoff 4.12, spec 6.5,
// D-157, D-189): P1 to P6, on a real timer store that the main window's list
// and its fields use too. How they look and slide, in a browser.

const T0 = Date.parse('2026-12-10T14:00:00Z')
const SHORT = presetRecord('11111111-1111-4111-8111-111111111111', 'Short', { focusMinutes: 15, shortBreakMinutes: 3, longBreakMinutes: 10, longBreakAfter: 4 }, 2)
const THREE: readonly Preset[] = [POMODORO_PRESET, DEEP_WORK, SHORT]

const PRESS: NamesEvent = { type: 'toggle', by: 'press' }
const E: NamesEvent = { type: 'toggle', by: 'key' }

/** Both windows on one store: the names in the pop-out, and the main window's list, wired as its page wires it. */
function windows(presets: readonly Preset[] = THREE, { unread = false } = {}) {
  const clock = { now: T0 }
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
  store.load(null, presets)
  const state = () => store.getSnapshot().state
  let open = false
  let focus: NamesStep['focus'] = null
  let list: PresetsState = PRESETS_CLOSED

  /** What is read out by running `act`, or null. */
  function said(act: () => void): string | null {
    const before = store.getSnapshot().announcementCount
    act()
    const { announcement, announcementCount } = store.getSnapshot()
    return announcementCount === before ? null : announcement
  }
  return {
    store,
    state,
    said,
    send(event: NamesEvent): string | null {
      return said(() => {
        const step = namesStep(open, event, { state: state(), unread })
        ;({ open, focus } = step)
        runPresetsCommands(store, step.commands)
      })
    },
    pick(name: string): string | null {
      return this.send({ type: 'pick', presetId: presets.find((preset) => preset.name === name)?.id ?? 'none' })
    },
    isOpen: () => currentNames(open, state()),
    focus: () => focus,
    view: () => namesView({ state: state(), unread }),
    minutes: () => store.getSnapshot().view.plannedMinutes,
    /** The list in the main window. */
    main(...events: PresetsEvent[]): void {
      for (const event of events) {
        const step = presetsStep(list, event, { state: state(), unread })
        ;({ presets: list } = step)
        store.holdField(list.field === null && list.once === null ? null : () => this.main({ type: 'finish' }))
        runPresetsCommands(store, step.commands)
      }
    },
    mainList: () => list,
  }
}

const chosen = (view: ReturnType<typeof namesView>): string[] => (view ?? []).filter((name) => name.chosen).map(({ name }) => name)

describe('P1: before a session, the preset’s name or E slides out the names', () => {
  it('a press opens and closes them without a word; the names, in their order, the one in use highlighted', () => {
    const both = windows()
    expect(both.isOpen()).toBe(false)
    expect(both.send(PRESS)).toBeNull()
    expect(both.isOpen()).toBe(true)
    expect(both.view()).toEqual([
      { id: POMODORO_PRESET.id, name: 'Pomodoro', chosen: true },
      { id: DEEP_WORK.id, name: 'Deep work', chosen: false },
      { id: SHORT.id, name: 'Short', chosen: false },
    ])
    expect(both.send(PRESS)).toBeNull()
    expect(both.isOpen()).toBe(false)
  })

  it('E is read out both ways, as in the main window, and focus that was in the names goes to the preset’s name', () => {
    const both = windows()
    expect(both.send(E)).toBe('Presets open')
    expect(both.focus()).toBeNull()
    expect(both.send(E)).toBe('Presets closed')
    expect(both.focus()).toBe('preset_name_from_names')
    both.send(E)
    expect(both.send({ type: 'close' })).toBeNull()
    expect(both.isOpen()).toBe(false)
    expect(both.focus()).toBe('preset_name')
  })

  it('there are none during a session, paused, or on a break', () => {
    const both = windows()
    const steps = ['start', 'pause'] as const
    for (const action of steps) {
      both.store.act(action)
      expect(both.send(E), action).toBeNull()
      expect(both.isOpen(), action).toBe(false)
    }
  })

  it('a new preset with no name yet is there too, under the name it shows', () => {
    const both = windows()
    both.main({ type: 'toggle' }, { type: 'add' })
    both.send(PRESS)
    expect(both.view()).toHaveLength(4)
    expect(chosen(both.view())).toEqual([presetButton(both.state(), true).text])
  })
})

describe('P2: a pick', () => {
  it('uses it, says so, closes the names and goes to the main button', () => {
    const both = windows()
    both.send(PRESS)
    expect(both.pick('Short')).toBe('Short selected')
    expect(both.isOpen()).toBe(false)
    expect(both.focus()).toBe('primary')
    expect(both.minutes()).toBe(15)
    expect(presetButton(both.state(), true).text).toBe('Short')
  })

  it('the preset in use ends "Just this once"; while that is set its name says so, and no name is highlighted', () => {
    const both = windows()
    both.store.editLength(40)
    expect(presetButton(both.state(), true).text).toBe('Just this once')
    both.send(E)
    expect(chosen(both.view())).toEqual([])
    expect(both.pick('Pomodoro')).toBe('Pomodoro selected')
    expect(both.minutes()).toBe(25)
    expect(presetButton(both.state(), true).text).toBe('Pomodoro')
    expect(both.isOpen()).toBe(false)
    expect(both.focus()).toBe('primary')
  })

  it('one that isn’t there, or a press once they are shut, changes nothing', () => {
    const both = windows()
    both.send(PRESS)
    expect(both.pick('Gone')).toBeNull()
    expect(both.isOpen()).toBe(true)
    both.send(PRESS)
    expect(both.pick('Short')).toBeNull()
    expect(both.minutes()).toBe(25)
  })
})

describe('P4: one thing at a time', () => {
  it('opening the notes closes them, without moving focus', () => {
    const both = windows()
    both.send(PRESS)
    expect(both.send({ type: 'notes_opened' })).toBeNull()
    expect(both.isOpen()).toBe(false)
    expect(both.focus()).toBeNull()
  })

  it('a start in either window closes them, and they are still shut when it is over', () => {
    const both = windows()
    both.send(PRESS)
    both.store.act('start')
    expect(both.isOpen()).toBe(false)
    // The page drops them then, as TimerScreen does with anything that is no longer there.
    both.send({ type: 'notes_opened' })
    both.store.act('stop')
    expect(both.isOpen()).toBe(false)
  })
})

describe('P5: closing them leaves the main window alone', () => {
  /** Every way they close, a pick aside: that is a change of its own. */
  const CLOSINGS: readonly [string, NamesEvent][] = [
    ['a press on the preset’s name', PRESS],
    ['E', E],
    ['Esc', { type: 'close' }],
    ['the notes', { type: 'notes_opened' }],
  ]

  it.each(CLOSINGS)('%s: a new preset nobody touched is still there', (_how, event) => {
    const both = windows()
    both.main({ type: 'toggle' }, { type: 'add' })
    expect(both.state().untouched).toBeDefined()
    const before = both.state()
    both.send(PRESS)
    both.send(event)
    expect(both.isOpen()).toBe(false)
    expect(both.state()).toBe(before)
  })

  it.each(CLOSINGS)('%s: a number being typed there is still being typed, and still ends with a start', (_how, event) => {
    const both = windows()
    both.main({ type: 'toggle' }, { type: 'change', presetId: POMODORO_PRESET.id }, { type: 'focus', field: 'focusMinutes' }, { type: 'type', field: 'focusMinutes', text: '40' })
    const before = both.mainList()
    both.send(PRESS)
    both.send(event)
    expect(both.mainList()).toBe(before)
    // The store still holds that field: a start in either window finishes it first.
    both.store.act('start')
    expect(both.minutes()).toBe(40)
  })
})

describe('P6: presets that can’t be read', () => {
  it('only the line that says so, which is read out as they open, by a press too', () => {
    const both = windows(THREE, { unread: true })
    expect(both.send(PRESS)).toBe("Presets can't be changed right now.")
    expect(both.isOpen()).toBe(true)
    expect(both.view()).toBeNull()
    expect(both.pick('Short')).toBeNull()
    expect(both.minutes()).toBe(25)
    expect(both.send(E)).toBe('Presets closed')
    expect(both.send(E)).toBe("Presets open. Presets can't be changed right now.")
  })
})
