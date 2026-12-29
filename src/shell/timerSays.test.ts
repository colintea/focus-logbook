import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { openLogbook } from '../storage/db.ts'
import { MINUTE, openTab, sessionOn, type Tab, toronto } from '../testing/logHarness.ts'
import { followMessages } from '../testing/messages.ts'
import { ADDED_AT, DEEP_WORK_LENGTHS } from '../testing/presets.ts'
import { mainWindow, Region } from '../testing/regions.ts'
import { type RowTab, RowTabs } from '../testing/rowTabs.ts'
import { AZ_104, WRITING } from '../testing/tags.ts'
import { troubledStorage, type TroubledStorage } from '../testing/troubledStorage.ts'
import { NOTES_WORDS } from '../timer/notesPaper.ts'
import { PRESETS_CLOSED, presetsStep, runPresetsCommands } from '../timer/presetList.ts'
import { runTagChoice } from '../timer/tagPicker.ts'
import type { SessionRecord } from '../timer/session.ts'
import type { ShownPage } from './pages.ts'
import { saidAtStart, saidStep } from './timerSays.ts'
import { type CameBack, runUndo, spokenUndo } from './undo.ts'

// Spec 6.8 and 14, "What is read out" (D-190): slice R12's S1 to S5, on the
// real stores, counting all that each region says. That there is one region for
// the timer, on every page, is in App.test.tsx, and what the browser really
// puts in it in a browser.

const TODAY = '2026-12-10'
const PAGES: readonly ShownPage['kind'][] = ['today', 'history', 'tag', 'settings', 'nothing_here']
const WROTE: SessionRecord = { ...sessionOn('6a9d2f4e-6a1c-4c3e-9f57-2d8e1a7b3c41', TODAY), taskName: 'Write', tagId: WRITING.id }
const NOTHING = { timer: [], trouble: [] }

let tabs: RowTabs

beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory()
  const storage = await openLogbook({ now: () => ADDED_AT })
  for (const tag of [AZ_104, WRITING]) {
    await storage.changeTags(() => ({ tag, step: null }))
  }
  await storage.saveSessions([WROTE])
  storage.close()
  tabs = new RowTabs({ now: toronto(TODAY, '13:00') })
})

/** Lets a tab's saves and reads run until things are quiet. */
async function settled({ log }: Tab): Promise<void> {
  for (let round = 0; round < 8; round++) {
    await new Promise((resolve) => setImmediate(resolve))
    await log.settled()
  }
}

describe('each thing is said once, on whichever page it happens (S1, S2)', () => {
  it.each(PAGES)('on %s', async (page) => {
    const one = await tabs.open()
    const { timer } = one.tab
    const main = mainWindow(one.tab, page)
    const said = async (act: () => void): Promise<string[]> => {
      act()
      await settled(one.tab)
      main.waited()
      const { timer: words, trouble } = main.heard()
      expect(trouble).toEqual([])
      return words
    }
    expect(await said(() => timer.act('start'))).toEqual(['Focus started.'])
    expect(await said(() => timer.act('pause'))).toEqual(['Focus paused.'])
    expect(await said(() => timer.act('resume'))).toEqual(['Focus resumed.'])
    expect(await said(() => tabs.passes(MINUTE))).toEqual([])
    // Too short to count: the message at the bottom has its own words for that.
    expect(await said(() => timer.stopWithUndo())).toEqual(['Focus session stopped. Ready to focus.'])
    timer.act('start')
    main.heard()
    expect(await said(() => tabs.passes(25 * MINUTE))).toEqual(['Focus session complete. Short break ready to start.'])
    expect(await said(() => timer.act('start'))).toEqual(['Short break started.'])
    expect(await said(() => tabs.passes(5 * MINUTE))).toEqual(['Short break complete. Ready to focus.'])
    timer.act('start')
    tabs.passes(16 * MINUTE)
    main.heard()
    expect(await said(() => timer.act('stop'))).toEqual(['Focus session stopped. Short break ready to start.'])
    expect(await said(() => timer.act('skip'))).toEqual(['Short break skipped. Ready to focus.'])
    expect(await said(() => void runTagChoice(timer, { type: 'choose', tagId: AZ_104.id, announcement: 'AZ-104 study chosen' }))).toEqual(['AZ-104 study chosen'])
    // The same words again are read again.
    expect(await said(() => void runTagChoice(timer, { type: 'choose', tagId: AZ_104.id, announcement: 'AZ-104 study chosen' }))).toEqual(['AZ-104 study chosen'])
    expect(await said(() => timer.announce(NOTES_WORDS.closed))).toEqual(['Notes closed'])
  })

  it.each(['history', 'tag'] as const)('Start a session and Work on this again on %s: the tag, and nothing more once Today opens', async (page) => {
    const one = await tabs.open()
    const main = mainWindow(one.tab, page)
    expect(one.tab.timer.startWithTag(WRITING.id)).toBe(true)
    main.goTo('today')
    await settled(one.tab)
    expect(main.heard()).toEqual({ timer: ['Writing chosen'], trouble: [] })
    // Also when it is there already.
    main.goTo(page)
    one.tab.timer.startWithTag(WRITING.id)
    main.goTo('today')
    expect(main.heard()).toEqual({ timer: ['Writing chosen'], trouble: [] })

    one.tab.timer.setTag(AZ_104.id)
    main.goTo(page)
    expect(await one.rows.workOnAgain(WROTE.id)).toBe(true)
    main.goTo('today')
    await settled(one.tab)
    expect(main.heard()).toEqual({ timer: ['Writing chosen'], trouble: [] })
    // The card has that tag now, so there is nothing to say.
    main.goTo(page)
    expect(await one.rows.workOnAgain(WROTE.id)).toBe(true)
    main.goTo('today')
    expect(main.heard()).toEqual(NOTHING)
  })

  it('E on another page: nothing, since focus goes into the list; a preset picked there is said once (F8, F9)', async () => {
    const one = await tabs.open()
    const main = mainWindow(one.tab, 'history')
    main.goTo('today')
    const context = () => ({ state: one.tab.timer.getSnapshot().state, unread: false })
    const open = presetsStep(PRESETS_CLOSED, { type: 'toggle' }, context())
    runPresetsCommands(one.tab.timer, open.commands)
    expect(main.heard()).toEqual(NOTHING)
    runPresetsCommands(one.tab.timer, presetsStep(open.presets, { type: 'pick', presetId: context().state.presetId }, context()).commands)
    for (const page of PAGES) {
      main.goTo(page)
    }
    expect(main.heard()).toEqual({ timer: ['Pomodoro selected'], trouble: [] })
  })

  it('going from page to page says nothing, and another tab taking the timer empties the region', async () => {
    const [one, two] = [await tabs.open(), await tabs.open()]
    const main = mainWindow(one.tab)
    one.tab.timer.act('start')
    await tabs.settle()
    expect(main.heard().timer).toEqual(['Focus started.'])
    for (const page of PAGES) {
      main.goTo(page)
    }
    await tabs.useHere(two)
    expect(main.heard()).toEqual(NOTHING)
    // The shell's own words still are: "Undone", for a finished session, say.
    main.say('Undone')
    expect(main.heard().timer).toEqual(['Undone'])
  })
})

describe('"Undone" (S3, S5)', () => {
  /** A tab with its main window and a pop-out, and Undo in each of them, as both wire it. */
  async function windows(page: ShownPage['kind'] = 'today') {
    const one = await tabs.open()
    const { timer } = one.tab
    const messages = followMessages(one)
    const main = mainWindow(one.tab, page)
    const popOut = new Region()
    let [count, lastDone]: [number, CameBack | undefined] = [0, undefined]
    const undo = async (where: 'main' | 'popout'): Promise<CameBack | undefined> => {
      lastDone = undefined
      runUndo({ timer, rows: one.rows, tags: one.tags, latest: messages.now, onEvent: messages.send }, (cameBack) => {
        lastDone = cameBack
        const words = spokenUndo(cameBack)
        if (words !== null && where === 'main') {
          main.say(words)
        } else if (words !== null) {
          popOut.show(words, ++count)
        }
      })
      await settled(one.tab)
      return lastDone
    }
    return { one, timer, messages, main, popOut, undo }
  }
  type Windows = Awaited<ReturnType<typeof windows>>

  /** Each kind of thing Undo brings back: what it takes to have it, and what comes back. */
  const KINDS: readonly (readonly [string, (all: Windows) => Promise<unknown>, (one: RowTab) => CameBack])[] = [
    [
      'a stopped session',
      async ({ timer }) => {
        if (timer.getSnapshot().view.status === 'idle') {
          timer.act('start')
          tabs.passes(5 * MINUTE)
        }
        timer.stopWithUndo() // Or the one that came back.
      },
      () => 'session',
    ],
    [
      'a preset',
      async ({ timer }) => {
        timer.addPreset({ name: `Preset ${timer.getSnapshot().state.presets.length}`, ...DEEP_WORK_LENGTHS })
        timer.deletePreset(timer.getSnapshot().state.presetId)
      },
      () => 'preset',
    ],
    ['a finished session', ({ one }) => one.rows.remove(WROTE.id), () => ({ session: WROTE.id })],
    ['a session that moved away from a tag’s page', ({ one }) => one.rows.setTag(WROTE.id, AZ_104.id, WRITING.id), () => ({ session: WROTE.id })],
    ['a tag', ({ one }) => one.tags.remove(WRITING.id), () => ({ tag: WRITING.id })],
  ]

  it.each(KINDS)('%s: once, in the window where Undo was used, on every page', async (_what, before, cameBack) => {
    for (const where of ['main', 'popout'] as const) {
      const all = await windows()
      for (const page of PAGES) {
        all.main.goTo(page)
        await before(all)
        await settled(all.one.tab)
        all.main.heard()
        expect(await all.undo(where), page).toEqual(cameBack(all.one))
        expect([all.main.heard().timer, all.popOut.heard()], `${where} on ${page}`).toEqual(where === 'main' ? [['Undone'], []] : [[], ['Undone']])
      }
      tabs.close(all.one)
    }
  })

  it('not when nothing came back: a session has started since the stop', async () => {
    const all = await windows()
    all.timer.act('start')
    tabs.passes(5 * MINUTE)
    all.timer.stopWithUndo()
    all.timer.act('start')
    all.main.heard()
    expect(await all.undo('main')).toBeNull()
    expect(await all.undo('popout')).toBeNull()
    expect([all.main.heard().timer, all.popOut.heard()]).toEqual([[], []])
  })

  it.each([
    ['a finished session', async ({ one }: Windows) => one.rows.remove(WROTE.id)],
    ['a tag', async ({ one }: Windows) => one.tags.remove(WRITING.id)],
  ])('%s: only once it is saved, and not when it can’t be', async (_what, remove) => {
    const all = await windows('history')
    await remove(all)
    await settled(all.one.tab)
    all.main.heard()
    all.one.storage.trouble.savesFail = true
    expect(await all.undo('main')).toBeUndefined()
    expect(all.main.heard().timer).toEqual([])
    all.one.storage.trouble.savesFail = false
    expect(await all.undo('main')).not.toBeUndefined()
    expect(all.main.heard().timer).toEqual(['Undone'])
  })
})

describe('an hour on pause (S4)', () => {
  const LINE = 'Your session ended after an hour on pause. 20 minutes are saved.'
  const OWN = 'Focus session ended after 60 minutes paused. Ready to focus.'

  /** One tab whose storage can fail, watched from before its timer is read. */
  function open(clock: { now: number }, page: ShownPage['kind'], storage: TroubledStorage = troubledStorage(clock)) {
    const tab = openTab({ clock, open: storage.open })
    return { tab, storage, main: mainWindow(tab, page) }
  }
  function pauseAfter({ timer, clock }: Tab, minutes: number): void {
    timer.act('start')
    clock.now += minutes * MINUTE
    timer.act('pause')
  }

  describe.each([
    ['today', { timer: [], trouble: [LINE] }],
    ['history', { timer: [OWN], trouble: [] }],
    ['tag', { timer: [OWN], trouble: [] }],
    ['settings', { timer: [OWN], trouble: [] }],
    ['nothing_here', { timer: [OWN], trouble: [] }],
  ] as const)('on %s, once', (page, expected) => {
    it('while the app is open', async () => {
      const { tab, main } = open({ now: toronto(TODAY, '13:00') }, page)
      await settled(tab)
      pauseAfter(tab, 20)
      await settled(tab)
      main.heard()
      tab.clock.now += 61 * MINUTE
      tab.timer.tick()
      expect(main.heard()).toEqual(NOTHING) // It waits for the line.
      await settled(tab)
      main.waited()
      expect(main.heard()).toEqual(expected)
    })

    it('on opening it', async () => {
      const clock = { now: toronto(TODAY, '13:00') }
      const first = open(clock, page)
      await settled(first.tab)
      pauseAfter(first.tab, 20)
      await settled(first.tab)
      first.storage.close('closed_by_browser')
      clock.now += 61 * MINUTE
      const { tab, main } = open(clock, page)
      await settled(tab)
      main.waited()
      expect(main.heard()).toEqual(expected)
    })
  })

  it('under 15 minutes: the line says that it isn’t saved', async () => {
    const { tab, main } = open({ now: toronto(TODAY, '13:00') }, 'today')
    await settled(tab)
    pauseAfter(tab, 10)
    main.heard()
    tab.clock.now += 61 * MINUTE
    tab.timer.tick()
    await settled(tab)
    main.waited()
    expect(main.heard()).toEqual({ timer: [], trouble: ["Your session ended after an hour on pause. It was under 15 minutes, so it isn't saved."] })
  })

  it('when another line takes its place, the timer speaks too', async () => {
    const { tab, main, storage } = open({ now: toronto(TODAY, '13:00') }, 'today')
    await settled(tab)
    pauseAfter(tab, 20)
    await settled(tab)
    main.heard()
    storage.trouble.savesFail = true
    tab.clock.now += 61 * MINUTE
    tab.timer.tick()
    await settled(tab)
    main.waited()
    expect(main.heard()).toEqual({ timer: [OWN], trouble: ["Your last session isn't saved yet. Keep this tab open."] })
  })

  it('a break has no line, so the timer speaks at once; and what comes in between takes the place of the words that wait', async () => {
    const { tab, main } = open({ now: toronto(TODAY, '13:00') }, 'history')
    await settled(tab)
    tab.timer.act('start')
    tab.clock.now += 25 * MINUTE
    tab.timer.tick()
    pauseAfter(tab, 2)
    main.heard()
    tab.clock.now += 61 * MINUTE
    tab.timer.tick()
    expect(main.heard().timer).toEqual(['Short break ended after 60 minutes paused. Ready to focus.'])

    pauseAfter(tab, 20)
    main.heard()
    tab.clock.now += 61 * MINUTE
    tab.timer.tick()
    main.say('Distraction-free on') // The shell's words don't.
    expect(main.heard().timer).toEqual(['Distraction-free on'])
    tab.timer.act('start')
    main.waited()
    expect(main.heard().timer).toEqual(['Focus started.'])
  })
})

describe('the region itself', () => {
  it('starts with what the timer last said, which isn’t read out, and with nothing in a tab without it', () => {
    expect(saidAtStart({ announcement: 'Focus started.', loaded: true })).toEqual({ text: 'Focus started.', count: 0, waits: null })
    expect(saidAtStart({ announcement: 'Focus started.', loaded: false }).text).toBe('')
  })

  it('stays the same object when nothing changes', () => {
    const said = saidAtStart({ announcement: '', loaded: true })
    expect(saidStep(said, { type: 'line_shows' })).toBe(said)
    expect(saidStep(said, { type: 'time_up' })).toBe(said)
  })
})
