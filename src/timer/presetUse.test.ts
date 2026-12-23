import { describe, expect, it } from 'vitest'
import { DEEP_WORK, ONLY_POMODORO, POMODORO_AND_DEEP_WORK, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { POMODORO } from './defaults.ts'
import { nameLength } from './names.ts'
import { freeName, MAX_PRESETS, type Preset, type PresetDraft, PRESET_WORDS, presetsInUse } from './presets.ts'
import { checkSavedTimer, toSavedTimer } from './savedTimer.ts'
import { deletedPreset, undoDelete } from './timer.ts'
import { createTimerStore } from './timerStore.ts'

// Slice R5's rules for presets in use (spec 6.1; D-150, D-152, D-177), through
// the timer store, on a clock the test moves: a length for just this once (O1
// to O4, O6), a new preset nobody touched (N1, N2, N4 to N6), and Delete with
// Undo (D1, D3 to D5). What is saved of it is in src/storage/presetsSaved.test.ts.

const SECOND = 1000
const MINUTE = 60 * SECOND
/** Thursday 2026-12-10, 09:00 in Toronto (14:00 UTC). */
const T0 = Date.parse('2026-12-10T14:00:00Z')

const SHORT = presetRecord('11111111-1111-4111-8111-111111111111', 'Short', { focusMinutes: 15, shortBreakMinutes: 3, longBreakMinutes: 10, longBreakAfter: 4 }, 2)
const THREE: readonly Preset[] = [POMODORO_PRESET, DEEP_WORK, SHORT]

function timer(presets: readonly Preset[] = THREE) {
  const clock = { now: T0 }
  const contextAt = () => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() })
  const store = createTimerStore(contextAt)
  store.load(null, presets)
  const state = () => store.getSnapshot().state
  const draftOf = ({ name, focusMinutes, shortBreakMinutes, longBreakMinutes, longBreakAfter }: PresetDraft): PresetDraft => ({ name, focusMinutes, shortBreakMinutes, longBreakMinutes, longBreakAfter })
  return {
    store,
    clock,
    state,
    view: () => store.getSnapshot().view,
    minutes: () => store.getSnapshot().view.plannedMinutes,
    names: () => presetsInUse(state().presets).map(({ name }) => name),
    inUse: () => state().presets.find(({ id }) => id === state().presetId)?.name,
    wait(ms: number): void {
      clock.now += ms
      store.tick()
    },
    /** Changes the preset in use, or the one named. */
    change(change: Partial<PresetDraft>, name?: string): string | null {
      const preset = presetsInUse(state().presets).find((item) => (name === undefined ? item.id === state().presetId : item.name === name))
      return preset === undefined ? 'no such preset' : store.editPreset(preset.id, { ...draftOf(preset), ...change })
    },
    remove: () => store.deletePreset(state().presetId),
    /** A session from now, stopped after `ms`. */
    session(ms: number): void {
      store.act('start')
      this.wait(ms)
      store.stopWithUndo()
    },
    /** The timer as a reload would bring it back now. */
    reloaded() {
      const saved = checkSavedTimer(JSON.parse(JSON.stringify(toSavedTimer(store.getSnapshot().kept, clock.now))), clock.now)
      if (!saved.ok) {
        throw new Error('The saved timer failed its own checks.')
      }
      const next = createTimerStore(contextAt)
      next.load(saved.value, store.getSnapshot().kept.presets)
      return next
    },
  }
}

describe('a length for just this once stays (O1, O2)', () => {
  it('when the preset is stepped to the same number and past it', () => {
    const t = timer()
    t.store.editLength(40)
    for (const focusMinutes of [35, 40, 45]) {
      expect(t.change({ focusMinutes })).toBeNull()
      expect([focusMinutes, t.minutes(), t.state().justOnce]).toEqual([focusMinutes, 40, true])
    }
  })

  it('when the preset in use is renamed, deleted, or brought back by Undo', () => {
    const t = timer()
    t.store.editLength(40)
    t.change({ name: 'Classic' })
    expect(t.minutes()).toBe(40)
    t.remove()
    expect([t.inUse(), t.minutes()]).toEqual(['Deep work', 40])
    expect(t.store.undoDelete()).toBe(true)
    expect([t.inUse(), t.minutes(), t.state().justOnce]).toEqual(['Classic', 40, true])
  })

  it('after a Stop at 14:59, whose Undo brings the session back with its own length', () => {
    const t = timer()
    t.store.editLength(40)
    t.session(15 * MINUTE - SECOND)
    expect(t.store.getSnapshot().records).toEqual([])
    expect(t.view()).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 40 })
    expect(t.state().justOnce).toBe(true)

    // The length on the card changes meanwhile: the session keeps the one it had.
    t.store.editLength(60)
    expect(t.store.undoStop()).toBe(true)
    expect(t.view()).toMatchObject({ status: 'paused', plannedMinutes: 40, elapsedSeconds: 15 * 60 - 1 })
  })
})

describe('and ends (O3)', () => {
  it('when the session is saved: at 15:00 by Stop, and at zero', () => {
    const stopped = timer()
    stopped.store.editLength(40)
    stopped.session(15 * MINUTE)
    const finished = timer()
    finished.store.editLength(40)
    finished.store.act('start')
    finished.wait(40 * MINUTE)
    for (const t of [stopped, finished]) {
      expect(t.store.getSnapshot().records).toMatchObject([{ plannedMinutes: 40 }])
      expect(t.state().justOnce).toBeUndefined()
      expect(t.minutes()).toBe(5)
      t.store.act('skip')
      expect([t.minutes(), t.state().justOnce]).toEqual([25, undefined])
    }
  })

  it('after an hour on pause, also when that session was too short to save', () => {
    for (const focused of [5, 20]) {
      const t = timer()
      t.store.editLength(40)
      t.store.act('start')
      t.wait(focused * MINUTE)
      t.store.act('pause')
      t.wait(60 * MINUTE - SECOND)
      expect(t.minutes()).toBe(40)
      t.wait(SECOND)
      expect([t.store.getSnapshot().records.length, t.view().status, t.minutes(), t.state().justOnce]).toEqual([focused >= 15 ? 1 : 0, 'idle', 25, undefined])
    }
  })

  it('at any pick, also of a preset with that very length, of a new one, and of the one already in use', () => {
    const t = timer()
    for (const pick of [() => t.store.switchPreset(DEEP_WORK.id), () => t.store.switchPreset(DEEP_WORK.id), () => t.store.newPreset()]) {
      t.store.editLength(40)
      expect(t.state().justOnce).toBe(true)
      expect(pick()).toBeNull()
      expect([t.minutes(), t.state().justOnce]).toEqual([t.state().preset.focusMinutes, undefined])
    }
  })

  it('when the preset’s own length is typed', () => {
    const t = timer()
    t.store.editLength(40)
    t.change({ focusMinutes: 30 })
    t.store.editLength(30)
    expect(t.state().justOnce).toBeUndefined()
    t.change({ focusMinutes: 45 })
    expect(t.minutes()).toBe(45)
  })
})

describe('on a break it is for that break only (O4)', () => {
  it('and neither the preset nor the next break changes', () => {
    const t = timer()
    t.session(25 * MINUTE)
    const { preset, presets } = t.state()
    t.store.editLength(12)
    expect(t.view()).toMatchObject({ mode: 'short_break', status: 'idle', plannedMinutes: 12 })
    t.store.act('start')
    t.wait(12 * MINUTE)
    expect(t.view()).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: 25 })
    expect(t.state()).toMatchObject({ preset, presets })
    expect(t.state().justOnce).toBeUndefined()
    t.session(25 * MINUTE)
    expect(t.view()).toMatchObject({ mode: 'short_break', plannedMinutes: 5 })
  })

  it('skipping it before it starts drops it', () => {
    const t = timer()
    t.session(25 * MINUTE)
    t.store.editLength(12)
    t.store.act('skip')
    expect([t.minutes(), t.state().justOnce]).toEqual([25, undefined])
  })
})

describe('a reload (O6)', () => {
  it('drops it before Start, and keeps it once the session has started, so an early Stop there leaves it too', () => {
    const t = timer()
    t.store.editLength(40)
    expect(t.reloaded().getSnapshot()).toMatchObject({ view: { plannedMinutes: 25 } })
    expect(t.reloaded().getSnapshot().state.justOnce).toBeUndefined()

    t.store.act('start')
    t.wait(5 * MINUTE)
    const next = t.reloaded()
    expect(next.getSnapshot().view).toMatchObject({ status: 'running', plannedMinutes: 40 })
    next.stopWithUndo()
    expect(next.getSnapshot().view).toMatchObject({ status: 'idle', plannedMinutes: 40 })
  })
})

describe('a new preset (N1, N2, N5)', () => {
  it('is "New preset", then "New preset 2" and so on, at 25, 5, 4 and 15, last, and in use at once', () => {
    const t = timer()
    t.change({ focusMinutes: 60 })
    for (const name of ['New preset', 'New preset 2', 'New preset 3']) {
      expect(t.store.newPreset()).toBeNull()
      expect(t.names().at(-1)).toBe(name)
      expect(t.state().presets.at(-1)).toMatchObject({ ...POMODORO, id: t.state().presetId, deleted: false })
      expect(t.minutes()).toBe(25)
      t.change({ shortBreakMinutes: 6 })
    }
    // The first free number, whatever the capitals.
    t.change({ name: 'Read' }, 'New preset 2')
    t.change({ name: 'NEW PRESET' }, 'New preset')
    t.store.newPreset()
    expect(t.names().at(-1)).toBe('New preset 2')
  })

  it('goes away when another is picked, or the panel or the page closes; then the one from before is in use again', () => {
    const t = timer()
    t.store.switchPreset(DEEP_WORK.id)
    t.store.newPreset()
    t.store.switchPreset(SHORT.id)
    expect([t.names(), t.inUse()]).toEqual([['Pomodoro', 'Deep work', 'Short'], 'Short'])
    t.store.newPreset()
    t.store.dropUntouched()
    expect([t.names(), t.inUse(), t.minutes()]).toEqual([['Pomodoro', 'Deep work', 'Short'], 'Short', 15])
  })

  it('a length set for just this once with it in use stays when it goes', () => {
    const t = timer()
    t.store.newPreset()
    t.store.editLength(40)
    expect(t.state().untouched).toBeDefined()
    t.store.dropUntouched()
    expect([t.inUse(), t.minutes(), t.state().justOnce]).toEqual(['Pomodoro', 40, true])
  })

  it.each<[string, (t: ReturnType<typeof timer>) => void]>([
    ['its name', (t) => void t.change({ name: 'Read' })],
    ['a number', (t) => void t.change({ longBreakMinutes: 20 })],
    ['Start', (t) => t.store.act('start')],
  ])('%s makes it yours: it stays from then on (N4)', (_what, touch) => {
    const t = timer()
    t.store.newPreset()
    const { presetId } = t.state()
    expect(t.store.getSnapshot().kept).toMatchObject({ presets: THREE, presetId: POMODORO_PRESET.id })
    touch(t)
    t.store.dropUntouched()
    expect(t.state().presetId).toBe(presetId)
    expect(t.store.getSnapshot().kept).toBe(t.state())
    expect(t.names()).toHaveLength(4)
  })

  it('saving it as it was changes nothing, so it isn’t yours yet', () => {
    const t = timer()
    t.store.newPreset()
    t.change({})
    expect(t.state().untouched).toBeDefined()
  })

  it('plus again adds nothing while it is untouched (N5)', () => {
    const t = timer()
    t.store.newPreset()
    const before = t.state()
    expect(t.store.newPreset()).toBeNull()
    expect(t.state()).toBe(before)
  })

  it('at 12 there is no room for one', () => {
    const t = timer(ONLY_POMODORO)
    for (let count = 2; count <= MAX_PRESETS; count += 1) {
      t.store.newPreset()
      t.change({ name: `Preset ${count}` })
    }
    expect(t.store.newPreset()).toBe(PRESET_WORDS.tooMany)
    expect(t.names()).toHaveLength(12)
  })
})

describe('deleting one nobody touched (N6)', () => {
  it('leaves no trace, and Undo brings it back, still untouched', () => {
    const t = timer()
    t.store.switchPreset(SHORT.id)
    t.store.newPreset()
    const { presetId } = t.state()
    expect(t.remove()).toBeNull()
    expect(t.state().presets).toEqual(THREE)
    // The first in the list takes over, as after any delete (D1).
    expect(t.inUse()).toBe('Pomodoro')
    expect(t.store.getSnapshot().presetNews).toMatchObject({ kind: 'preset_deleted', name: 'New preset' })

    expect(t.store.undoDelete()).toBe(true)
    expect(t.state()).toMatchObject({ presetId, untouched: { id: presetId, before: SHORT.id } })
    expect(t.names()).toEqual(['Pomodoro', 'Deep work', 'Short', 'New preset'])
    expect(t.store.getSnapshot().kept).toMatchObject({ presets: THREE, presetId: SHORT.id })
    t.store.dropUntouched()
    expect([t.names().length, t.inUse()]).toEqual([3, 'Short'])
  })
})

describe('Delete and Undo (D1, D3)', () => {
  it('the first in the list takes over, and Undo puts it back in its place and in use', () => {
    const t = timer()
    t.store.switchPreset(DEEP_WORK.id)
    t.wait(MINUTE)
    t.remove()
    expect([t.names(), t.inUse(), t.minutes()]).toEqual([['Pomodoro', 'Short'], 'Pomodoro', 25])
    expect(t.store.undoDelete()).toBe(true)
    expect([t.names(), t.inUse(), t.minutes()]).toEqual([['Pomodoro', 'Deep work', 'Short'], 'Deep work', 50])
    expect(t.state().presets[1]).toMatchObject({ deleted: false, order: DEEP_WORK.order, createdAt: DEEP_WORK.createdAt })
    // Once only.
    expect(t.store.undoDelete()).toBe(false)
  })

  it('the last one can’t be deleted', () => {
    const t = timer(ONLY_POMODORO)
    expect(t.remove()).toBe(PRESET_WORDS.onlyPreset)
    expect(t.store.getSnapshot().presetNews).toBeNull()
  })

  it('after another was picked since, it comes back in the list only', () => {
    const t = timer()
    t.remove()
    t.store.switchPreset(SHORT.id)
    expect(t.store.undoDelete()).toBe(true)
    expect([t.names(), t.inUse()]).toEqual([['Pomodoro', 'Deep work', 'Short'], 'Short'])
    // Back to the one that took over, that is a pick too.
    t.store.switchPreset(POMODORO_PRESET.id)
    t.remove()
    t.store.switchPreset(SHORT.id)
    t.store.switchPreset(DEEP_WORK.id)
    t.store.undoDelete()
    expect(t.inUse()).toBe('Deep work')
  })

  it('after a session has started since, it comes back in the list only, whether that one was saved or not', () => {
    for (const focused of [5, 25]) {
      const t = timer()
      t.remove()
      t.store.act('start')
      t.wait(focused * MINUTE)
      t.store.act('stop')
      if (t.view().mode !== 'focus') {
        t.store.act('skip')
      }
      expect(t.store.undoDelete()).toBe(true)
      expect([t.names().length, t.inUse()]).toEqual([3, 'Deep work'])
    }
  })

  it('one that wasn’t in use comes back in the list only', () => {
    const t = timer()
    expect(t.store.deletePreset(SHORT.id)).toBeNull()
    t.store.undoDelete()
    expect([t.names().length, t.inUse()]).toEqual([3, 'Pomodoro'])
  })

  it('changes to other presets stay', () => {
    const t = timer()
    t.remove()
    t.change({ name: 'Deeper', focusMinutes: 90 })
    t.store.movePreset(SHORT.id, 0)
    t.store.undoDelete()
    // Its number still puts it where it was among the others: before Deep work, and Short went before them all.
    expect(t.names()).toEqual(['Pomodoro', 'Short', 'Deeper'])
    expect(t.state().presets.find(({ id }) => id === DEEP_WORK.id)).toMatchObject({ name: 'Deeper', focusMinutes: 90 })
  })

  it('adding a preset leaves nothing to undo (N1)', () => {
    const t = timer()
    t.remove()
    t.store.newPreset()
    expect(t.store.undoDelete()).toBe(false)
    expect(t.names()).toEqual(['Deep work', 'Short', 'New preset'])
  })

  it('neither does another tab taking the timer', () => {
    const t = timer()
    t.remove()
    t.store.unload()
    expect(t.store.undoDelete()).toBe(false)
  })
})

describe('Undo during a session or a break (D4)', () => {
  it('changes only the list: the run, its lengths and the preset in use stay', () => {
    const t = timer()
    t.remove()
    t.store.act('start')
    for (const [act, minutes] of [
      [() => t.wait(5 * MINUTE), 50],
      [() => t.store.act('pause'), 50],
    ] as const) {
      act()
      const before = t.state()
      expect(t.store.undoDelete()).toBe(true)
      const { presets, ...rest } = t.state()
      const { presets: _presets, ...restBefore } = before
      expect(rest).toEqual(restBefore)
      expect(t.minutes()).toBe(minutes)
      expect(presetsInUse(presets).map(({ name }) => name)).toEqual(['Pomodoro', 'Deep work', 'Short'])
      // Deleted again before the session, for the next round.
      t.store.act('stop')
      t.store.switchPreset(POMODORO_PRESET.id)
      t.remove()
      t.store.act('start')
    }
  })

  it('works on a break too, on offer or under way', () => {
    for (const start of [false, true]) {
      const t = timer()
      t.remove()
      t.store.act('start')
      t.wait(50 * MINUTE)
      if (start) {
        t.store.act('start')
      }
      const { timer: run, presetId } = t.state()
      expect(t.store.undoDelete()).toBe(true)
      expect(t.state()).toMatchObject({ timer: run, presetId })
      expect(t.names()).toHaveLength(3)
    }
  })

  it('also by the rule alone, for one that would go back in use before a session', () => {
    const t = timer()
    const before = t.state()
    const gone = deletedPreset(before, before.presetId)
    t.remove()
    const steps: readonly (() => void)[] = [() => t.store.act('start'), () => t.store.act('pause'), () => t.store.act('resume'), () => t.wait(50 * MINUTE), () => t.store.act('start')]
    for (const step of steps) {
      step()
      const { timer: run, presetId } = t.state()
      expect(gone?.backInUse).toBe(true)
      expect(gone && undoDelete(t.state(), gone, { now: t.clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() })).toMatchObject({ timer: run, presetId })
    }
  })
})

describe('Undo when its name was taken meanwhile (D5)', () => {
  it('comes back as "Short 2", or the first free number', () => {
    const t = timer()
    t.store.switchPreset(SHORT.id)
    t.remove()
    t.change({ name: 'SHORT' })
    t.change({ name: 'Short 2' }, 'Deep work')
    t.store.undoDelete()
    expect(t.names()).toEqual(['SHORT', 'Short 2', 'Short 3'])
  })

  it('a name of 24 characters is cut to make room, never in the middle of one', () => {
    const long = 'A'.repeat(24)
    const tomatoes = '🍅'.repeat(24)
    for (const [name, back] of [
      [long, `${'A'.repeat(22)} 2`],
      [tomatoes, `${'🍅'.repeat(22)} 2`],
      // The space before the number isn't doubled.
      [`${'A'.repeat(21)} BB`, `${'A'.repeat(21)} 2`],
    ]) {
      const t = timer(POMODORO_AND_DEEP_WORK)
      t.change({ name })
      t.remove()
      t.change({ name })
      expect(t.store.undoDelete()).toBe(true)
      expect(t.names()).toEqual([back, name])
      expect(nameLength(back)).toBeLessThanOrEqual(24)
    }
  })

  it('with a two-digit number too', () => {
    const taken = ['A'.repeat(24), ...Array.from({ length: 8 }, (_, index) => `${'A'.repeat(22)} ${index + 2}`)]
    const presets = taken.map((name, index) => ({ ...SHORT, id: `${index}`, name }))
    expect(freeName('A'.repeat(24), presets)).toBe(`${'A'.repeat(21)} 10`)
  })
})
