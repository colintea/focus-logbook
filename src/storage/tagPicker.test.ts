import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, MINUTE, openedTab, openTab, type Tab, type TabOptions, toronto } from '../testing/logHarness.ts'
import { ADDED_AT } from '../testing/presets.ts'
import { AZ_104, tagRecord, WRITING } from '../testing/tags.ts'
import { nextLine } from '../timer/display.ts'
import {
  chosenTagName,
  runTagChoice,
  type TagPicker,
  type TagPickerContext,
  type TagPickerEvent,
  type TagPickerStep,
  tagPickerOnTimerChange,
  tagPickerStep,
  tagPickerView,
  tagPill,
} from '../timer/tagPicker.ts'
import { MAX_TAGS, type Tag, TAG_WORDS } from '../timer/tags.ts'
import { TIMER_ERRORS } from '../timer/timer.ts'
import { DB_NAME, DB_VERSION, type LogbookStorage, openLogbook } from './db.ts'
import { type OpenEvents, timerPagePhase } from './sessionLog.ts'
import { addForList, createTagEdits, type TagEdits } from './tagEdits.ts'

// The card's tag picker on a real session log and timer store (spec 14, "Tags";
// D-103, D-106, D-107, D-186): what the Timer page does with each step's
// command, run here without React. Adding then choosing, an add that meets a
// break, a failed save, a refusal decided inside the database, and the last
// list read, which only ever names the chosen tag (D-106). In a finished
// session's row it is in rowTags.test.ts.

const AT_9 = toronto('2026-12-10', '09:00')

/** Stores tag records, as another tab or an earlier visit would. */
async function writeTags(records: readonly Tag[]): Promise<void> {
  ;(await openLogbook({ now: () => ADDED_AT })).close()
  const db = await openDB(DB_NAME)
  try {
    for (const record of records) {
      await db.put('tags', record)
    }
  } finally {
    db.close()
  }
}

/** Every saved session, as stored. */
async function savedSessions(): Promise<unknown[]> {
  const db = await openDB(DB_NAME)
  try {
    return await db.getAll('sessions')
  } finally {
    db.close()
  }
}

/** A tab's picker, driven the way the Timer page drives it: each step's command runs on the tab's timer and session log. */
class Screen {
  picker: TagPicker | null = null
  focus: TagPickerStep['focus'] = null
  /** Every focus move the picker's steps asked for, in order. */
  readonly moves: NonNullable<TagPickerStep['focus']>[] = []
  /** The choices refused by the timer logic, as runTagChoice returned them. */
  readonly refusals: string[] = []
  /** What the message at the bottom hears of (message.ts). */
  readonly edits: TagEdits
  private sessions = 0
  private readonly tab: Tab

  constructor(tab: Tab) {
    this.tab = tab
    this.edits = createTagEdits(tab.log)
  }

  context(): TagPickerContext {
    const { state, view } = this.tab.timer.getSnapshot()
    return { tags: this.tab.log.getSnapshot().tags, chosen: state.tagId, mode: view.mode }
  }

  /** Opens the picker (a press on the pill, or T). */
  open(): void {
    this.sessions += 1
    this.dispatch({ type: 'open', session: this.sessions })
  }

  /** A user event; a create's result comes back later, through `created`. */
  dispatch(event: TagPickerEvent): Promise<void> {
    const result = tagPickerStep(this.picker, event, this.context())
    this.picker = result.picker
    this.focus = result.focus
    if (result.focus !== null) {
      this.moves.push(result.focus)
    }
    const { command } = result
    if (command?.type === 'choose') {
      const refusal = runTagChoice(this.tab.timer, command)
      if (refusal !== null) {
        this.refusals.push(refusal)
      }
    } else if (command?.type === 'create') {
      return addForList(this.edits, this.tab.log, command.name).then((created) => this.dispatch({ type: 'created', session: command.session, result: created }))
    }
    return Promise.resolve()
  }

  /** What the timer page does on each timer change: closes the picker when a run ends or a break comes. */
  timerChanged(before: { readonly status: 'idle' | 'running' | 'paused' }): void {
    this.picker = tagPickerOnTimerChange(this.picker, before, this.tab.timer.getSnapshot().view)
  }

  /** The rows' labels, the highlighted one marked "›". */
  rows(): string[] {
    if (this.picker === null) {
      return []
    }
    return tagPickerView(this.picker, this.context()).rows.map((row) => `${row.highlighted ? '› ' : ''}${row.label}`)
  }

  /** The pill's text, named as the page names it. */
  pill(): string {
    const { tags, lastReadTags } = this.tab.log.getSnapshot()
    return tagPill(chosenTagName(this.tab.timer.getSnapshot().state.tagId, tags, lastReadTags)).text
  }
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

/** A Logbook tab on this device: its own timer and session log, the shared database, lock and channel. */
function tabNamed(name: string, options: TabOptions = {}): Tab {
  return openTab({ clock, tabs: { locks: locks.forTab(name), openChannel: channels.forTab(name), after: timeouts.after, databaseVersion: DB_VERSION }, ...options })
}

/** Lets every tab's storage work, lock grants and channel messages run until things are quiet. */
async function settle(...tabs: Tab[]): Promise<void> {
  for (let round = 0; round < 5; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await Promise.all(tabs.map((tab) => tab.log.settled()))
  }
}

describe('adding a tag from the picker (D-107, D-186)', () => {
  it('Add adds the tag, chooses it, announces it, closes the picker and sends focus to Start/Pause; the session ends with it', async () => {
    await writeTags([AZ_104, WRITING])
    const tab = await openedTab({ clock })
    const screen = new Screen(tab)

    screen.open()
    expect(screen.focus).toBe('field')
    await screen.dispatch({ type: 'text', text: 'Spanish' })
    expect(screen.rows()).toEqual(['› Add "Spanish"'])
    await screen.dispatch({ type: 'enter' })

    const spanish = tab.log.getSnapshot().tags?.find((tag) => tag.name === 'Spanish')
    expect(spanish).toBeDefined()
    expect(tab.log.getSnapshot().tags?.map((tag) => tag.name)).toEqual(['AZ-104 study', 'Spanish', 'Writing'])
    expect(screen.picker).toBeNull()
    expect(screen.focus).toBe('primary')
    expect(tab.timer.getSnapshot()).toMatchObject({ state: { tagId: spanish?.id }, announcement: 'Spanish chosen' })
    expect(screen.pill()).toBe('Spanish')

    // Space starts the session, which is saved with the tag chosen when it ends.
    tab.timer.act('start')
    clock.now += 25 * MINUTE
    tab.timer.tick()
    await tab.log.settled()
    expect(tab.timer.getSnapshot().records.at(-1)).toMatchObject({ tagId: spanish?.id, outcome: 'completed' })
    expect(await savedSessions()).toEqual([expect.objectContaining({ tagId: spanish?.id })])
  })

  it('a tag picked during a run is the one the session is saved with', async () => {
    await writeTags([AZ_104, WRITING])
    const tab = await openedTab({ clock })
    const screen = new Screen(tab)
    tab.timer.act('start')
    clock.now += 5 * MINUTE

    screen.open()
    await screen.dispatch({ type: 'text', text: 'writ' })
    await screen.dispatch({ type: 'enter' })
    expect(tab.timer.getSnapshot()).toMatchObject({ state: { tagId: WRITING.id }, view: { status: 'running' }, announcement: 'Writing chosen' })

    clock.now += 20 * MINUTE
    tab.timer.tick()
    expect(tab.timer.getSnapshot().records.at(-1)).toMatchObject({ tagId: WRITING.id })
  })

  it('if the session ends while the tag is being added, the picker closes, the tag stays added, and nothing is chosen: breaks have no tag', async () => {
    const tab = await openedTab({ clock })
    const screen = new Screen(tab)
    tab.timer.act('start')
    clock.now += 25 * MINUTE - 1000

    screen.open()
    await screen.dispatch({ type: 'text', text: 'Spanish' })
    const creating = screen.dispatch({ type: 'enter' })
    expect(screen.picker).toMatchObject({ creating: true })

    // The session reaches zero before the tag is saved: the break is offered, and the picker closes.
    clock.now += 1000
    tab.timer.tick()
    screen.timerChanged({ status: 'running' })
    expect(screen.picker).toBeNull()
    expect(tab.timer.getSnapshot().view.mode).toBe('short_break')

    await creating
    expect(tab.log.getSnapshot().tags?.map((tag) => tag.name)).toEqual(['Spanish'])
    expect(screen.refusals).toEqual([TIMER_ERRORS.tagOnBreak])
    expect(tab.timer.getSnapshot()).toMatchObject({ state: { tagId: null }, announcement: TIMER_ERRORS.tagOnBreak })
    // Focus stays where it was: the picker it came from is gone.
    expect(screen.focus).toBeNull()
    // The session ended untagged, as it was when it ended.
    expect(tab.timer.getSnapshot().records.at(-1)).toMatchObject({ tagId: null, outcome: 'completed' })
  })

  /** A tab where no tag can be saved, until `works` is called. */
  async function tagsNotSaved(): Promise<{ readonly tab: Tab; readonly works: () => void }> {
    let fails = true
    const open = async (events: OpenEvents): Promise<LogbookStorage> => {
      const storage = await openLogbook({ ...events, now: () => clock.now })
      return {
        ...storage,
        changeTags: async (decide) => {
          if (fails) {
            throw new DOMException('The disk is full.', 'QuotaExceededError')
          }
          await storage.changeTags(decide)
        },
      }
    }
    return {
      tab: await openedTab({ clock, open }),
      works: () => {
        fails = false
      },
    }
  }

  it('a tag that can’t be saved: the list stays with what you typed, nothing is chosen, and the message at the bottom says so (L8)', async () => {
    const { tab } = await tagsNotSaved()
    const screen = new Screen(tab)

    screen.open()
    await screen.dispatch({ type: 'text', text: 'Spanish' })
    await screen.dispatch({ type: 'enter' })

    expect(screen.picker).toMatchObject({ text: 'Spanish', creating: false })
    expect(screen.rows()).toEqual(['› Add "Spanish"'])
    expect(screen.edits.getSnapshot().news).toEqual({ count: 1, kind: 'save_failed', name: '' })
    expect(screen.focus).toBeNull()
    expect(tab.timer.getSnapshot()).toMatchObject({ state: { tagId: null }, announcement: '' })
    expect(tab.log.getSnapshot().tags).toEqual([])

    await screen.dispatch({ type: 'text', text: 'Spanis' })
    expect(screen.rows()).toEqual(['› Add "Spanis"'])
  })

  it('Enter then tries again; each time it fails is a message of its own, so it is read out again, and once it works the tag is chosen (L8)', async () => {
    const { tab, works } = await tagsNotSaved()
    const screen = new Screen(tab)
    const changes = vi.spyOn(tab.log, 'addTag')

    screen.open()
    await screen.dispatch({ type: 'text', text: 'Spanish' })
    await screen.dispatch({ type: 'enter' })
    await screen.dispatch({ type: 'enter' })
    expect(changes).toHaveBeenCalledTimes(2)
    expect(screen.edits.getSnapshot().news?.count).toBe(2)
    expect(screen.rows()).toEqual(['› Add "Spanish"'])

    works()
    await screen.dispatch({ type: 'enter' })
    expect(screen.picker).toBeNull()
    expect(screen.pill()).toBe('Spanish')
    expect(screen.edits.getSnapshot().news?.count).toBe(2)
  })

  it('at 30 tags, another tab’s 30th makes this tab’s Add a refusal decided in the database; no 31st tag is saved, and the list says the limit (L4, L8)', async () => {
    const twentyNine = Array.from({ length: MAX_TAGS - 1 }, (_, index) => tagRecord(index + 10, `tag ${index + 1}`))
    await writeTags(twentyNine)
    const tab = await openedTab({ clock })
    const screen = new Screen(tab)

    screen.open()
    await screen.dispatch({ type: 'text', text: 'Spanish' })
    expect(screen.rows()).toEqual(['› Add "Spanish"'])

    // Another tab adds the 30th; its notice hasn't arrived here yet.
    await writeTags([tagRecord(50, 'French')])
    await screen.dispatch({ type: 'enter' })

    expect(tab.log.getSnapshot().tags).toHaveLength(MAX_TAGS)
    expect(screen.edits.getSnapshot().news).toEqual({ count: 1, kind: 'tags_full', name: '' })
    expect(screen.rows()).toEqual([])
    expect(tagPickerView(screen.picker as TagPicker, screen.context()).status).toBe('You can have up to 30 tags.')
    expect(tab.timer.getSnapshot().state.tagId).toBeNull()
    // Enter does nothing more at the limit.
    await screen.dispatch({ type: 'enter' })
    expect(screen.picker).toMatchObject({ text: 'Spanish', creating: false })
    expect(tab.log.getSnapshot().tags).toHaveLength(MAX_TAGS)
  })

  it('a tag another tab has just added with that name is found, and chosen and read out as it is written there', async () => {
    await writeTags([AZ_104])
    const tab = await openedTab({ clock })
    const screen = new Screen(tab)
    screen.open()
    await screen.dispatch({ type: 'text', text: 'spanish' })
    await writeTags([tagRecord(50, 'Spanish')])
    await screen.dispatch({ type: 'enter' })
    expect(tab.timer.getSnapshot()).toMatchObject({ state: { tagId: tagRecord(50, '').id }, announcement: 'Spanish chosen' })
    expect(screen.edits.getSnapshot().news).toBeNull()
  })
})

// D-107, refined in the PR #13 review: Enter on Create asked to create and choose, so a save that
// finishes after the picker was closed still chooses the tag, with focus left where it was.
describe('a create that finishes after the picker was closed (D-107)', () => {
  it('Esc while the tag is being added: once saved, it is still chosen and announced, and focus stays on the pill', async () => {
    await writeTags([AZ_104, WRITING])
    const tab = await openedTab({ clock })
    const screen = new Screen(tab)

    screen.open()
    await screen.dispatch({ type: 'text', text: 'Spanish' })
    const creating = screen.dispatch({ type: 'enter' })
    expect(screen.picker).toMatchObject({ creating: true })
    const announced = tab.timer.getSnapshot().announcementCount

    // Esc before the save finishes: the picker closes, focus back on the pill.
    await screen.dispatch({ type: 'close', how: 'escape' })
    expect(screen.picker).toBeNull()
    expect(screen.moves).toEqual(['field', 'pill'])

    await creating
    const spanish = tab.log.getSnapshot().tags?.find((tag) => tag.name === 'Spanish')
    expect(spanish).toBeDefined()
    expect(tab.timer.getSnapshot()).toMatchObject({
      state: { tagId: spanish?.id },
      announcement: 'Spanish chosen',
      announcementCount: announced + 1,
    })
    expect(screen.pill()).toBe('Spanish')
    expect(screen.refusals).toEqual([])
    // No move to Start/Pause: focus stays on the pill, where Esc put it.
    expect(screen.moves).toEqual(['field', 'pill'])
  })

  it('Esc, then the session reaches zero before the save finishes: the tag stays added, and the timer refuses the choice', async () => {
    const tab = await openedTab({ clock })
    const screen = new Screen(tab)
    tab.timer.act('start')
    clock.now += 25 * MINUTE - 1000

    screen.open()
    await screen.dispatch({ type: 'text', text: 'Spanish' })
    const creating = screen.dispatch({ type: 'enter' })
    await screen.dispatch({ type: 'close', how: 'escape' })
    expect(screen.moves).toEqual(['field', 'pill'])

    clock.now += 1000
    tab.timer.tick()
    screen.timerChanged({ status: 'running' })
    expect(tab.timer.getSnapshot().view.mode).toBe('short_break')

    await creating
    expect(tab.log.getSnapshot().tags?.map((tag) => tag.name)).toEqual(['Spanish'])
    expect(screen.refusals).toEqual([TIMER_ERRORS.tagOnBreak])
    expect(tab.timer.getSnapshot()).toMatchObject({ state: { tagId: null }, announcement: TIMER_ERRORS.tagOnBreak })
    expect(tab.timer.getSnapshot().records.at(-1)).toMatchObject({ tagId: null, outcome: 'completed' })
    // The picker moves no focus; where focus goes when the pill leaves for the break is the timer's step rule (D-77).
    expect(screen.moves).toEqual(['field', 'pill'])
  })
})

describe('another tab changes the tags while the picker is open (D-101, D-103)', () => {
  it('the open list follows the "tags changed" notice', async () => {
    await writeTags([AZ_104, WRITING])
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    const screen = new Screen(a)

    screen.open()
    expect(screen.rows()).toEqual(['AZ-104 study', 'Writing'])
    expect((await b.log.addTag('Spanish')).type).toBe('applied')
    await settle(a, b)
    expect(screen.rows()).toEqual(['AZ-104 study', 'Spanish', 'Writing'])
  })
})

describe('Use here moves the timer while the picker is open (D-98, D-101)', () => {
  it('the picker goes with the timer screen; a pick it would still send is refused, and no tag is chosen in either tab', async () => {
    await writeTags([AZ_104, WRITING])
    const a = tabNamed('A')
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    // In A, the picker is open with AZ-104 study highlighted, not picked yet.
    const screen = new Screen(a)
    screen.open()
    await screen.dispatch({ type: 'move', by: 1 })

    b.log.askForTimer()
    await settle(a, b)

    // A shows the notice instead of the timer, so the picker is gone with it; a pick it would still send is refused.
    expect(timerPagePhase(a.log.getSnapshot(), a.timer.getSnapshot().loaded)).toBe('elsewhere')
    await screen.dispatch({ type: 'enter' })
    expect(screen.refusals).toEqual([TIMER_ERRORS.notLoaded])
    await settle(a, b)
    expect(b.log.getSnapshot().tab).toBe('in_charge')
    expect(b.timer.getSnapshot().state.tagId).toBeNull()
  })
})

describe('the last list read names the chosen tag, and is never used to choose one (D-106)', () => {
  /** A tab that has read AZ-104 study and Writing, with AZ-104 study chosen and a session running, then went out of date. */
  async function steppedAside() {
    await writeTags([AZ_104, WRITING])
    let events: OpenEvents | undefined
    let storage: LogbookStorage | undefined
    const open = async (opened: OpenEvents) => {
      events = opened
      storage = await openLogbook({ ...opened, now: () => clock.now })
      return storage
    }
    const tab = await openedTab({ clock, open })
    expect(tab.timer.setTag(AZ_104.id)).toBeNull()
    tab.timer.act('start')
    await tab.log.settled()
    // indexedDB.open('logbook', 5) in another tab.
    storage?.close()
    events?.onClosed('newer_version')
    return tab
  }

  it('out of date: the tags are unreadable, the last list read is kept, and the pill keeps the name', async () => {
    const tab = await steppedAside()
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tags: null, lastReadTags: [AZ_104, WRITING] })
    expect(tab.timer.getSnapshot()).toMatchObject({ loaded: true, state: { tagId: AZ_104.id }, view: { status: 'running' } })
    expect(new Screen(tab).pill()).toBe('AZ-104 study')
  })

  it('the timer refuses a tag from the last list read: choosing checks a fresh read only', async () => {
    const tab = await steppedAside()
    expect(tab.timer.setTag(WRITING.id)).toBe(TAG_WORDS.unknownTag)
    expect(tab.timer.setTag(AZ_104.id)).toBe(TAG_WORDS.unknownTag)
    expect(tab.timer.getSnapshot().state.tagId).toBe(AZ_104.id)
    // Only "No tag" can be chosen.
    expect(tab.timer.setTag(null)).toBeNull()
  })

  it('the picker shows only "Tags can’t be changed right now.", and nothing in it chooses or creates a tag', async () => {
    const tab = await steppedAside()
    const screen = new Screen(tab)
    screen.open()
    expect(screen.focus).toBe('picker')
    expect(tagPickerView(screen.picker as TagPicker, screen.context())).toMatchObject({ unreadable: true, rows: [] })
    for (const event of [
      { type: 'text', text: 'Writing' },
      { type: 'enter' },
      { type: 'pick', key: WRITING.id },
      { type: 'pick', key: 'none' },
      { type: 'pick', key: 'create' },
    ] as const) {
      await screen.dispatch(event)
    }
    expect(tab.timer.getSnapshot().state.tagId).toBe(AZ_104.id)
    expect(tab.log.getSnapshot().lastReadTags).toEqual([AZ_104, WRITING])
  })

  it('a picker open with its list closes when the tab goes out of date', async () => {
    await writeTags([AZ_104, WRITING])
    let events: OpenEvents | undefined
    let storage: LogbookStorage | undefined
    const open = async (opened: OpenEvents) => {
      events = opened
      storage = await openLogbook({ ...opened, now: () => clock.now })
      return storage
    }
    const tab = await openedTab({ clock, open })
    tab.timer.act('start')
    const screen = new Screen(tab)
    screen.open()
    await screen.dispatch({ type: 'move', by: 1 })
    storage?.close()
    events?.onClosed('newer_version')
    expect(screen.rows()).toEqual([])
    // What the page does next with the picker it kept: it is closed, and Enter picks nothing.
    await screen.dispatch({ type: 'enter' })
    expect(screen.picker).toBeNull()
    expect(tab.timer.getSnapshot().state.tagId).toBeNull()
  })

  it('tags that couldn’t be read on opening: a restored tag is kept and named "Tag", and Up next ends "· Tag"', async () => {
    await writeTags([AZ_104])
    const saved = await openedTab({ clock })
    expect(saved.timer.setTag(AZ_104.id)).toBeNull()
    await saved.log.settled()
    saved.stop()

    const open = async (events: OpenEvents): Promise<LogbookStorage> => ({
      ...(await openLogbook({ ...events, now: () => clock.now })),
      readTags: async () => {
        throw new DOMException('The tags could not be read.', 'UnknownError')
      },
    })
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const tab = await openedTab({ clock, open })
    expect(tab.log.getSnapshot()).toMatchObject({ tags: null, lastReadTags: null })
    // Not dropped: the drop rule waits for a fresh read (D-103).
    expect(tab.timer.getSnapshot().state.tagId).toBe(AZ_104.id)
    expect(new Screen(tab).pill()).toBe('Tag')

    tab.timer.act('start')
    clock.now += 25 * MINUTE
    tab.timer.tick()
    const { view, state } = tab.timer.getSnapshot()
    const { tags, lastReadTags } = tab.log.getSnapshot()
    expect(nextLine(view, state.preset, chosenTagName(state.tagId, tags, lastReadTags))).toBe('Up next: Focus · Session 2 · 25:00 · Tag')
  })

  it('the last list read follows every successful read, and stays when a read fails', async () => {
    await writeTags([AZ_104])
    const reads = { failing: false }
    const a = tabNamed('A', {
      open: async (events: OpenEvents): Promise<LogbookStorage> => {
        const storage = await openLogbook({ ...events, now: () => clock.now })
        return {
          ...storage,
          readTags: async () => {
            if (reads.failing) {
              throw new DOMException('The tags could not be read.', 'UnknownError')
            }
            return storage.readTags()
          },
        }
      },
    })
    await settle(a)
    const b = tabNamed('B')
    await settle(a, b)
    expect(a.log.getSnapshot()).toMatchObject({ tags: [AZ_104], lastReadTags: [AZ_104] })

    await b.log.addTag('Writing')
    await settle(a, b)
    const both = a.log.getSnapshot().tags
    expect(both?.map((tag) => tag.name)).toEqual(['AZ-104 study', 'Writing'])
    expect(a.log.getSnapshot().lastReadTags).toEqual(both)

    reads.failing = true
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await b.log.addTag('Spanish')
    await settle(a, b)
    expect(a.log.getSnapshot()).toMatchObject({ tags: null, lastReadTags: both })
  })
})
