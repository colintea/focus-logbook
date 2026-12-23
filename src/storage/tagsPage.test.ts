import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeChannels, FakeLocks, FakeTimeouts } from '../testing/fakeTabs.ts'
import { type Clock, MINUTE, openedTab, openTab, type Tab, type TabOptions, toronto } from '../testing/logHarness.ts'
import { ADDED_AT } from '../testing/presets.ts'
import { heard } from '../testing/statusRegion.ts'
import { AZ_104, tagRecord, WRITING } from '../testing/tags.ts'
import { chosenTagName, tagPill } from '../timer/tagPicker.ts'
import { type Tag, TAG_WORDS } from '../timer/tags.ts'
import {
  runTagsPageCommand,
  type Spoken,
  TAGS_PAGE_AT_REST,
  TAGS_PAGE_WORDS,
  type TagsPage,
  type TagsPageEvent,
  type TagsPageFocus,
  type TagsPageStep,
  tagsPageContext,
  tagsPageLoading,
  tagsPageStep,
  tagsPageView,
  timerSessionOf,
} from '../timer/tagsPage.ts'
import { DB_NAME, DB_VERSION, type LogbookStorage, openLogbook, TIMER_KEY } from './db.ts'
import type { OpenEvents } from './sessionLog.ts'

// The Tags page on a real session log, timer store and in-memory database
// (spec 14, "Tags page"; D-102, D-103, D-105, D-106, D-109, D-110): what the
// page does with each step's command, run here without React. Changes saved
// and read out, a save that keeps failing, two tabs (the current-session
// sentence from the saved timer record, a delete that reaches the running
// session, a rename seen without a reload, an edit closed by another tab's
// delete), and the read-only view of a tab that went out of date.

const AT_9 = toronto('2026-12-10', '09:00')
const PORTFOLIO = tagRecord(4, 'Portfolio app')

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

/** Every record in a store, as stored. */
async function stored(store: 'tags' | 'sessions'): Promise<unknown[]> {
  const db = await openDB(DB_NAME)
  try {
    return await db.getAll(store)
  } finally {
    db.close()
  }
}

/** Overwrites the saved timer record, as a damaged write or an extension might. */
async function putTimerRecord(record: unknown): Promise<void> {
  const db = await openDB(DB_NAME)
  try {
    await db.put('timer', record, TIMER_KEY)
  } finally {
    db.close()
  }
}

/** A tab's Tags page, driven the way the page drives it: each command runs on the tab's session log, and every change of its snapshot is a 'tags_changed' event. */
class TagsScreen {
  page: TagsPage = TAGS_PAGE_AT_REST
  focus: TagsPageFocus | null = null
  /** The last step's onlyIfFocusIn. */
  onlyIfFocusIn: string | null = null
  /** Every announcement, in order, as the status region is given them. */
  readonly spoken: Spoken[] = []
  private readonly tab: Tab

  constructor(tab: Tab) {
    this.tab = tab
    tab.log.subscribe(() => this.dispatch({ type: 'tags_changed' }))
  }

  dispatch(event: TagsPageEvent): void {
    const context = tagsPageContext(this.tab.log.getSnapshot(), timerSessionOf(this.tab.timer.getSnapshot()))
    const result: TagsPageStep = tagsPageStep(this.page, event, context)
    if (result.page.spoken.count !== this.page.spoken.count) {
      this.spoken.push(result.page.spoken)
    }
    this.page = result.page
    if (result.focus !== null) {
      this.focus = result.focus
      this.onlyIfFocusIn = result.onlyIfFocusIn
    }
    if (result.command !== null) {
      runTagsPageCommand(this.tab.log, result.command, (next) => this.dispatch(next))
    }
  }

  view() {
    return tagsPageView(this.page, tagsPageContext(this.tab.log.getSnapshot(), timerSessionOf(this.tab.timer.getSnapshot())))
  }

  /** Each row as "name", "✎ name" (renaming) or "? name" (confirming), with " +" for the current-session sentence. */
  rows(): string[] {
    return this.view().rows.map((row) => {
      if (row.kind === 'renaming') {
        return `✎ ${row.name}`
      }
      if (row.kind === 'confirming') {
        return `? ${row.name}${row.sentences.includes(TAGS_PAGE_WORDS.currentSession) ? ' +' : ''}`
      }
      return row.name
    })
  }
}

/** The pill's text in a tab, named as the Timer page names it. */
function pillOf(tab: Tab): string {
  const { tags, lastReadTags } = tab.log.getSnapshot()
  return tagPill(chosenTagName(tab.timer.getSnapshot().state.tagId, tags, lastReadTags)).text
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
  for (let round = 0; round < 6; round++) {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await Promise.all(tabs.map((tab) => tab.log.settled()))
  }
}

/** Tab A runs the timer, tab B waits; both have read the tags. */
async function twoTabs(tags: readonly Tag[] = [AZ_104, WRITING, PORTFOLIO]): Promise<{ a: Tab; b: Tab }> {
  await writeTags(tags)
  const a = tabNamed('a')
  await settle(a)
  const b = tabNamed('b')
  await settle(a, b)
  expect(a.log.getSnapshot().tab).toBe('in_charge')
  expect(b.timer.getSnapshot().loaded).toBe(false)
  return { a, b }
}

describe('adding, renaming and deleting on a real session log (spec 6.6)', () => {
  it('each change is stored, read out and leaves focus where 6.6 says; renaming keeps the ID', async () => {
    await writeTags([AZ_104, WRITING])
    const tab = await openedTab({ clock })
    const screen = new TagsScreen(tab)
    expect(screen.view()).toMatchObject({ count: '2 of 30 tags', readOnly: false })

    screen.dispatch({ type: 'new_text', text: 'Spanish ' })
    screen.dispatch({ type: 'add' })
    await settle(tab)
    expect(screen.rows()).toEqual(['AZ-104 study', 'Spanish', 'Writing'])
    expect(screen.view().newTag).toMatchObject({ text: '', message: null })
    expect(screen.focus).toEqual({ to: 'new_field' })
    const spanish = tab.log.getSnapshot().tags?.find((tag) => tag.name === 'Spanish')
    expect(spanish).toBeDefined()

    screen.dispatch({ type: 'rename', tagId: spanish?.id ?? '' })
    screen.dispatch({ type: 'rename_text', text: 'Spanish B1' })
    screen.dispatch({ type: 'save' })
    await settle(tab)
    expect(screen.rows()).toEqual(['AZ-104 study', 'Spanish B1', 'Writing'])
    expect(screen.focus).toEqual({ to: 'pencil', tagId: spanish?.id })
    expect(tab.log.getSnapshot().tags?.find((tag) => tag.name === 'Spanish B1')?.id).toBe(spanish?.id)

    screen.dispatch({ type: 'ask_delete', tagId: spanish?.id ?? '' })
    expect(screen.focus).toEqual({ to: 'keep' })
    screen.dispatch({ type: 'confirm_delete' })
    await settle(tab)
    expect(screen.rows()).toEqual(['AZ-104 study', 'Writing'])
    expect(screen.focus).toEqual({ to: 'pencil', tagId: WRITING.id })
    expect(await stored('tags')).toContainEqual(expect.objectContaining({ id: spanish?.id, name: 'Spanish B1', deleted: true }))
    expect(heard(screen.spoken)).toEqual(['Spanish added', 'Renamed to Spanish B1', 'Spanish B1 deleted'])
  })

  it('renaming the chosen tag changes the pill at once (D-110)', async () => {
    await writeTags([AZ_104, WRITING])
    const tab = await openedTab({ clock })
    expect(tab.timer.setTag(AZ_104.id)).toBeNull()
    const screen = new TagsScreen(tab)
    screen.dispatch({ type: 'rename', tagId: AZ_104.id })
    screen.dispatch({ type: 'rename_text', text: 'AZ-104 Study' })
    screen.dispatch({ type: 'save' })
    await settle(tab)
    expect(pillOf(tab)).toBe('AZ-104 Study')
    expect(tab.timer.getSnapshot().state.tagId).toBe(AZ_104.id)
  })

  it('a rename to another tag’s name, decided in the database, shows under the field; nothing is stored', async () => {
    await writeTags([AZ_104, WRITING])
    const tab = await openedTab({ clock })
    const screen = new TagsScreen(tab)
    screen.dispatch({ type: 'rename', tagId: WRITING.id })
    screen.dispatch({ type: 'rename_text', text: 'French' })
    // Another tab adds "French"; its notice hasn't arrived here yet.
    await writeTags([tagRecord(9, 'French')])
    screen.dispatch({ type: 'save' })
    await settle(tab)
    expect(screen.view().rows.find((row) => row.tagId === WRITING.id)).toMatchObject({ kind: 'renaming', text: 'French', message: TAG_WORDS.nameTaken })
    expect(screen.focus).toEqual({ to: 'rename_field' })
    expect(await stored('tags')).toContainEqual(WRITING)
  })

  it('the page shows nothing until the first read of the tags has settled, never the unreadable message', async () => {
    await writeTags([AZ_104])
    const tab = openTab({ clock })
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'opening', tags: null, tagsPending: true })
    expect(tagsPageLoading(tab.log.getSnapshot())).toBe(true)
    expect(new TagsScreen(tab).view()).toMatchObject({ loading: true, readOnly: false })
    await settle(tab)
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'ready', tags: [AZ_104], tagsPending: false })
    expect(tagsPageLoading(tab.log.getSnapshot())).toBe(false)
  })

  it('with no database at all, the page says the tags can’t be changed, with no list', async () => {
    const tab = await openedTab({
      clock,
      open: async () => {
        throw new DOMException('No storage here.', 'InvalidStateError')
      },
    })
    expect(tab.log.getSnapshot()).toMatchObject({ status: 'unavailable', tagsPending: false })
    expect(new TagsScreen(tab).view()).toMatchObject({ loading: false, readOnly: true, rows: [], count: null, newTag: null })
  })
})

describe('a save that fails (D-105, D-109)', () => {
  const failing = async (events: OpenEvents): Promise<LogbookStorage> => ({
    ...(await openLogbook({ ...events, now: () => clock.now })),
    changeTags: async () => {
      throw new DOMException('The disk is full.', 'QuotaExceededError')
    },
  })

  it('changes nothing, keeps what was typed, and is read out again when the retry fails the same way', async () => {
    await writeTags([AZ_104])
    const tab = await openedTab({ clock, open: failing })
    const screen = new TagsScreen(tab)
    screen.dispatch({ type: 'new_text', text: 'Spanish' })
    screen.dispatch({ type: 'add' })
    await settle(tab)
    expect(screen.view().newTag).toEqual({ text: 'Spanish', greyed: false, message: "Couldn't save the tag. Try again." })
    screen.dispatch({ type: 'add' })
    await settle(tab)
    expect(screen.view().newTag?.message).toBe("Couldn't save the tag. Try again.")
    expect(heard(screen.spoken)).toEqual(["Couldn't save the tag. Try again.", "Couldn't save the tag. Try again."])
    expect(tab.log.getSnapshot().tags).toEqual([AZ_104])

    screen.dispatch({ type: 'ask_delete', tagId: AZ_104.id })
    screen.dispatch({ type: 'confirm_delete' })
    await settle(tab)
    expect(screen.rows()).toEqual(['? AZ-104 study'])
    expect(screen.view().rows[0]).toMatchObject({ message: TAG_WORDS.saveFailed })
    expect(await stored('tags')).toEqual([AZ_104])
  })
})

describe('the current-session sentence in another tab, from the saved timer record (D-102)', () => {
  it('deleting the running session’s tag from the tab not running the timer: the sentence shows, the pill turns to "Add a tag", and the session is saved with no tag', async () => {
    const { a, b } = await twoTabs()
    expect(a.timer.setTag(AZ_104.id)).toBeNull()
    a.timer.act('start')
    clock.now += 5 * MINUTE
    a.timer.tick()
    await settle(a, b)

    const screen = new TagsScreen(b)
    screen.dispatch({ type: 'ask_delete', tagId: AZ_104.id })
    // The record is read first; the row asks once it has been.
    expect(screen.rows()).toEqual(['AZ-104 study', 'Portfolio app', 'Writing'])
    await settle(a, b)
    expect(screen.rows()).toEqual(['? AZ-104 study +', 'Portfolio app', 'Writing'])
    expect(screen.focus).toEqual({ to: 'keep' })

    screen.dispatch({ type: 'confirm_delete' })
    await settle(a, b)
    expect(screen.rows()).toEqual(['Portfolio app', 'Writing'])
    expect(screen.focus).toEqual({ to: 'pencil', tagId: PORTFOLIO.id })
    // The tab running the timer heard the notice, read the tags again and dropped the chosen tag.
    expect(a.timer.getSnapshot()).toMatchObject({ state: { tagId: null }, view: { status: 'running' } })
    expect(pillOf(a)).toBe('Add a tag')

    clock.now += 20 * MINUTE
    a.timer.tick()
    await settle(a, b)
    expect(a.timer.getSnapshot().records.at(-1)).toMatchObject({ tagId: null, outcome: 'completed' })
    expect(await stored('sessions')).toEqual([expect.objectContaining({ tagId: null, focusedSeconds: 25 * 60 })])
  })

  it('a paused session counts too', async () => {
    const { a, b } = await twoTabs()
    expect(a.timer.setTag(AZ_104.id)).toBeNull()
    a.timer.act('start')
    clock.now += 2 * MINUTE
    a.timer.act('pause')
    await settle(a, b)
    const screen = new TagsScreen(b)
    screen.dispatch({ type: 'ask_delete', tagId: AZ_104.id })
    await settle(a, b)
    expect(screen.rows()[0]).toBe('? AZ-104 study +')
  })

  it('with a ready timer or during a break, the sentence is left out: deleting just turns the pill back to "Add a tag"', async () => {
    const { a, b } = await twoTabs()
    expect(a.timer.setTag(AZ_104.id)).toBeNull()
    await settle(a, b)
    const screen = new TagsScreen(b)
    screen.dispatch({ type: 'ask_delete', tagId: AZ_104.id })
    await settle(a, b)
    expect(screen.rows()[0]).toBe('? AZ-104 study')
    screen.dispatch({ type: 'keep' })

    a.timer.act('start')
    clock.now += 25 * MINUTE
    a.timer.tick()
    await settle(a, b)
    expect(a.timer.getSnapshot().view.mode).toBe('short_break')
    screen.dispatch({ type: 'ask_delete', tagId: AZ_104.id })
    await settle(a, b)
    expect(screen.rows()[0]).toBe('? AZ-104 study')
    a.timer.act('start')
    await settle(a, b)
    screen.dispatch({ type: 'ask_delete', tagId: AZ_104.id })
    await settle(a, b)
    expect(screen.rows()[0]).toBe('? AZ-104 study')

    screen.dispatch({ type: 'confirm_delete' })
    await settle(a, b)
    expect(pillOf(a)).toBe('Add a tag')
  })

  it('a record that can’t be read leaves the sentence out', async () => {
    await writeTags([AZ_104, WRITING])
    const a = tabNamed('a')
    await settle(a)
    const b = tabNamed('b', {
      open: async (events) => ({
        ...(await openLogbook({ ...events, now: () => clock.now })),
        readTimer: async () => {
          throw new DOMException('The read failed.', 'UnknownError')
        },
      }),
    })
    await settle(a, b)
    expect(a.timer.setTag(AZ_104.id)).toBeNull()
    a.timer.act('start')
    await settle(a, b)
    const screen = new TagsScreen(b)
    screen.dispatch({ type: 'ask_delete', tagId: AZ_104.id })
    await settle(a, b)
    expect(screen.rows()[0]).toBe('? AZ-104 study')
  })

  it('a record that fails a check leaves the sentence out, though it holds a running session with the tag', async () => {
    const { a, b } = await twoTabs()
    expect(a.timer.setTag(AZ_104.id)).toBeNull()
    a.timer.act('start')
    await settle(a, b)
    const [record] = await (async () => {
      const db = await openDB(DB_NAME)
      try {
        return [await db.get('timer', TIMER_KEY)]
      } finally {
        db.close()
      }
    })()
    expect(record).toMatchObject({ state: { tagId: AZ_104.id, timer: { mode: 'focus', countdown: { status: 'running' } } } })
    await putTimerRecord({ ...record, state: { ...record.state, preset: { ...record.state.preset, focusMinutes: 500 } } })

    const screen = new TagsScreen(b)
    screen.dispatch({ type: 'ask_delete', tagId: AZ_104.id })
    await settle(a, b)
    expect(screen.rows()[0]).toBe('? AZ-104 study')
  })

  it('the tab running the timer decides from its own timer, without reading the record', async () => {
    const { a, b } = await twoTabs()
    expect(a.timer.setTag(AZ_104.id)).toBeNull()
    a.timer.act('start')
    await settle(a, b)
    const read = vi.spyOn(a.log, 'readSessionTag')
    const screen = new TagsScreen(a)
    screen.dispatch({ type: 'ask_delete', tagId: AZ_104.id })
    expect(screen.rows()[0]).toBe('? AZ-104 study +')
    expect(screen.focus).toEqual({ to: 'keep' })
    expect(read).not.toHaveBeenCalled()

    screen.dispatch({ type: 'confirm_delete' })
    await settle(a, b)
    expect(a.timer.getSnapshot()).toMatchObject({ state: { tagId: null }, view: { status: 'running' } })
  })
})

describe('changes from another tab show without a reload (D-81, D-103)', () => {
  it('a rename in one tab updates the other tab’s page; each change sends the "tags changed" notice', async () => {
    const { a, b } = await twoTabs()
    const inA = new TagsScreen(a)
    const inB = new TagsScreen(b)
    inA.dispatch({ type: 'rename', tagId: WRITING.id })
    inA.dispatch({ type: 'rename_text', text: 'Essays' })
    inA.dispatch({ type: 'save' })
    await settle(a, b)
    expect(inB.rows()).toEqual(['AZ-104 study', 'Essays', 'Portfolio app'])

    inB.dispatch({ type: 'new_text', text: 'French' })
    inB.dispatch({ type: 'add' })
    await settle(a, b)
    expect(inA.rows()).toEqual(['AZ-104 study', 'Essays', 'French', 'Portfolio app'])
  })

  it('a delete in another tab closes this tab’s edit of that row with no change; focus moves on only if it was in that row', async () => {
    const { a, b } = await twoTabs()
    const inA = new TagsScreen(a)
    const inB = new TagsScreen(b)
    inB.dispatch({ type: 'rename', tagId: PORTFOLIO.id })
    inB.dispatch({ type: 'rename_text', text: 'Typed in B' })

    inA.dispatch({ type: 'ask_delete', tagId: PORTFOLIO.id })
    inA.dispatch({ type: 'confirm_delete' })
    await settle(a, b)
    expect(inB.rows()).toEqual(['AZ-104 study', 'Writing'])
    expect(inB.page.row).toBeNull()
    expect(inB.focus).toEqual({ to: 'pencil', tagId: WRITING.id })
    expect(inB.onlyIfFocusIn).toBe(PORTFOLIO.id)
    expect(inB.spoken).toEqual([])
    expect(await stored('tags')).not.toContainEqual(expect.objectContaining({ name: 'Typed in B' }))
  })
})

describe('the read-only view of a tab that went out of date (D-106, D-110)', () => {
  it('shows the last list read with no field and no buttons, and nothing in it changes a tag', async () => {
    await writeTags([AZ_104, WRITING])
    let events: OpenEvents | undefined
    let storage: LogbookStorage | undefined
    const tab = await openedTab({
      clock,
      open: async (opened) => {
        events = opened
        storage = await openLogbook({ ...opened, now: () => clock.now })
        return storage
      },
    })
    const screen = new TagsScreen(tab)
    screen.dispatch({ type: 'rename', tagId: WRITING.id })
    // indexedDB.open('logbook', 5) in another tab.
    storage?.close()
    events?.onClosed('newer_version')

    expect(tab.log.getSnapshot()).toMatchObject({ status: 'stepped_aside', tags: null, lastReadTags: [AZ_104, WRITING] })
    expect(screen.page.row).toBeNull()
    expect(screen.view()).toMatchObject({ readOnly: true, newTag: null, count: '2 of 30 tags' })
    expect(screen.view().rows.map((row) => (row.kind === 'plain' ? [row.name, row.actions] : row.kind))).toEqual([
      ['AZ-104 study', false],
      ['Writing', false],
    ])
    for (const event of [
      { type: 'new_text', text: 'Spanish' },
      { type: 'add' },
      { type: 'rename', tagId: AZ_104.id },
      { type: 'ask_delete', tagId: AZ_104.id },
      { type: 'confirm_delete' },
    ] as const) {
      screen.dispatch(event)
    }
    await settle(tab)
    expect(screen.page.row).toBeNull()
    expect(await stored('tags')).toEqual(expect.arrayContaining([AZ_104, WRITING]))
    expect(await stored('tags')).toHaveLength(2)
  })
})
