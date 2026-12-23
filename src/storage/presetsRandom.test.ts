import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, MINUTE, openTab, type Tab, toronto } from '../testing/logHarness.ts'
import { type TroubledStorage, troubledStorage } from '../testing/troubledStorage.ts'
import type { Preset } from '../timer/presets.ts'
import type { SavedTimer } from '../timer/savedTimer.ts'
import { DB_NAME, DB_VERSION, TIMER_KEY } from './db.ts'
import { savingTrouble } from './sessionLog.ts'

// Slice R5's random runs (spec 14, "Presets"; D-177): presets are picked,
// added, renamed, changed, moved, deleted and brought back at random, with
// one-off lengths, sessions, reloads, Use here and saves that fail and work
// again. Beside the app a much simpler count, written here on its own, keeps
// what should be there. After each step the app and the database must match
// it. The seed is fixed, so every run of the tests is the same.

const RUNS = 300
const STEPS = 60

/** Numbers from 0 up to 1, the same ones for the same seed. */
function randomFrom(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state)
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296
  }
}

interface Counted {
  readonly id: string
  readonly name: string
  readonly focus: number
}

/** What should be there, kept without the app's own rules. */
interface Count {
  /** The presets in use, in order. */
  list: readonly Counted[]
  /** The ID of the one in use. */
  chosen: string
  /** A new one nobody touched, and the one in use before it. */
  fresh: { readonly id: string; readonly before: string } | null
  /** A length for just this once, for the session on the card. */
  once: number | null
  /** What Undo would bring back. `at` is its place, or null once another was moved: then any place among the others is right. */
  gone: { readonly item: Counted; readonly at: number | null; readonly chosen: boolean; readonly before: string | null } | null
  /** Before a session; in one, from when and planned for how long; or on a break. */
  run: 'ready' | 'break' | { readonly from: number; readonly planned: number }
}

/** What is left after a reload, and all that may ever be stored: nothing that nobody touched. */
function lasting(count: Count): Count {
  const { fresh, chosen, list } = count
  if (fresh === null) {
    return count
  }
  const left = list.filter(({ id }) => id !== fresh.id)
  const back = left.some(({ id }) => id === fresh.before) ? fresh.before : left[0].id
  return { ...count, list: left, chosen: chosen === fresh.id ? back : chosen, fresh: null }
}

const NAMES = ['Short', 'short', 'Deep work', 'Read', 'A'.repeat(24), 'New preset', 'New preset 2']
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** The first free name, counting up. */
function free(name: string, list: readonly Counted[]): string {
  for (let number = 1; ; number += 1) {
    const tried = number === 1 ? name : `${name.slice(0, 24 - ` ${number}`.length)} ${number}`
    if (!list.some((item) => same(item.name, tried))) {
      return tried
    }
  }
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

async function run(seed: number): Promise<ReadonlyMap<string, number>> {
  globalThis.indexedDB = new IDBFactory()
  const random = randomFrom(seed)
  const below = (limit: number): number => Math.floor(random() * limit)
  const pick = <T,>(options: readonly T[]): T => options[below(options.length)]
  const clock: Clock = { now: toronto('2026-12-10', '06:00') }
  const locks = new FakeLocks()
  const channels = new FakeChannels()
  const timeouts = new FakeTimeouts()
  const did: string[] = []
  const seen = new Map<string, number>()
  let full = false
  let tabs = 0

  function nextTab(): Tab & { readonly storage: TroubledStorage; readonly name: string } {
    tabs += 1
    const name = `tab ${tabs}`
    const storage = troubledStorage(clock)
    storage.trouble.savesFail = full
    return {
      ...openTab({ clock, open: storage.open, tabs: { locks: locks.forTab(name), openChannel: channels.forTab(name), after: timeouts.after, databaseVersion: DB_VERSION } }),
      storage,
      name,
    }
  }
  const crash = (name: string): void => {
    locks.closeTab(name)
    channels.closeTab(name)
  }
  async function settle(...all: readonly Tab[]): Promise<void> {
    for (let round = 0; round < 4; round += 1) {
      await new Promise((resolve) => setImmediate(resolve))
      await Promise.all(all.map((tab) => tab.log.settled()))
    }
  }

  let tab = nextTab()
  await settle(tab)
  const db: IDBPDatabase = await openDB(DB_NAME)
  const appPresets = (): readonly Preset[] => tab.timer.getSnapshot().state.presets.filter(({ deleted }) => !deleted)
  const first = appPresets()[0]
  let count: Count = { list: [{ id: first.id, name: first.name, focus: 25 }], chosen: first.id, fresh: null, once: null, gone: null, run: 'ready' }
  /** The count as of the last save that worked. */
  let saved = count

  const item = (): Counted => count.list.find(({ id }) => id === count.chosen) ?? count.list[0]
  const replaced = (id: string, change: Partial<Counted>): readonly Counted[] => count.list.map((other) => (other.id === id ? { ...other, ...change } : other))
  const touched = (id: string) => (count.fresh?.id === id ? null : count.fresh)
  const ready = (): boolean => count.run === 'ready'
  /** Runs a change of the presets: refused at any time but before a session. */
  function presets(act: () => string | null, then: () => Count): void {
    const refusal = act()
    if (ready()) {
      expect(refusal).toBeNull()
      count = then()
    } else {
      expect(refusal).toMatch(/to change presets\.$/)
    }
  }

  const steps: readonly (readonly [string, number, () => void | Promise<void>])[] = [
    [
      'pick',
      6,
      () => {
        const { id } = pick(count.list)
        presets(
          () => tab.timer.switchPreset(id),
          () => {
            const gone = count.gone && { ...count.gone, chosen: false }
            if (id === count.chosen) {
              return { ...count, once: null, gone }
            }
            const left = count.fresh?.id === id ? { ...count, fresh: { id, before: count.chosen } } : lasting(count)
            return { ...left, chosen: id, once: null, gone }
          },
        )
      },
    ],
    [
      'add',
      7,
      () => {
        if (count.list.length >= 12 && count.fresh === null) {
          expect(tab.timer.newPreset()).not.toBeNull()
          return
        }
        presets(
          () => tab.timer.newPreset(),
          () => {
            if (count.fresh !== null) {
              // Nothing is added: at most it is put in use again.
              const { id } = count.fresh
              return count.chosen === id ? count : { ...count, chosen: id, once: null, gone: count.gone && { ...count.gone, chosen: false }, fresh: { id, before: count.chosen } }
            }
            const added: Counted = { id: appPresets().at(-1)?.id ?? '', name: free('New preset', count.list), focus: 25 }
            return { ...count, list: [...count.list, added], chosen: added.id, fresh: { id: added.id, before: count.chosen }, once: null, gone: null }
          },
        )
      },
    ],
    [
      'rename',
      6,
      () => {
        const { id, name, focus } = pick(count.list)
        const next = pick(NAMES)
        const draft = { ...(appPresets().find((preset) => preset.id === id) ?? first), name: next, focusMinutes: focus }
        if (ready() && count.list.some((other) => other.id !== id && same(other.name, next))) {
          expect(tab.timer.editPreset(id, draft)).toMatch(/already have/)
          return
        }
        presets(
          () => tab.timer.editPreset(id, draft),
          () => (next === name ? count : { ...count, list: replaced(id, { name: next }), fresh: touched(id) }),
        )
      },
    ],
    [
      'change',
      6,
      () => {
        const { id, focus } = item()
        const next = pick([15, 25, 40, 50, 180])
        const draft = { ...(appPresets().find((preset) => preset.id === id) ?? first), focusMinutes: next }
        presets(
          () => tab.timer.editPreset(id, draft),
          () => (next === focus ? count : { ...count, list: replaced(id, { focus: next }), fresh: touched(id) }),
        )
      },
    ],
    [
      'move',
      5,
      () => {
        const from = below(count.list.length)
        const to = below(count.list.length)
        const moved = count.list[from]
        presets(
          () => tab.timer.movePreset(moved.id, to),
          () => {
            const others = count.list.filter((other) => other !== moved)
            const gone = count.gone && (from === to ? count.gone : { ...count.gone, at: null })
            return { ...count, list: [...others.slice(0, to), moved, ...others.slice(to)], gone }
          },
        )
      },
    ],
    [
      'delete',
      5,
      () => {
        const target = random() < 0.8 ? item() : pick(count.list)
        if (ready() && count.list.length === 1) {
          expect(tab.timer.deletePreset(target.id)).not.toBeNull()
          return
        }
        presets(
          () => tab.timer.deletePreset(target.id),
          () => {
            const list = count.list.filter((other) => other !== target)
            const { fresh, chosen } = count
            const gone = { item: target, at: count.list.indexOf(target), chosen: chosen === target.id, before: fresh?.id === target.id ? fresh.before : null }
            return { ...count, list, gone, chosen: chosen === target.id ? list[0].id : chosen, fresh: fresh?.id === target.id || list.length === 1 ? null : fresh }
          },
        )
      },
    ],
    [
      'Undo',
      5,
      () => {
        const { gone } = count
        const room = count.list.length < 12
        expect(tab.timer.undoDelete()).toBe(gone !== null && room)
        if (gone === null || !room) {
          count = { ...count, gone: null }
          return
        }
        const back: Counted = { ...gone.item, name: free(gone.item.name, count.list) }
        // After another was moved, its number says where it goes: only the order of the others is certain.
        const at = gone.at ?? appPresets().findIndex(({ id }) => id === back.id)
        const list = [...count.list.slice(0, at), back, ...count.list.slice(at)]
        const chosen = gone.chosen && ready() ? back.id : count.chosen
        count = { ...count, list, chosen, gone: null, fresh: gone.before === null ? count.fresh : { id: back.id, before: gone.before } }
      },
    ],
    [
      'a one-off length',
      5,
      () => {
        if (!ready()) {
          return
        }
        const minutes = pick([15, 25, 40, 50, 60])
        tab.timer.editLength(minutes)
        count = { ...count, once: minutes === item().focus ? null : minutes }
      },
    ],
    [
      'start',
      4,
      () => {
        if (!ready()) {
          return
        }
        tab.timer.act('start')
        const { chosen, fresh, once } = count
        const kept = chosen === fresh?.id ? { ...count, fresh: null } : lasting(count)
        count = { ...kept, gone: kept.gone && { ...kept.gone, chosen: false }, run: { from: clock.now, planned: once ?? item().focus } }
      },
    ],
    [
      'stop',
      6,
      () => {
        if (typeof count.run === 'string') {
          return
        }
        clock.now += pick([5, 14, 15, 20]) * MINUTE
        tab.timer.act('stop')
        const counted = clock.now - count.run.from >= 15 * MINUTE
        count = counted ? { ...count, run: 'break', once: null } : { ...count, run: 'ready' }
      },
    ],
    [
      'skip',
      6,
      () => {
        if (count.run === 'break') {
          tab.timer.act('skip')
          count = { ...count, run: 'ready' }
        }
      },
    ],
    ['a letter', 6, () => tab.timer.setTaskName(pick(['R', 'Re', 'Rea', '']))],
    [
      'the panel closes',
      3,
      () => {
        tab.timer.dropUntouched()
        count = lasting(count)
      },
    ],
    [
      'a reload',
      3,
      async () => {
        await check()
        crash(tab.name)
        tab = nextTab()
        await settle(tab)
        count = { ...saved, gone: null }
        if (typeof count.run === 'object' && clock.now - count.run.from >= count.run.planned * MINUTE) {
          count = { ...count, run: 'break', once: null }
        } else if (typeof count.run === 'string') {
          count = { ...count, once: null }
        }
      },
    ],
    [
      'Use here',
      3,
      async () => {
        await settle(tab)
        const old = tab
        const next = nextTab()
        await settle(old, next)
        next.log.askForTimer()
        for (let round = 0; round < 20 && next.log.getSnapshot().tab !== 'in_charge'; round += 1) {
          await new Promise((resolve) => setTimeout(resolve, 0)) // Messages between tabs come in a later task.
          await settle(old, next)
        }
        expect(next.log.getSnapshot().tab).toBe('in_charge')
        crash(old.name)
        tab = next
        count = { ...lasting(count), gone: null, once: typeof count.run === 'string' ? null : count.once }
      },
    ],
    [
      'saves fail',
      2,
      () => {
        full = true
        tab.storage.trouble.savesFail = true
      },
    ],
    [
      'saves work',
      3,
      () => {
        full = false
        tab.storage.trouble.savesFail = false
      },
    ],
    ['Try again', 2, async () => void (await tab.log.tryAgain())],
  ]

  /** The app matches the count, and so does the database, or what it had when the last save worked. */
  async function check(): Promise<void> {
    await settle(tab)
    const what = `seed ${seed}: ${did.join(', ')}`
    const { state, view } = tab.timer.getSnapshot()
    expect(
      appPresets().map(({ id, name, focusMinutes }) => ({ id, name, focus: focusMinutes })),
      what,
    ).toEqual(count.list)
    expect(state.presetId, what).toBe(count.chosen)
    expect(state.untouched ?? null, what).toEqual(count.fresh)
    if (count.run === 'ready') {
      expect(view, what).toMatchObject({ mode: 'focus', status: 'idle', plannedMinutes: count.once ?? item().focus })
    }

    if (savingTrouble(tab.log.getSnapshot()) === null) {
      saved = lasting(count)
    }
    const stored = ((await db.getAll('presets')) as Preset[]).filter(({ deleted }) => !deleted).toSorted((a, b) => a.order - b.order)
    const timer = (await db.get('timer', TIMER_KEY)) as SavedTimer | undefined
    expect(
      stored.map(({ id, name, focusMinutes }) => ({ id, name, focus: focusMinutes })),
      what,
    ).toEqual(saved.list)
    expect(new Set(stored.map(({ name }) => name.toLowerCase())).size, what).toBe(stored.length)
    expect(stored.length, what).toBeGreaterThanOrEqual(1)
    expect(stored.length, what).toBeLessThanOrEqual(12)
    // Nothing is saved before the first step.
    if (timer !== undefined) {
      expect(timer.state.presetId, what).toBe(saved.chosen)
    }
    if (count.fresh !== null) {
      seen.set('with an untouched one', (seen.get('with an untouched one') ?? 0) + 1)
    }
    if (savingTrouble(tab.log.getSnapshot()) !== null) {
      seen.set('with something unsaved', (seen.get('with something unsaved') ?? 0) + 1)
    }
  }

  const weighted = steps.flatMap((step) => Array.from({ length: step[1] }, () => step))
  for (let step = 0; step < STEPS; step += 1) {
    const [name, , act] = pick(weighted)
    did.push(name)
    await act()
    seen.set(name, (seen.get(name) ?? 0) + 1)
    // Sometimes the next step comes while the save is still under way.
    if (random() < 0.8) {
      await check()
    }
  }

  full = false
  tab.storage.trouble.savesFail = false
  await settle(tab)
  await tab.log.tryAgain()
  await check()
  expect(savingTrouble(tab.log.getSnapshot())).toBeNull()
  expect(saved).toEqual(lasting(count))
  db.close()
  tab.stop()
  return seen
}

describe('presets used at random, with reloads, other tabs and saves that fail', () => {
  it(`the database matches a separate count after every step, in ${RUNS} runs`, async () => {
    const seen = new Map<string, number>()
    for (let seed = 1; seed <= RUNS; seed += 1) {
      for (const [what, times] of await run(seed)) {
        seen.set(what, (seen.get(what) ?? 0) + times)
      }
    }
    // The runs are worth something: each step came up often, an untouched preset was there, and things waited to be saved.
    expect(Math.min(...seen.values())).toBeGreaterThan(RUNS)
    expect(seen.get('with an untouched one') ?? 0).toBeGreaterThan(5 * RUNS)
    expect(seen.get('with something unsaved') ?? 0).toBeGreaterThan(2 * RUNS)
  }, 60_000)
})
