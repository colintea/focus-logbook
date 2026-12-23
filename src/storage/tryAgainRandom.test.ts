import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Clock, MINUTE, openTab, SECOND, timerOn, toronto } from '../testing/logHarness.ts'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { troubledStorage } from '../testing/troubledStorage.ts'
import type { SavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { TimerAction } from '../timer/display.ts'
import { DB_NAME, TIMER_KEY } from './db.ts'
import { savingTrouble } from './sessionLog.ts'

// Slice R4's random runs (spec 14, "Try again"): a tab is used at random while
// its database fails and works again in every way it can. A second timer, with
// no storage at all, gets the same presses on the same clock and does the
// counting. In the end everything works and Try again is pressed: the stored
// sessions must be the counted ones, each once, and the stored timer must be
// the one on the card. The seed is fixed, so every run of the tests is the same.

const RUNS = 400
const STEPS = 120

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

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** What a session is, apart from its ID, which each timer makes for itself. */
const told = ({ id: _id, ...session }: SessionRecord): Omit<SessionRecord, 'id'> => session

async function stored(): Promise<{ readonly sessions: readonly SessionRecord[]; readonly timer: SavedTimer | undefined }> {
  const db: IDBPDatabase = await openDB(DB_NAME)
  try {
    const sessions = (await db.getAll('sessions')) as SessionRecord[]
    return { sessions: sessions.toSorted((a, b) => a.startedAt.localeCompare(b.startedAt)), timer: (await db.get('timer', TIMER_KEY)) as SavedTimer | undefined }
  } finally {
    db.close()
  }
}

/** Lets a little of the storage work happen, and leaves the rest under way. */
async function aMoment(turns: number): Promise<void> {
  for (let turn = 0; turn < turns; turn++) {
    await new Promise((resolve) => setImmediate(resolve))
  }
}

/** One run. Returns what it did, for a message that can be repeated by hand. */
async function run(seed: number): Promise<{ readonly did: readonly string[]; readonly counted: number; readonly troubles: ReadonlySet<string> }> {
  globalThis.indexedDB = new IDBFactory()
  const random = randomFrom(seed)
  const pick = <T,>(options: readonly T[]): T => options[Math.floor(random() * options.length)]
  const clock: Clock = { now: toronto('2026-12-10', '06:00') }
  const storage = troubledStorage(clock)
  const { trouble } = storage
  const did: string[] = []
  const troubles = new Set<string>()

  trouble.open = pick(['works', 'works', 'fails'])
  trouble.timerReadsFail = random() < 0.2
  const tab = openTab({ clock, open: storage.open })
  await tab.log.settled()
  const counting = timerOn(clock)
  counting.load(null, ONLY_POMODORO)
  const press = (action: TimerAction): void => {
    tab.timer.act(action)
    counting.act(action)
  }

  const steps: readonly (readonly [string, number, () => void | Promise<void>])[] = [
    ['start', 7, () => press('start')],
    ['pause', 3, () => press('pause')],
    ['resume', 3, () => press('resume')],
    ['stop', 3, () => press('stop')],
    ['skip', 4, () => press('skip')],
    [
      'time passes',
      7,
      () => {
        clock.now += pick([20 * SECOND, 7 * MINUTE, 15 * MINUTE, 16 * MINUTE, 26 * MINUTE, 61 * MINUTE])
        tab.timer.tick()
        counting.tick()
      },
    ],
    [
      'a name',
      2,
      () => {
        const name = pick(['Write', 'Read', ''])
        tab.timer.setTaskName(name)
        counting.setTaskName(name)
      },
    ],
    ['saving fails', 3, () => void (trouble.savesFail = true)],
    ['saving works', 2, () => void (trouble.savesFail = false)],
    ['loading fails', 1, () => void (trouble.readsFail = true)],
    ['loading works', 1, () => void (trouble.readsFail = false)],
    ['the timer can’t be read', 1, () => void (trouble.timerReadsFail = true)],
    ['the timer can be read', 1, () => void (trouble.timerReadsFail = false)],
    ['the database won’t open', 1, () => void (trouble.open = 'fails')],
    ['the database will open', 2, () => void (trouble.open = 'works')],
    ['the browser closes the database', 2, () => storage.close('closed_by_browser')],
    ['Try again', 4, () => void tab.log.tryAgain()],
    ['a moment', 6, () => aMoment(1 + Math.floor(random() * 6))],
    ['everything settles', 2, () => tab.log.settled()],
  ]
  const weighted = steps.flatMap((step) => Array.from({ length: step[1] }, () => step))
  for (let step = 0; step < STEPS; step++) {
    const [name, , act] = pick(weighted)
    did.push(name)
    await act()
    troubles.add(savingTrouble(tab.log.getSnapshot()) ?? 'none')
  }

  Object.assign(trouble, { open: 'works', savesFail: false, readsFail: false, timerReadsFail: false })
  // One still under way may have found the trouble there was: the last press is on its own.
  while (tab.log.getSnapshot().trying !== null) {
    await aMoment(1)
  }
  await tab.log.tryAgain()
  await tab.log.settled()

  const { records, state } = counting.getSnapshot()
  const { sessions, timer } = await stored()
  const what = `seed ${seed}: ${did.join(', ')}`
  expect(sessions.map(told), what).toEqual(records.map(told))
  expect(tab.log.getSnapshot(), what).toMatchObject({ status: 'ready', unsaved: null, saveFailed: false })
  expect(tab.log.getSnapshot().sessions, what).toHaveLength(records.length)
  expect(tab.timer.getSnapshot().state.timer, what).toEqual(state.timer)
  // Nothing is saved before the first step.
  if (timer !== undefined) {
    expect(timer.state, what).toMatchObject({ taskName: state.taskName, timer: { mode: state.timer.mode, countdown: { status: state.timer.countdown.status } } })
  }
  tab.stop()
  return { did, counted: records.length, troubles }
}

describe('a tab used at random while its database fails and works again', () => {
  it(`ends up with every session stored once, in ${RUNS} runs`, async () => {
    let counted = 0
    const troubles = new Map<string, number>()
    for (let seed = 1; seed <= RUNS; seed++) {
      const result = await run(seed)
      counted += result.counted
      for (const trouble of result.troubles) {
        troubles.set(trouble, (troubles.get(trouble) ?? 0) + 1)
      }
    }
    // The runs are worth something: sessions were counted, and many of them waited.
    expect(counted).toBeGreaterThan(2 * RUNS)
    expect(troubles.get('session') ?? 0).toBeGreaterThan(RUNS / 2)
    expect(troubles.get('timer') ?? 0).toBeGreaterThan(RUNS / 2)
  }, 60_000)
})
