import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, HOUR, MINUTE, openTab, SECOND, type Tab, toronto } from '../testing/logHarness.ts'
import { type TroubledStorage, troubledStorage } from '../testing/troubledStorage.ts'
import { nameUnfinished, noteOnCard } from '../timer/cardNote.ts'
import { nameKey, sameName } from '../timer/names.ts'
import type { LivingNote } from '../timer/notes.ts'
import { type Cursor, movedCursor, typedAtCursor } from '../timer/noteText.ts'
import type { SessionRecord } from '../timer/session.ts'
import { type NameEdit, type NameEvent, nameStep, runNameStep } from '../timer/taskName.ts'
import { DB_NAME, DB_VERSION } from './db.ts'
import { savingTrouble } from './sessionLog.ts'

// Slice R6a's random runs (spec 14, "Task names and notes"): one or two tabs
// are used at random, as their screens would use them, while saves and reads
// fail and work again. Every word written is another one. In the end
// everything works, Try again is pressed, and what a tab still holds is taken
// over with Use here: each word has to be in a stored living note or session.
// The seeds are fixed, so every run of the tests is the same.

const RUNS = 300
const STEPS = 70
const NAMES = ['Write', 'Read', 'Plan', 'write ', '']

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

const wordsIn = (text: string): readonly string[] => text.split(/\s+/).filter((word) => word !== '')

/** Lets a little of the storage work happen, and leaves the rest under way. */
async function aMoment(turns: number): Promise<void> {
  for (let turn = 0; turn < turns; turn++) {
    await new Promise((resolve) => setImmediate(resolve))
  }
}

/** A tab and what its screen holds: the field the cursor is in, if any. */
interface OpenTab {
  readonly tab: Tab
  readonly storage: TroubledStorage
  readonly called: string
  name: NameEdit | null
}

interface Outcome {
  readonly did: readonly string[]
  readonly notes: readonly LivingNote[]
  readonly sessions: readonly SessionRecord[]
  /** Every word that was in the note once it was typed, in order. */
  readonly written: readonly string[]
  /** The words written under a task that had a finished session already: they are that one's for good. */
  readonly fixed: ReadonlyMap<string, string>
  /** A session was renamed, edited or deleted from its own row, in any tab. */
  readonly changed: { readonly named: boolean; readonly deleted: boolean }
  /** A tab had the timer while it couldn't read the notes, so its text was added to a stored one. */
  readonly added: boolean
}

interface Kind {
  /** Do reads and saves fail in these runs? */
  readonly troubles: boolean
}

async function run(seed: number, { troubles }: Kind): Promise<Outcome> {
  globalThis.indexedDB = new IDBFactory()
  const random = randomFrom(seed)
  const pick = <T,>(options: readonly T[]): T => options[Math.floor(random() * options.length)]
  const clock: Clock = { now: toronto('2026-12-10', pick(['06:00', '15:00', '22:30'])) }
  const locks = new FakeLocks()
  const channels = new FakeChannels()
  const timeouts = new FakeTimeouts()
  const did: string[] = []
  const written: string[] = []
  const fixed = new Map<string, string>()
  const changed = { named: false, deleted: false }
  let added = false
  const tabs: OpenTab[] = []
  let opened = 0

  async function settle(): Promise<void> {
    for (let round = 0; round < 4; round++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      await Promise.all(tabs.map(({ tab }) => tab.log.settled()))
    }
  }

  function open(): OpenTab {
    const called = `tab ${++opened}`
    const storage = troubledStorage(clock)
    const tab = openTab({
      clock,
      open: storage.open,
      tabs: { locks: locks.forTab(called), openChannel: channels.forTab(called), after: timeouts.after, databaseVersion: DB_VERSION },
    })
    const one: OpenTab = { tab, storage, called, name: null }
    tabs.push(one)
    return one
  }

  function close({ called }: OpenTab): void {
    locks.closeTab(called)
    channels.closeTab(called)
    tabs.splice(tabs.findIndex((other) => other.called === called), 1)
  }

  /** The tab with the timer, if one has it now. */
  const running = (): OpenTab | undefined => tabs.find(({ tab }) => tab.timer.getSnapshot().loaded)
  /** Closing it asks first: something there is in no other place. */
  const wouldLose = ({ tab }: OpenTab): boolean => {
    const { restoreFailed, unsavedHere } = tab.log.getSnapshot()
    return tab.timer.getSnapshot().loaded && (savingTrouble(tab.log.getSnapshot()) !== null || restoreFailed || unsavedHere)
  }

  // --- What the screen does ---

  function inName(one: OpenTab, event: NameEvent): void {
    const { timer, log } = one.tab
    timer.tick()
    const { state, view } = timer.getSnapshot()
    const step = nameStep(one.name, event, { name: state.taskName, mode: view.mode })
    one.name = step.edit
    runNameStep(timer, step, log.earlierTasks())
  }
  const leaveFields = (one: OpenTab): void => {
    inName(one, { type: 'leave', focusMoved: true })
    one.tab.timer.holdNote(false)
  }

  /** Types a word letter by letter, on a line of its own or in the middle of the text, and now and then a space first. */
  async function write(one: OpenTab): Promise<void> {
    inName(one, { type: 'leave', focusMoved: true })
    const { timer } = one.tab
    timer.holdNote(true)
    const word = `w${written.length + 1}x`
    did.push(word)
    const text = (): string => noteOnCard(timer.getSnapshot().state)
    const before = text()
    const gaps = [...before.matchAll(/\s/g)].map(({ index }) => index)
    const at = gaps.length > 0 && random() < 0.3 ? pick(gaps) : before.length
    const space = pick(at === 0 ? ['', '', ' ', '\n'] : [' ', '\n'])
    // What the field shows, with its cursor, which moves along when the text changes around it (pages/fieldTyping.ts).
    let shown = before
    let cursor: Cursor = { at, front: '', behind: '' }
    let typed = ''
    const slowly = random() < 0.2
    for (const letter of `${space}${word}`) {
      if (slowly) {
        await settle() // Each letter is saved before the next one.
      } else if (random() < 0.3) {
        await aMoment(1 + Math.floor(random() * 4))
      }
      const now = text()
      cursor = now === shown ? cursor : movedCursor(shown, cursor, now)
      if (!now.slice(0, cursor.at).endsWith(typed)) {
        break // Another note is on the card, or none: you see your letters go, and stop.
      }
      const put = typedAtCursor(cursor, letter)
      timer.setNote(now.slice(0, cursor.at) + put.text + now.slice(cursor.at))
      shown = text()
      cursor = put.cursor
      typed += letter.trim()
    }
    if (wordsIn(text()).includes(word)) {
      written.push(word)
      // Counted here, and not asked of the look-up: the sessions in the list, and the ones that ended in this tab, saved or not (N3).
      const { state, records } = timer.getSnapshot()
      const finished = [...(one.tab.log.getSnapshot().sessions ?? []), ...records]
      const has = finished.some(({ taskName, deleted }) => !deleted && sameName(taskName, state.taskName))
      if (has && state.taskName !== '' && state.waiting === null && !nameUnfinished(state)) {
        fixed.set(word, nameKey(state.taskName))
      }
    } else {
      written.push('')
    }
    if (random() < 0.3) {
      timer.holdNote(false)
    }
  }

  async function typeName(one: OpenTab): Promise<void> {
    one.tab.timer.holdNote(false)
    inName(one, { type: 'focus' })
    const name = pick(NAMES)
    did.push(JSON.stringify(name))
    for (let length = 0; length <= name.length; length += 1 + Math.floor(random() * 3)) {
      inName(one, { type: 'type', text: name.slice(0, length) })
      if (random() < 0.2) {
        await aMoment(1)
      }
    }
    inName(one, { type: 'type', text: name })
  }

  /** Presses a button: the field the cursor is in is left first, but not when a key on the page or the pop-out does it. */
  function press(one: OpenTab, action: 'start' | 'pause' | 'resume' | 'skip' | 'stop'): void {
    if (random() < 0.7) {
      leaveFields(one)
    }
    one.tab.timer.act(action)
    if (action === 'start' && one.name !== null) {
      inName(one, { type: 'started' })
    }
  }

  function passes(ms: number): void {
    clock.now += ms
    for (const { tab } of tabs) {
      tab.timer.tick()
    }
  }

  /** In any tab: going there leaves the field the cursor is in, and by the time you change something its list is up to date. */
  async function changeASession(change: (session: SessionRecord) => Parameters<Tab['log']['changeSession']>[1]): Promise<void> {
    const { tab } = pick(tabs)
    await withTimer(leaveFields)()
    await settle()
    const sessions = tab.log.getSnapshot().sessions ?? []
    if (sessions.length > 0) {
      const session = pick(sessions.toSorted((a, b) => a.startedAt.localeCompare(b.startedAt)).slice(-3))
      const asked = change(session)
      const result = await tab.log.changeSession(session.id, asked)
      if (result.type === 'applied') {
        changed.named ||= asked.deleted === undefined
        changed.deleted ||= asked.deleted !== undefined
      }
    }
  }

  const withTimer = (act: (one: OpenTab) => void | Promise<void>) => async () => {
    const one = running()
    if (one !== undefined) {
      await act(one)
    }
  }

  const trouble = (what: 'savesFail' | 'readsFail' | 'noteReadsFail' | 'timerReadsFail', fails: boolean) => () => {
    pick(tabs).storage.trouble[what] = fails
  }

  const usual: readonly (readonly [string, number, () => void | Promise<void>])[] = [
    ['write', 14, withTimer(write)],
    ['type a name', 5, withTimer(typeName)],
    ['Enter', 3, withTimer((one) => inName(one, { type: 'enter' }))],
    ['Esc', 1, withTimer((one) => inName(one, { type: 'escape' }))],
    ['leave the field', 3, withTimer(leaveFields)],
    ['start', 7, withTimer((one) => press(one, 'start'))],
    ['pause', 2, withTimer((one) => press(one, 'pause'))],
    ['resume', 2, withTimer((one) => press(one, 'resume'))],
    ['stop', 2, withTimer((one) => press(one, 'stop'))],
    ['skip', 3, withTimer((one) => press(one, 'skip'))],
    [
      'stop, and undo it',
      1,
      withTimer(({ tab }) => {
        tab.timer.stopWithUndo()
        tab.timer.undoStop()
      }),
    ],
    ['time passes', 7, () => passes(pick([20 * SECOND, 5 * MINUTE, 16 * MINUTE, 26 * MINUTE, 61 * MINUTE]))],
    ['midnight', 1, () => passes(toronto(new Date(clock.now + 19 * HOUR).toISOString().slice(0, 10), '00:01') - clock.now)],
    [
      'reload',
      3,
      async () => {
        const one = pick(tabs)
        await settle()
        if (!wouldLose(one)) {
          close(one)
          clock.now += pick([0, 0, 3 * MINUTE, 30 * MINUTE, 2 * HOUR])
          open()
          await settle()
        }
      },
    ],
    [
      'a second tab',
      2,
      async () => {
        if (tabs.length < 2) {
          open()
          await aMoment(5)
        }
      },
    ],
    [
      'close the other tab',
      1,
      async () => {
        await settle()
        const other = tabs.find((one) => !one.tab.timer.getSnapshot().loaded)
        if (other !== undefined && tabs.length > 1) {
          close(other)
        }
      },
    ],
    [
      'Use here',
      4,
      async () => {
        for (const { tab } of tabs) {
          if (!tab.timer.getSnapshot().loaded) {
            tab.log.askForTimer()
          }
        }
        await aMoment(3)
      },
    ],
    [
      'out of date',
      1,
      async () => {
        const one = running()
        if (one !== undefined && tabs.length > 1 && one.tab.log.getSnapshot().status === 'ready') {
          one.storage.close('newer_version')
          await aMoment(2)
        }
      },
    ],
    ['rename a session', 1, () => changeASession(() => ({ taskName: pick(['Write', 'Read', 'Plan', 'Other']) }))],
    ['delete a session', 1, () => changeASession(({ deleted }) => ({ deleted: !deleted }))],
    [
      'edit a session',
      1,
      () =>
        changeASession(({ note }) => {
          const word = `w${written.length + 1}x`
          written.push(word)
          did.push(word)
          return { note: `${note}\n${word}` }
        }),
    ],
    ['a moment', 6, () => aMoment(1 + Math.floor(random() * 6))],
    ['everything settles', 3, settle],
  ]
  const failing: typeof usual = [
    ['saving fails', 3, trouble('savesFail', true)],
    ['saving works', 3, trouble('savesFail', false)],
    ['loading fails', 2, trouble('readsFail', true)],
    ['loading works', 2, trouble('readsFail', false)],
    ['the notes can’t be read', 2, trouble('noteReadsFail', true)],
    ['the notes can be read', 2, trouble('noteReadsFail', false)],
    ['the timer can’t be read', 1, trouble('timerReadsFail', true)],
    ['the timer can be read', 1, trouble('timerReadsFail', false)],
    ['Try again', 3, () => void pick(tabs).tab.log.tryAgain()],
  ]
  const weighted = (troubles ? [...usual, ...failing] : usual).flatMap((step) => Array.from({ length: step[1] }, () => step))

  open()
  await settle()
  for (let step = 0; step < STEPS; step++) {
    const [name, , act] = pick(weighted)
    did.push(name)
    await act()
    added ||= running()?.tab.timer.getSnapshot().state.notesUnread === true
  }

  // Everything works again, you leave the field, and Try again is pressed in every tab.
  for (const one of tabs) {
    Object.assign(one.storage.trouble, { open: 'works', savesFail: false, readsFail: false, noteReadsFail: false, timerReadsFail: false })
  }
  await settle()
  const last = running()
  if (last !== undefined) {
    leaveFields(last)
  }
  await settle()
  for (const { tab } of [...tabs]) {
    await tab.log.tryAgain()
  }
  await settle()
  // What a tab still can't save goes to a new one. A tab that says everything is saved is closed, so a new one reads it.
  const holds = running()
  if (holds !== undefined && !wouldLose(holds)) {
    close(holds)
  }
  const other = open()
  await settle()
  other.tab.log.askForTimer()
  await settle()
  // The first Start saves a card that waited for the saved timer (spec 3.2).
  running()?.tab.timer.act('start')
  await settle()

  const db = await openDB(DB_NAME)
  try {
    return { did, fixed, changed, added, written: written.filter((word) => word !== ''), notes: (await db.getAll('notes')) as LivingNote[], sessions: (await db.getAll('sessions')) as SessionRecord[] }
  } finally {
    db.close()
    for (const { tab } of tabs) {
      tab.stop()
    }
  }
}

beforeEach(() => {
  // Messages between tabs wait their turn like everything else, so a run is the same each time.
  vi.stubGlobal('setTimeout', (act: () => void) => setImmediate(act))
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** What went wrong in a run, or nothing. */
function wrongIn({ written, fixed, changed, added, notes, sessions }: Outcome): readonly string[] {
  const texts = [...notes.map(({ text }) => text), ...sessions.map(({ note }) => note)]
  const all = new Set(texts.flatMap(wordsIn))
  const wrong = written.filter((word) => !all.has(word)).map((word) => `lost ${word}`)

  // A word stays with the task it was written for. After a rename or a delete, another task can have it (N3, N5).
  if (!changed.named && !changed.deleted) {
    for (const { key, text } of [...notes, ...sessions.map(({ taskName, note }) => ({ key: nameKey(taskName), text: note }))]) {
      const others = wordsIn(text).filter((word) => (fixed.get(word) ?? key) !== key)
      wrong.push(...others.map((word) => `${word} went from "${fixed.get(word)}" to "${key}"`))
    }
  }

  // Never twice in one note, unless two different versions were kept as one: a session's own was changed in
  // its row and then came back with its name (N5), or a tab that couldn't read the notes added its text (W6).
  if (!changed.named && !added) {
    for (const text of texts) {
      const words = wordsIn(text).filter((word) => /^w\d+x$/.test(word))
      if (new Set(words).size !== words.length) {
        wrong.push(`twice in ${JSON.stringify(text)}`)
      }
    }
  }
  return wrong
}

describe('words written at random', () => {
  it.each([
    ['while everything works', { troubles: false }],
    ['while saves and reads fail and work again', { troubles: true }],
  ] as const)(`none is lost, and none ends up with another task, %s, in ${RUNS} runs`, async (_when, kind) => {
    const errors = vi.mocked(console.error)
    const bad: string[] = []
    let words = 0
    let sessions = 0
    let doubled = 0
    for (let seed = 1; seed <= RUNS; seed++) {
      const outcome = await run(seed, kind)
      const wrong = [...wrongIn(outcome), ...errors.mock.calls.map(String)]
      errors.mockClear()
      words += outcome.written.length
      sessions += outcome.sessions.length
      doubled += outcome.changed.named || outcome.added ? 1 : 0
      if (wrong.length > 0) {
        bad.push(`seed ${seed}: ${wrong.join('; ')}\n${outcome.did.join(', ')}`)
      }
    }
    expect(bad).toEqual([])
    // The runs are worth something: many words, and many sessions.
    expect(words).toBeGreaterThan(8 * RUNS)
    expect(sessions).toBeGreaterThan(RUNS / 2)
    expect(doubled).toBeLessThan(0.9 * RUNS)
  }, 120_000)
})
