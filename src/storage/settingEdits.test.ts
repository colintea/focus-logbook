import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Clock, MINUTE, timerOn, toronto } from '../testing/logHarness.ts'
import { canUndoNow, followMessages } from '../testing/messages.ts'
import { type RowTab, RowTabs } from '../testing/rowTabs.ts'
import { heard } from '../testing/statusRegion.ts'
import { troubledStorage } from '../testing/troubledStorage.ts'
import { settingsLine } from '../shell/troubleLine.ts'
import { SETTINGS_LINE_WORDS, SETTINGS_WORDS, settingsInEffect } from '../timer/settings.ts'
import { chimeToggleStep } from '../timer/popOut.ts'
import { runSettingsPageCommand, SETTINGS_PAGE_AT_REST, switchView } from '../timer/settingsPage.ts'
import { createSessionLog, timerPagePhase, TRY_SHOWN_MS } from './sessionLog.ts'

// Spec 6.7 and 14, Settings (D-185, D-187): a switch never shows something
// that isn't true. The numbers (C1 to C4, L2 and L5) are slice R9's checks.
// Which line each state has is in src/shell/troubleLine.test.ts.

let clock: Clock
let tabs: RowTabs

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
  clock = { now: toronto('2026-12-10', '09:00') }
  tabs = new RowTabs(clock)
  // A read or save that fails is told in the console, without the data (spec 9).
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

const inEffect = ({ tab }: RowTab) => settingsInEffect(tab.log.getSnapshot())

/** The words of the line on Settings, long after the app started, or null for none. */
function lineOf({ tab }: Pick<RowTab, 'tab'>): string | null {
  const log = tab.log.getSnapshot()
  return settingsLine(log, timerPagePhase(log, tab.timer.getSnapshot().loaded), true)?.text ?? null
}

/** A switch as Settings draws it. */
const switchOf = (one: RowTab, name: 'chime' | 'keyboardShortcuts') => switchView(name, inEffect(one), one.settings.getSnapshot().saving, lineOf(one) !== null)

const CANT_READ = SETTINGS_LINE_WORDS.cantRead

describe('a change that is saved', () => {
  it('flips the switch at once, before it is saved, and stays; it survives a reload', async () => {
    const one = await tabs.open()
    const letGo = one.storage.hold('setting_save')
    const saving = one.settings.toggle('chime')
    expect(switchOf(one, 'chime')).toMatchObject({ checked: false, still: false })
    expect(switchOf(one, 'keyboardShortcuts').checked).toBe(true)
    // Not in effect yet: the chime follows what is saved.
    expect(inEffect(one).chime).toBe(true)
    letGo()
    await saving
    expect(one.settings.getSnapshot()).toEqual({ saving: {}, news: null })
    expect(inEffect(one)).toEqual({ chime: false, keyboardShortcuts: true })
    tabs.close(one)
    expect(inEffect(await tabs.open())).toEqual({ chime: false, keyboardShortcuts: true })
  })

  it('a second press on it meanwhile does nothing; the other switch works', async () => {
    const one = await tabs.open()
    const letGo = one.storage.hold('setting_save')
    const all = [one.settings.toggle('chime'), one.settings.toggle('chime'), one.settings.toggle('keyboardShortcuts')]
    letGo()
    await Promise.all(all)
    expect(inEffect(one)).toEqual({ chime: false, keyboardShortcuts: false })
    await one.settings.toggle('chime')
    expect(inEffect(one).chime).toBe(true)
  })

  it('shows in another tab without a reload, both ways, also while its Settings is open', async () => {
    const [one, two] = [await tabs.open(), await tabs.open()]
    const shown: boolean[] = []
    two.tab.log.subscribe(() => shown.push(switchOf(two, 'keyboardShortcuts').checked))
    await one.settings.toggle('keyboardShortcuts')
    await tabs.settle()
    expect(shown.at(-1)).toBe(false)
    await two.settings.toggle('keyboardShortcuts')
    await tabs.settle()
    expect(switchOf(one, 'keyboardShortcuts')).toMatchObject({ checked: true, still: false })
  })
})

describe('a value that was saved but can’t be read back counts as read (C1)', () => {
  it.each([
    ['the read fails', { settingReadsFail: true }],
    ['the database closes right after the save', { closesAfterSettingSave: true }],
  ])('%s: the switch keeps it, what follows it does too, and the line shows', async (_name, trouble) => {
    const one = await tabs.open()
    const seen: boolean[] = []
    one.tab.log.subscribe(() => seen.push(inEffect(one).keyboardShortcuts))
    Object.assign(one.storage.trouble, trouble)
    await one.settings.toggle('keyboardShortcuts')
    await tabs.settle()
    // What the keys go by (settingsInEffect), and never the old value again once it was the new one.
    expect(inEffect(one)).toEqual({ chime: true, keyboardShortcuts: false })
    expect(seen.lastIndexOf(true)).toBeLessThan(seen.indexOf(false))
    expect(one.tab.log.getSnapshot()).toMatchObject({ settings: null, lastReadSettings: { chime: true, keyboardShortcuts: false } })
    expect(lineOf(one)).toBe(CANT_READ)
    expect(switchOf(one, 'keyboardShortcuts')).toMatchObject({ checked: false, still: true })
    // It was saved, so there is nothing to say at the bottom.
    expect(one.settings.getSnapshot().news).toBeNull()
  })

  it('two in a row, the second while the first can’t be read back, keep both', async () => {
    const one = await tabs.open()
    const letGo = one.storage.hold('setting_save')
    one.storage.trouble.settingReadsFail = true
    const both = [one.settings.toggle('chime'), one.settings.toggle('keyboardShortcuts')]
    letGo()
    await Promise.all(both)
    expect(inEffect(one)).toEqual({ chime: false, keyboardShortcuts: false })
    expect(lineOf(one)).toBe(CANT_READ)
  })

  it('once they can be read again the switch is a switch, with the saved value', async () => {
    const one = await tabs.open()
    one.storage.trouble.settingReadsFail = true
    await one.settings.toggle('chime')
    one.storage.trouble.settingReadsFail = false
    await one.tab.log.tryAgain()
    expect(switchOf(one, 'chime')).toMatchObject({ checked: false, still: false })
  })
})

describe('a change that can’t be saved (C2)', () => {
  const FAILED = "Couldn't save that. Try again."

  it('goes back, with the message at the bottom, read out again the second time', async () => {
    const one = await tabs.open({ settingSavesFail: true })
    const messages = followMessages(one)
    await one.settings.toggle('chime')
    expect(switchOf(one, 'chime')).toMatchObject({ checked: true, still: false })
    expect(inEffect(one).chime).toBe(true)
    expect(messages.now()).toMatchObject({ shown: true, kind: 'save_failed' })
    expect(messages.text()).toBe(FAILED)
    const first = messages.now()
    await one.settings.toggle('chime')
    const second = messages.now()
    expect(second.count).toBe(first.count + 1)
    expect(heard([first, second].map(({ count }) => ({ text: FAILED, count })))).toEqual([FAILED, FAILED])
  })

  it('says so as well when nothing looks at the switches any more: no page has to listen', async () => {
    const one = await tabs.open()
    const leave = one.settings.subscribe(() => undefined)
    const messages = followMessages(one)
    const letGo = one.storage.hold('setting_save')
    one.storage.trouble.settingSavesFail = true
    const saving = one.settings.toggle('keyboardShortcuts')
    leave() // To another page.
    letGo()
    await saving
    expect(messages.text()).toBe(FAILED)
    expect(inEffect(one).keyboardShortcuts).toBe(true)
  })

  it('a database that closes during the save: it wasn’t saved, so it goes back, with the line', async () => {
    const one = await tabs.open()
    const messages = followMessages(one)
    const letGo = one.storage.hold('setting_save')
    one.storage.trouble.settingSavesFail = true
    const saving = one.settings.toggle('chime')
    one.storage.close('closed_by_browser')
    letGo()
    await saving
    expect(switchOf(one, 'chime')).toMatchObject({ checked: true, still: true })
    expect(messages.text()).toBe(FAILED)
  })

  it('does nothing at all while the settings can’t be read', async () => {
    const one = await tabs.open({ settingReadsFail: true })
    await one.settings.toggle('chime')
    expect(one.settings.getSnapshot()).toEqual({ saving: {}, news: null })
    one.storage.trouble.settingReadsFail = false
    await one.tab.log.tryAgain()
    expect(inEffect(one).chime).toBe(true)
  })
})

describe('the old pop-out’s Chime, until slice R11 (C3)', () => {
  it('a save that fails says so there, in its own words, and nothing at the bottom', async () => {
    const one = await tabs.open({ settingSavesFail: true })
    const messages = followMessages(one)
    const log = () => one.tab.log.getSnapshot()
    let { page, command } = chimeToggleStep(SETTINGS_PAGE_AT_REST, { type: 'toggle' }, log())
    await new Promise<void>((resolve) => {
      if (command === null) {
        throw new Error('Nothing to save.')
      }
      runSettingsPageCommand(one.tab.log.changeSetting, command, (event) => {
        if (event.type === 'saved') {
          page = chimeToggleStep(page, { type: 'saved', result: event.result }, log()).page
        }
        resolve()
      })
    })
    expect(page).toMatchObject({ saving: {}, problems: { chime: SETTINGS_WORDS.saveFailed } })
    expect(messages.now().shown).toBe(false)
    expect(one.settings.getSnapshot().news).toBeNull()
  })
})

describe('an Undo that waits (C4)', () => {
  it('goes on when a setting is changed', async () => {
    const one = await tabs.open()
    const messages = followMessages(one)
    one.tab.timer.act('start')
    tabs.passes(2 * MINUTE)
    one.tab.timer.stopWithUndo()
    await tabs.settle()
    expect(canUndoNow(messages)).toBe(true)
    const before = messages.now()
    await one.settings.toggle('chime')
    await one.settings.toggle('keyboardShortcuts')
    await tabs.settle()
    expect(messages.now()).toEqual(before)
    expect(canUndoNow(messages)).toBe(true)
  })
})

// --- Try again -----------------------------------------------------------------

/** A tab whose half second of Try again is over only when the test says so. */
async function tabWithSlowTry() {
  const storage = troubledStorage(clock)
  const timer = timerOn(clock)
  const waiting: { readonly ms: number; readonly run: () => void }[] = []
  const log = createSessionLog({ timer, open: storage.open, storageManager: undefined, now: () => clock.now, after: (ms, run) => waiting.push({ ms, run }) })
  log.start()
  await log.settled()
  const tab = { clock, timer, log, stop: () => undefined }
  return {
    log,
    timer,
    storage,
    line: () => lineOf({ tab }),
    /** Lets the storage work of a Try again run out, but not its half second. */
    work: async () => {
      for (let round = 0; round < 5; round++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    },
    halfASecondPasses: () => {
      expect(waiting.map(({ ms }) => ms)).toEqual([TRY_SHOWN_MS])
      for (const { run } of waiting.splice(0)) {
        run()
      }
    },
  }
}

describe('Try again (L2, L5)', () => {
  it('pressed while the settings can’t be read: "Loading your settings" for half a second, also when they are back sooner', async () => {
    const tab = await tabWithSlowTry()
    tab.storage.trouble.settingReadsFail = true
    await tab.log.changeSetting('chime', false)
    expect(tab.line()).toBe(CANT_READ)
    tab.storage.trouble.settingReadsFail = false
    const trying = tab.log.tryAgain()
    expect(TRY_SHOWN_MS).toBe(500)
    expect(tab.line()).toBe(SETTINGS_LINE_WORDS.loading)
    await tab.work()
    // Read, and still the line, and so the outlines.
    expect(tab.log.getSnapshot()).toMatchObject({ settings: { chime: false }, tryingSettings: true })
    expect(tab.line()).toBe(SETTINGS_LINE_WORDS.loading)
    tab.halfASecondPasses()
    await trying
    expect(tab.log.getSnapshot()).toMatchObject({ trying: null, tryingSettings: false })
    expect(tab.line()).toBeNull()
  })

  it('the same while it is saving something too', async () => {
    const tab = await tabWithSlowTry()
    tab.storage.close('closed_by_browser')
    tab.timer.act('start')
    await tab.work()
    const trying = tab.log.tryAgain()
    expect(tab.log.getSnapshot().trying).toBe('saving')
    expect(tab.line()).toBe(SETTINGS_LINE_WORDS.loading)
    await tab.work()
    expect(tab.log.getSnapshot()).toMatchObject({ settings: { chime: true }, trying: 'saving' })
    expect(tab.line()).toBe(SETTINGS_LINE_WORDS.loading)
    tab.halfASecondPasses()
    await trying
    expect(tab.line()).toBeNull()
  })

  it('one that doesn’t help ends with the line it began with', async () => {
    const tab = await tabWithSlowTry()
    tab.storage.trouble.settingReadsFail = true
    await tab.log.changeSetting('chime', false)
    const trying = tab.log.tryAgain()
    await tab.work()
    tab.halfASecondPasses()
    await trying
    expect(tab.line()).toBe(CANT_READ)
  })

  it('while only the sessions can’t be read, or nothing is saved, there is no line and a switch works (L2)', async () => {
    const one = await tabs.open({ sessionReadsFail: true, savesFail: true })
    one.tab.timer.act('start')
    await tabs.settle()
    expect(one.tab.log.getSnapshot()).toMatchObject({ sessions: null, saveFailed: true })
    expect(lineOf(one)).toBeNull()
    await one.settings.toggle('chime')
    expect(switchOf(one, 'chime')).toMatchObject({ checked: false, still: false })
  })

  it('pressed on Today while the settings are fine: Settings has no line (L2)', async () => {
    const tab = await tabWithSlowTry()
    tab.storage.trouble.savesFail = true
    tab.timer.act('start')
    await tab.work()
    expect(tab.log.getSnapshot()).toMatchObject({ saveFailed: true, settings: { chime: true } })
    expect(tab.line()).toBeNull()
    const trying = tab.log.tryAgain()
    expect(tab.log.getSnapshot()).toMatchObject({ trying: 'saving', tryingSettings: false })
    expect(tab.line()).toBeNull()
    await tab.work()
    expect(tab.line()).toBeNull()
    tab.halfASecondPasses()
    await trying
    expect(tab.line()).toBeNull()
  })
})
