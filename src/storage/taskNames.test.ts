import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { type IDBPDatabase, openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, DAY, MINUTE, openedTab, openTab, sessionOn, type Tab, type TabOptions, timerOn, toronto } from '../testing/logHarness.ts'
import { ADDED_AT, asVersion1, asVersion2, asVersion3, ONLY_POMODORO } from '../testing/presets.ts'
import { AZ_104 } from '../testing/tags.ts'
import { checkSavedTimer, type SavedTimer, toSavedTimer } from '../timer/savedTimer.ts'
import type { SessionRecord } from '../timer/session.ts'
import { DB_NAME, DB_VERSION, openLogbook, TIMER_KEY } from './db.ts'

// Spec 3.7 and 14, saved timer formats 4 and 5 (D-147, D-178): the task name on the card
// through storage, reloads and Use here, what earlier formats read as, and
// the name as the field saves it, letter by letter (D-174).

const AT_9 = toronto('2026-12-10', '09:00')
const NAME = 'Study for AZ-104 📚'

/** Runs `action` on the database at the current version, opened directly around the code under test; creates it first if needed. */
async function withDatabase<T>(action: (db: IDBPDatabase) => Promise<T>): Promise<T> {
  ;(await openLogbook({ now: () => ADDED_AT })).close()
  const db = await openDB(DB_NAME)
  try {
    return await action(db)
  } finally {
    db.close()
  }
}

const savedSessions = (): Promise<SessionRecord[]> => withDatabase(async (db) => (await db.getAll('sessions')) as SessionRecord[])
const savedTimer = (): Promise<SavedTimer> => withDatabase(async (db) => (await db.get('timer', TIMER_KEY)) as SavedTimer)

function writeTimer(record: unknown): Promise<void> {
  return withDatabase(async (db) => {
    await db.put('timer', record, TIMER_KEY)
    await db.put('tags', AZ_104)
  })
}

let locks: FakeLocks
let channels: FakeChannels
let timeouts: FakeTimeouts
let clock: Clock

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  locks = new FakeLocks()
  channels = new FakeChannels()
  timeouts = new FakeTimeouts()
  clock = { now: AT_9 }
})

afterEach(() => {
  vi.restoreAllMocks()
})

function tabNamed(name: string, options: TabOptions = {}): Tab {
  return openTab({
    clock,
    tabs: { locks: locks.forTab(name), openChannel: channels.forTab(name), after: timeouts.after, databaseVersion: DB_VERSION },
    ...options,
  })
}

async function settle(...tabs: Tab[]): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await Promise.all(tabs.map((tab) => tab.log.settled()))
  }
}

/** The page is reloaded: a new tab reads what the old one saved. */
async function reload(tab: Tab): Promise<Tab> {
  await tab.log.settled()
  return openedTab({ clock })
}

/** A focus session with AZ-104 that started at 9:00 and is saved ten minutes in, and its name if it has one. */
function runningAt910(taskName = ''): SavedTimer {
  const scratch = timerOn(clock)
  scratch.load(null, ONLY_POMODORO)
  scratch.setTagsInUse([AZ_104])
  scratch.setTag(AZ_104.id)
  scratch.act('start')
  clock.now += 10 * MINUTE
  return toSavedTimer({ ...scratch.getSnapshot().state, taskName }, clock.now)
}

const EARLIER: readonly (readonly [string, (saved: SavedTimer) => unknown])[] = [
  ['3', asVersion3],
  ['2', asVersion2],
  ['1', asVersion1],
]

describe('timers saved before task names (T2)', () => {
  it.each(EARLIER)('a stored format %s timer carries on with its tag and no name, and is saved as format 5 at the next step, not before', async (_format, as) => {
    const record = as(runningAt910())
    await writeTimer(record)

    const tab = await openedTab({ clock })
    expect(tab.log.getSnapshot().restoreFailed).toBe(false)
    expect(tab.timer.getSnapshot()).toMatchObject({ state: { taskName: '', tagId: AZ_104.id }, view: { status: 'running', remainingSeconds: 15 * 60 } })
    expect(await savedTimer()).toEqual(record)

    tab.timer.act('pause')
    await tab.log.settled()
    expect(await savedTimer()).toEqual(toSavedTimer(tab.timer.getSnapshot().state, clock.now))
    expect(await savedTimer()).toMatchObject({ version: 5, state: { taskName: '', tagId: AZ_104.id } })
  })
})

describe('the task name on the card (S4, T3)', () => {
  it('stays through reloads and Use here, lands on the finished session, and stays on the card through the break and into the next day', async () => {
    await writeTimer(runningAt910(NAME))
    const first = await openedTab({ clock })
    expect(first.timer.getSnapshot().state.taskName).toBe(NAME)
    first.timer.act('pause')
    clock.now += MINUTE
    const second = await reload(first)
    second.timer.act('resume')
    await second.log.settled()

    // Use here in another tab.
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    b.log.askForTimer()
    await settle(a, b)
    expect(b.timer.getSnapshot()).toMatchObject({ state: { taskName: NAME }, view: { status: 'running' } })

    clock.now += 15 * MINUTE
    b.timer.tick()
    await settle(a, b)
    expect(await savedSessions()).toMatchObject([{ taskName: NAME, note: '', deleted: false, changedAt: null, tagId: AZ_104.id, outcome: 'completed' }])
    expect(await savedTimer()).toMatchObject({ version: 5, state: { taskName: NAME, timer: { mode: 'short_break' } } })

    // The next morning: a fresh focus timer, and the name is still there, as the tag is (D-100).
    clock.now += DAY
    const nextDay = await reload(b)
    expect(nextDay.timer.getSnapshot()).toMatchObject({ state: { taskName: NAME, tagId: AZ_104.id }, view: { mode: 'focus', status: 'idle', dots: 0 } })
  })

  it('a session that ended while the app was closed gets the name it had (D-64)', async () => {
    await writeTimer(runningAt910(NAME))
    clock.now += 60 * MINUTE
    const tab = await openedTab({ clock })
    expect(await savedSessions()).toMatchObject([{ taskName: NAME, endedAt: '2026-12-10T14:25:00.000Z' }])
    expect(tab.timer.getSnapshot().state.taskName).toBe(NAME)
  })
})

describe('the name as it is typed (N1, D-174)', () => {
  /** Types `text` letter by letter, as the field does: each letter is one step to save. */
  function type({ timer }: Tab, text: string): void {
    for (let length = 1; length <= text.length; length += 1) {
      timer.setTaskName(text.slice(0, length))
    }
  }

  it('a reload in the middle of typing keeps what was typed, a space at its end included in nothing', async () => {
    const tab = await openedTab({ clock })
    type(tab, 'Write the ')
    const reloaded = await reload(tab)
    expect(await savedTimer()).toMatchObject({ version: 5, state: { taskName: 'Write the' } })
    expect(reloaded.log.getSnapshot().restoreFailed).toBe(false)
    expect(reloaded.timer.getSnapshot().state.taskName).toBe('Write the')
  })

  it('stays through a break, Use here and a date change; each session keeps the name it ended with', async () => {
    const a = tabNamed('A')
    await settle(a)
    type(a, 'Piano')
    a.timer.act('start')
    clock.now += 25 * MINUTE
    a.timer.tick()
    a.timer.act('start')
    clock.now += 5 * MINUTE
    a.timer.tick()
    expect(a.timer.getSnapshot()).toMatchObject({ state: { taskName: 'Piano' }, view: { mode: 'focus', status: 'idle' } })

    const b = tabNamed('B')
    await settle(a, b)
    b.log.askForTimer()
    await settle(a, b)
    expect(b.timer.getSnapshot().state.taskName).toBe('Piano')
    b.timer.setTaskName('Piano, left hand')
    b.timer.act('start')
    clock.now += 25 * MINUTE
    b.timer.tick()
    clock.now += DAY
    b.timer.tick()
    await settle(a, b)
    expect(b.timer.getSnapshot().state.taskName).toBe('Piano, left hand')
    const sessions = (await savedSessions()).sort((x, y) => x.startedAt.localeCompare(y.startedAt))
    expect(sessions.map((session) => session.taskName)).toEqual(['Piano', 'Piano, left hand'])
  })
})

// --- X1: task names and notes never reach the console ----------------------

/** Found only in task names and notes, so finding it in the console means one was printed. */
const MARKER = 'marker-c41e'

const watchConsole = () => (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => undefined))

/** Everything printed so far, errors with their message and stack. */
function printed(logged: ReturnType<typeof watchConsole>): string[] {
  const words = (value: unknown): string => (value instanceof Error ? `${value.name} ${value.message} ${value.stack}` : JSON.stringify(value) ?? String(value))
  return logged.flatMap((spy) => spy.mock.calls.map((call) => call.map(words).join(' ')))
}

describe('task names and notes never reach the console (X1)', () => {
  type Broken = readonly [check: string, record: unknown]

  /** One record per check a saved timer can fail, each with the marker as its name. */
  function brokenTimers(): readonly Broken[] {
    const good = runningAt910(MARKER)
    const { state } = good
    const run = state.timer as Extract<SavedTimer['state']['timer'], { mode: 'focus' }>
    const started = run.countdown as Extract<typeof run.countdown, { status: 'running' }>
    const withRun = (change: object) => ({ ...good, state: { ...state, timer: { ...run, ...change } } })
    const withCountdown = (change: object) => withRun({ countdown: { ...started, ...change } })
    const at = (minutes: number) => new Date(AT_9 + minutes * MINUTE).toISOString()
    return [
      ['version', { ...good, version: MARKER }],
      ['fields', { ...good, state: { ...state, cycle: MARKER } }],
      ['timestamps', { ...good, savedAt: MARKER }],
      ['lengths', withCountdown({ plannedMinutes: 500 })],
      ['time_zone', withRun({ timeZone: MARKER })],
      ['preset_id', { ...good, state: { ...state, presetId: MARKER } }],
      ['tag_id', { ...good, state: { ...state, tagId: MARKER } }],
      ['task_name', { ...good, state: { ...state, taskName: ` ${MARKER}` } }],
      ['task_name', { ...good, state: { ...state, noteName: ` ${MARKER}` } }],
      ['fields', { ...good, state: { ...state, waiting: MARKER } }],
      ['note', { ...good, state: { ...state, waiting: { text: MARKER.repeat(10_000), notesUnread: false, tagPicked: false } } }],
      ['session_id', { ...good, state: { ...state, timer: { mode: 'short_break', countdown: started, follows: MARKER } } }],
      ['future', { ...good, savedAt: at(600) }],
      ['stretch_overlap', withCountdown({ stretches: [{ start: at(2), end: at(1) }] })],
      ['stretch_outside', withCountdown({ stretches: [{ start: at(-5), end: at(1) }] })],
      ['focused_time', withCountdown({ startedAt: at(-60), stretches: [{ start: at(-60), end: at(-20) }] })],
    ]
  }

  /** One record per check a session can fail, each with the marker as its name and its note. */
  function brokenSessions(): readonly Broken[] {
    const good = { ...sessionOn(crypto.randomUUID(), '2026-12-10'), taskName: MARKER, note: MARKER }
    const id = () => crypto.randomUUID()
    return [
      ['fields', { ...good, id: id(), deleted: MARKER }],
      ['task_name', { ...good, id: id(), taskName: `${MARKER} ` }],
      ['note', { ...good, id: id(), note: MARKER.repeat(10_000) }],
      ['timestamps', { ...good, id: id(), changedAt: MARKER }],
      ['tag_id', { ...good, id: id(), tagId: MARKER }],
      ['time_zone', { ...good, id: id(), timeZone: MARKER }],
      ['focused_time', { ...sessionOn(id(), '2026-12-10', 600), taskName: MARKER, note: MARKER }],
      ['stretch_sum', { ...good, id: id(), focusedSeconds: 1200 }],
    ]
  }

  it('every failed check of a saved timer names the check only', async () => {
    for (const [check, record] of brokenTimers()) {
      expect(checkSavedTimer(record, clock.now)).toEqual({ ok: false, check })
      await writeTimer(record)
      const logged = watchConsole()
      const tab = await openedTab({ clock })
      expect(tab.log.getSnapshot().restoreFailed).toBe(true)
      expect(printed(logged)).toEqual([JSON.stringify(`Couldn't restore the last timer: its saved record failed the "${check}" check.`)])
      vi.restoreAllMocks()
    }
  })

  it('every failed check of a saved session names the check only', async () => {
    const broken = brokenSessions()
    await withDatabase(async (db) => {
      for (const [, record] of broken) {
        await db.put('sessions', record)
      }
    })
    const logged = watchConsole()
    const tab = await openedTab({ clock })
    expect(tab.log.getSnapshot().sessions).toEqual([])
    const [warning, ...others] = printed(logged)
    expect(others).toEqual([])
    for (const [check] of broken) {
      expect(warning).toContain(check)
    }
    expect(warning).not.toContain(MARKER)
    // Changing one of them is refused, and prints nothing either.
    for (const [, record] of broken) {
      expect(await tab.log.changeSession((record as SessionRecord).id, { note: MARKER })).toMatchObject({ type: 'refused' })
    }
    expect(printed(logged)).toHaveLength(1)
  })

  it('a timer and sessions handed over by another tab: every failed check names the check only', async () => {
    const timers = brokenTimers()
    const sessions = brokenSessions()
    const [, record] = timers[0]
    // A tab running other code hands them all over (D-89).
    const channel = channels.forTab('X')()
    let letGo = (): void => undefined
    await new Promise<void>((granted) => {
      void locks.forTab('X').request('logbook.timer', {}, () => {
        granted()
        return new Promise<void>((done) => {
          letGo = done
        })
      })
    })
    channel.onmessage = (event) => {
      const { type, request } = event.data as { readonly type?: unknown; readonly request?: unknown }
      if (type === 'use_here') {
        channel.postMessage({ type: 'handover', request, state: { timer: record, sessions: sessions.map(([, session]) => session), presets: [] } })
        letGo()
      }
    }
    const tab = tabNamed('A')
    await settle(tab)
    const logged = watchConsole()
    tab.log.askForTimer()
    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ tab: 'in_charge', restoreFailed: true })
    expect(printed(logged)).toEqual(
      [
        `Couldn't restore the timer handed over by another tab: it failed the "version" check.`,
        ...sessions.map(([check]) => `A session handed over by another tab wasn't saved: it failed the "${check}" check.`),
      ].map((line) => JSON.stringify(line)),
    )
  })

  it('every save that fails, whatever its error says, and changes that are refused', async () => {
    await writeTimer(runningAt910(MARKER))
    await withDatabase((db) => db.put('sessions', { ...sessionOn('3f2c9a4e-0000-4000-8000-000000000001', '2026-12-09'), taskName: MARKER, note: MARKER }))
    const failure = () => Promise.reject(new Error(`Couldn't store ${MARKER}`))
    const logged = watchConsole()
    const tab = await openedTab({
      clock,
      open: async (events) => ({ ...(await openLogbook(events)), saveStep: failure, changeSession: failure, readNotes: failure, saveNote: failure }),
    })
    expect(tab.timer.getSnapshot().state.taskName).toBe(MARKER)

    clock.now += 15 * MINUTE
    tab.timer.tick()
    await tab.log.settled()
    expect(tab.timer.getSnapshot().records).toMatchObject([{ taskName: MARKER }])
    expect(tab.log.getSnapshot().unsaved).toBe('retrying')
    expect(await tab.log.changeSession('3f2c9a4e-0000-4000-8000-000000000001', { note: `${MARKER}!` })).toEqual({ type: 'failed' })
    expect(await tab.log.readNotes()).toBeNull()
    expect(await tab.log.saveNote(MARKER, MARKER)).toEqual({ type: 'failed' })
    expect(await tab.log.saveNote(MARKER, MARKER.repeat(10_000))).toEqual({ type: 'refused', check: 'note' })

    const lines = printed(logged)
    expect(lines.length).toBeGreaterThan(0)
    expect(lines.join('\n')).not.toContain(MARKER)
  })

  it('a name typed on the card, looked up, cut and saved, or not saved', async () => {
    const logged = watchConsole()
    const tab = await openedTab({ clock, open: async (events) => ({ ...(await openLogbook(events)), saveStep: () => Promise.reject(new Error(MARKER)) }) })
    tab.timer.setTaskName(`${MARKER} ${MARKER.repeat(20)}`)
    tab.timer.act('start')
    clock.now += 5 * MINUTE
    tab.timer.stopWithUndo()
    tab.timer.undoStop()
    await tab.log.settled()
    expect(tab.timer.getSnapshot().state.taskName).toHaveLength(120)
    expect(printed(logged).join('\n')).not.toContain(MARKER)
  })

  it('a living note: every failed check names the check only', async () => {
    const good = { key: MARKER, name: MARKER, text: MARKER, updatedAt: '2026-12-10T14:00:00.000Z' }
    await withDatabase(async (db) => {
      for (const note of [
        { ...good, key: `${MARKER}1`, text: 5 },
        { ...good, key: `${MARKER}2`, name: ` ${MARKER}2` },
        { ...good, key: `${MARKER}3`, name: `${MARKER}3`, text: MARKER.repeat(10_000) },
        { ...good, key: `${MARKER}4` },
        { ...good, key: `${MARKER}5`, name: `${MARKER}5`, updatedAt: MARKER },
        { ...good, key: `${MARKER}6`, name: `${MARKER}6`, copiedTo: MARKER },
      ]) {
        await db.put('notes', note)
      }
    })
    const tab = await openedTab({ clock })
    const logged = watchConsole()
    expect(await tab.log.readNotes()).toEqual([])
    const lines = printed(logged)
    expect(lines).toEqual(['fields', 'task_name', 'note', 'key', 'timestamps', 'copied_to'].map((check) => JSON.stringify(`A saved note was left out: it failed the "${check}" check.`)))
  })
})
