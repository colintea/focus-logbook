import { describe, expect, it } from 'vitest'
import type { TimerPagePhase } from '../storage/sessionLog.ts'
import { sessionOn } from '../testing/sessions.ts'
import type { TabRole } from '../tabs/tabCoordinator.ts'
import { DEFAULT_SETTINGS } from '../timer/settings.ts'
import type { ShownPage } from './pages.ts'
import { ACTION_WORDS, asksBeforeClosing, LOADING_LINE_AFTER_MS, NOTHING_SLOW, pauseEndText, type SettingsLineLog, settingsLine, settingsWait, shownLine, type SlowLoading, type TroubleLine, troubleLine, type TroubleLog } from './troubleLine.ts'

// Spec 6.10 and 14, "Trouble lines" (D-162, D-170, D-176): which line shows,
// where, and with which button. The numbers (W1 to W6, W9, S9 and H4) are
// slice R4's checks. When each state comes and goes is in
// src/storage/tryAgain.test.ts.

/** The tab with the timer, with everything saved and read. */
const FINE: TroubleLog = {
  status: 'ready',
  tab: 'in_charge',
  sessions: [sessionOn('2026-12-08')],
  sessionsPending: false,
  unsaved: null,
  saveFailed: false,
  restoreFailed: false,
  pauseEnd: null,
  unsavedHere: false,
  trying: null,
}
const SLOW: SlowLoading = { timer: true, sessions: true, tags: true }
const PAGES = ['today', 'history', 'tag'] as const
type LinePage = (typeof PAGES)[number]

interface Case {
  readonly log: Partial<TroubleLog>
  readonly phase: TimerPagePhase
}

/** Each row of W1's table alone: what makes it, and what it says on each page. */
const UPDATED = 'Wellspent was updated. Reload this tab and your timer carries on.'
const CANT_SAVE = "This tab can't save your time. Press Use here in a new one."
const RELOAD_TO_SEE = 'Reload this tab to see your sessions.'
const CLOSE_OTHERS = 'Close other Wellspent tabs to see your sessions.'
const NOT_SAVED_YET = "Your last session isn't saved yet. Keep this tab open."
const NOT_SAVING = "Your sessions aren't being saved right now."
const CANT_LOAD = "Your sessions can't be loaded right now."
const NOT_RESTORED = "Couldn't restore your last timer."
const PAUSED_AN_HOUR = 'Your session ended after an hour on pause. 18 minutes are saved.'
const LOADING = 'Loading your sessions'
const SAVING = 'Saving'

const say = (log: Partial<TroubleLog>, page: ShownPage['kind'], phase: TimerPagePhase = 'ready', slow: SlowLoading = SLOW): TroubleLine | null =>
  troubleLine({ ...FINE, ...log }, page, phase, slow)
const textOf = (...args: Parameters<typeof say>): string | null => say(...args)?.text ?? null

const NO_DATABASE = { status: 'unavailable', sessions: null } as const
const CLOSED = { status: 'closed_by_browser', sessions: null } as const
const OUT_OF_DATE = { status: 'stepped_aside', sessions: null } as const
const ENDED = { pauseEnd: { focusedSeconds: 18 * 60, saved: true } } as const
const WAITING_SESSION = { unsaved: 'retrying', saveFailed: true } as const
const LOADING_SESSIONS = { sessions: null, sessionsPending: true } as const

describe('each line, for its cause only (W1)', () => {
  it.each<[string, Case, { readonly text: string; readonly action: TroubleLine['action']; readonly on: readonly LinePage[] }]>([
    ['1: out of date with the timer', { log: OUT_OF_DATE, phase: 'ready' }, { text: UPDATED, action: 'reload', on: PAGES }],
    ['1: the same with something unsaved', { log: { ...OUT_OF_DATE, unsavedHere: true }, phase: 'ready' }, { text: CANT_SAVE, action: 'new_tab', on: PAGES }],
    ['2: out of date without the timer', { log: { ...OUT_OF_DATE, tab: 'out_of_date' }, phase: 'out_of_date' }, { text: RELOAD_TO_SEE, action: 'reload', on: ['history', 'tag'] }],
    // Turned away by Use here, with its connection still open and its list still in memory.
    ['2: the same, its database still open', { log: { tab: 'out_of_date' }, phase: 'out_of_date' }, { text: RELOAD_TO_SEE, action: 'reload', on: ['history', 'tag'] }],
    ['2: the update waits for an older tab', { log: { status: 'upgrade_blocked', sessions: null, sessionsPending: true, tab: 'waiting' }, phase: 'upgrading' }, { text: CLOSE_OTHERS, action: null, on: ['history', 'tag'] }],
    ['3: a session waits, a save failed', { log: WAITING_SESSION, phase: 'ready' }, { text: NOT_SAVED_YET, action: 'try_again', on: PAGES }],
    ['3: a session waits, no database', { log: { ...NO_DATABASE, unsaved: 'retrying' }, phase: 'ready' }, { text: NOT_SAVED_YET, action: 'try_again', on: PAGES }],
    ['3: a session waits, the browser closed it', { log: { ...CLOSED, unsaved: 'stopped' }, phase: 'ready' }, { text: NOT_SAVED_YET, action: 'try_again', on: PAGES }],
    ['4: no database', { log: NO_DATABASE, phase: 'ready' }, { text: NOT_SAVING, action: 'try_again', on: PAGES }],
    ['4: the browser closed it', { log: CLOSED, phase: 'ready' }, { text: NOT_SAVING, action: 'try_again', on: PAGES }],
    ['4: only a start or a pause failed (W5)', { log: { saveFailed: true }, phase: 'ready' }, { text: NOT_SAVING, action: 'try_again', on: PAGES }],
    ['5: the sessions can’t be read', { log: { sessions: null }, phase: 'ready' }, { text: CANT_LOAD, action: 'try_again', on: PAGES }],
    ['5: the same without the timer', { log: { sessions: null, tab: 'waiting' }, phase: 'elsewhere' }, { text: CANT_LOAD, action: 'try_again', on: PAGES }],
    ['6: the timer couldn’t be restored', { log: { restoreFailed: true }, phase: 'ready' }, { text: NOT_RESTORED, action: null, on: ['today'] }],
    ['7: an hour on pause', { log: ENDED, phase: 'ready' }, { text: PAUSED_AN_HOUR, action: null, on: ['today'] }],
    ['8: loading', { log: { status: 'opening', ...LOADING_SESSIONS }, phase: 'loading' }, { text: LOADING, action: null, on: PAGES }],
    ['8: the timer is still loading', { log: {}, phase: 'loading' }, { text: LOADING, action: null, on: ['today'] }],
    ['8: loading the sessions again', { log: LOADING_SESSIONS, phase: 'ready' }, { text: LOADING, action: null, on: PAGES }],
    ['nothing wrong', { log: {}, phase: 'ready' }, { text: '', action: null, on: [] }],
    ['nothing wrong, without the timer', { log: { tab: 'waiting' }, phase: 'elsewhere' }, { text: '', action: null, on: [] }],
  ])('%s', (_row, { log, phase }, { text, action, on }) => {
    for (const page of PAGES) {
      expect(say(log, page, phase), page).toEqual(on.includes(page) ? { text, action } : null)
    }
  })

  it('the buttons', () => {
    expect(ACTION_WORDS).toEqual({ reload: 'Reload tab', new_tab: 'Open a new tab', try_again: 'Try again' })
  })

  it.each<[string, TroubleLine, { readonly words: string; readonly button: string | null }]>([
    ['1: the whole line says so, with no button', { text: UPDATED, action: 'reload' }, { words: 'Reloading', button: null }],
    ['1, with something unsaved since then: the line that says so', { text: CANT_SAVE, action: 'new_tab' }, { words: CANT_SAVE, button: 'Open a new tab' }],
    ['2: it just reloads', { text: RELOAD_TO_SEE, action: 'reload' }, { words: RELOAD_TO_SEE, button: 'Reload tab' }],
  ])('once Reload tab was pressed (S7), row %s', (_row, trouble, shown) => {
    expect(shownLine(trouble, true)).toEqual(shown)
  })

  it('before that, each line shows as it is', () => {
    expect(shownLine({ text: UPDATED, action: 'reload' }, false)).toEqual({ words: UPDATED, button: 'Reload tab' })
    expect(shownLine({ text: SAVING, action: null }, false)).toEqual({ words: SAVING, button: null })
  })
})

describe('the first row that applies wins (W1)', () => {
  it.each<[string, Case, string | null, string | null]>([
    ['1 before 3', { log: { ...OUT_OF_DATE, unsaved: 'stopped', unsavedHere: true, saveFailed: true }, phase: 'ready' }, CANT_SAVE, CANT_SAVE],
    ['2 before 3', { log: { ...OUT_OF_DATE, tab: 'out_of_date', unsaved: 'stopped' }, phase: 'out_of_date' }, null, RELOAD_TO_SEE],
    ['3 before 4', { log: { ...NO_DATABASE, ...WAITING_SESSION }, phase: 'ready' }, NOT_SAVED_YET, NOT_SAVED_YET],
    ['4 before 5', { log: { saveFailed: true, sessions: null }, phase: 'ready' }, NOT_SAVING, NOT_SAVING],
    ['5 before 6', { log: { sessions: null, restoreFailed: true }, phase: 'ready' }, CANT_LOAD, CANT_LOAD],
    ['6 before 7', { log: { restoreFailed: true, ...ENDED }, phase: 'ready' }, NOT_RESTORED, null],
    ['7 before 8', { log: { ...ENDED, ...LOADING_SESSIONS }, phase: 'ready' }, PAUSED_AN_HOUR, LOADING],
    ['6 before 8', { log: { restoreFailed: true, ...LOADING_SESSIONS }, phase: 'ready' }, NOT_RESTORED, LOADING],
    ['4 before 7', { log: { saveFailed: true, ...ENDED }, phase: 'ready' }, NOT_SAVING, NOT_SAVING],
  ])('%s', (_pair, { log, phase }, today, elsewhere) => {
    expect(textOf(log, 'today', phase)).toBe(today)
    expect(textOf(log, 'history', phase)).toBe(elsewhere)
    expect(textOf(log, 'tag', phase)).toBe(elsewhere)
  })
})

describe('who says what (W2, C6, H4)', () => {
  it.each<[TimerPagePhase, TabRole]>([
    ['elsewhere', 'waiting'],
    ['elsewhere', 'asking'],
    ['elsewhere', 'no_answer'],
    ['elsewhere', 'handing_over'],
  ])('a tab without the timer (%s, %s) never talks about saving, or about a timer', (phase, tab) => {
    for (const log of [WAITING_SESSION, { saveFailed: true }, { restoreFailed: true }, ENDED]) {
      for (const page of PAGES) {
        expect(say({ ...log, tab }, page, phase)).toBeNull()
      }
    }
    for (const log of [NO_DATABASE, CLOSED]) {
      for (const page of PAGES) {
        expect(textOf({ ...log, unsaved: 'retrying', tab }, page, phase)).toBe(CANT_LOAD)
      }
    }
  })

  it('Today says nothing under the messages of an out-of-date or a waiting tab, whatever is wrong', () => {
    for (const more of [{}, WAITING_SESSION, { restoreFailed: true }, ENDED, { trying: 'loading' as const }]) {
      expect(say({ ...OUT_OF_DATE, ...more, tab: 'out_of_date' }, 'today', 'out_of_date')).toBeNull()
      expect(say({ status: 'upgrade_blocked', ...LOADING_SESSIONS, ...more }, 'today', 'upgrading')).toBeNull()
    }
  })

  it('"Nothing here" and an address on its way have no line, and Settings none of these: it has its own (settingsLine)', () => {
    for (const page of ['settings', 'nothing_here', 'moved'] as const) {
      for (const log of [OUT_OF_DATE, WAITING_SESSION, NO_DATABASE, { sessions: null }, LOADING_SESSIONS]) {
        expect(say(log, page)).toBeNull()
      }
    }
  })
})

describe('while Try again runs (W3)', () => {
  it.each<[string, Partial<TroubleLog>]>([
    ['a session waits', { ...WAITING_SESSION, trying: 'saving' }],
    ['nothing is saved', { ...NO_DATABASE, trying: 'saving' }],
    // The save has worked already, but it is shown for half a second (S5).
    ['it has worked', { trying: 'saving' }],
    ['it has opened the database and reads', { trying: 'saving', ...LOADING_SESSIONS }],
    ['a save fails while the sessions are loaded', { trying: 'loading', saveFailed: true }],
  ])('"Saving", with no button, when %s', (_when, log) => {
    for (const page of PAGES) {
      expect(say(log, page)).toEqual({ text: SAVING, action: null })
    }
  })

  it.each<[string, Case]>([
    ['the sessions couldn’t be read', { log: { sessions: null, trying: 'loading' }, phase: 'ready' }],
    ['the same without the timer', { log: { ...NO_DATABASE, trying: 'loading', tab: 'waiting' }, phase: 'elsewhere' }],
    ['they have been read', { log: { trying: 'loading' }, phase: 'ready' }],
    ['the timer went to another tab while it saved', { log: { ...NO_DATABASE, trying: 'saving', tab: 'waiting' }, phase: 'elsewhere' }],
  ])('"Loading your sessions", with no button, when %s', (_when, { log, phase }) => {
    for (const page of PAGES) {
      expect(say(log, page, phase)).toEqual({ text: LOADING, action: null })
    }
  })

  it('an out-of-date tab says so at once', () => {
    expect(textOf({ ...OUT_OF_DATE, trying: 'saving' }, 'today')).toBe(UPDATED)
  })
})

describe('loading, only once it has taken half a second (W9)', () => {
  it('says nothing before that, on any page', () => {
    expect(LOADING_LINE_AFTER_MS).toBe(500)
    expect(say({ status: 'opening', ...LOADING_SESSIONS }, 'today', 'loading', NOTHING_SLOW)).toBeNull()
    expect(say({ status: 'opening', ...LOADING_SESSIONS }, 'history', 'loading', NOTHING_SLOW)).toBeNull()
    expect(say({ status: 'opening', ...LOADING_SESSIONS }, 'waiting', 'loading', NOTHING_SLOW)).toBeNull()
  })

  it('goes by what each page waits for', () => {
    const log = { status: 'opening', ...LOADING_SESSIONS } as const
    expect(textOf(log, 'today', 'loading', { ...NOTHING_SLOW, timer: true })).toBe(LOADING)
    expect(textOf(log, 'history', 'loading', { ...NOTHING_SLOW, timer: true })).toBeNull()
    expect(textOf(log, 'history', 'loading', { ...NOTHING_SLOW, sessions: true })).toBe(LOADING)
    expect(textOf(log, 'waiting', 'loading', { ...NOTHING_SLOW, sessions: true })).toBeNull()
    expect(textOf(log, 'waiting', 'loading', { ...NOTHING_SLOW, tags: true })).toBe(LOADING)
  })

  it('nothing shows once everything is loaded, however long it took', () => {
    for (const page of PAGES) {
      expect(say({}, page, 'ready', SLOW)).toBeNull()
    }
  })
})

describe('the words about an hour on pause (W6)', () => {
  it.each([
    [15 * 60, '15 minutes are saved.'],
    [18 * 60, '18 minutes are saved.'],
    [18 * 60 + 30, '18 minutes are saved.'],
    [59 * 60, '59 minutes are saved.'],
    [59 * 60 + 59, '59 minutes are saved.'],
    [60 * 60, '1 hour is saved.'],
    [60 * 60 + 59, '1 hour is saved.'],
    [61 * 60, '1 hour 1 minute are saved.'],
    [75 * 60, '1 hour 15 minutes are saved.'],
    [120 * 60, '2 hours are saved.'],
    [121 * 60, '2 hours 1 minute are saved.'],
  ])('%i seconds: %s', (focusedSeconds, words) => {
    expect(pauseEndText({ focusedSeconds, saved: true })).toBe(`Your session ended after an hour on pause. ${words}`)
  })

  it('under 15 minutes, it isn’t saved', () => {
    expect(pauseEndText({ focusedSeconds: 14 * 60 + 59, saved: false })).toBe("Your session ended after an hour on pause. It was under 15 minutes, so it isn't saved.")
  })
})

describe('closing asks first (S9)', () => {
  it('only with the timer, out of date, with something unsaved here', () => {
    const asks = (log: Partial<TroubleLog>, phase: TimerPagePhase = 'ready'): boolean => asksBeforeClosing({ ...FINE, ...log }, phase)
    expect(asks({ ...OUT_OF_DATE, unsavedHere: true })).toBe(true)
    // A session that waits to be saved is unsaved too.
    expect(asks({ ...OUT_OF_DATE, unsaved: 'stopped', unsavedHere: true })).toBe(true)
    expect(asks(OUT_OF_DATE)).toBe(false)
    // Handed over: the timer is in another tab.
    expect(asks({ ...OUT_OF_DATE, unsavedHere: true, tab: 'out_of_date' }, 'out_of_date')).toBe(false)
    expect(asks({ ...OUT_OF_DATE, unsavedHere: true, tab: 'handing_over' }, 'elsewhere')).toBe(false)
    for (const log of [{}, WAITING_SESSION, NO_DATABASE, { ...CLOSED, unsaved: 'stopped' as const }, { sessions: null }, { restoreFailed: true }, ENDED]) {
      expect(asks(log)).toBe(false)
    }
  })
})

// --- Settings (L1 to L5, D-185, D-187) ------------------------------------------
//
// Its two switches are outlines exactly while this gives a line (L3): the page
// asks nothing else (SettingsPage.test.tsx).

describe('the line of Settings (slice R9: L1 to L5)', () => {
  /** Everything read, in the tab with the timer. */
  const READ: SettingsLineLog = {
    status: 'ready',
    tab: 'in_charge',
    unsavedHere: false,
    trying: null,
    tryingSettings: false,
    settings: DEFAULT_SETTINGS,
    lastReadSettings: DEFAULT_SETTINGS,
    settingsPending: false,
  }
  const RELOAD = "Some settings can't be changed until you reload this tab."
  const CLOSE = "Some settings can't be changed until you close other Wellspent tabs."
  const LOADING_SETTINGS = 'Loading your settings'
  const CANT_READ = "Some settings can't be changed right now."

  const settingsSay = (more: Partial<SettingsLineLog>, phase: TimerPagePhase = 'ready', isLate = true): string | null => {
    const shown = settingsLine({ ...READ, ...more }, phase, isLate)
    if (shown === null) {
      return null
    }
    const { words, button } = shownLine(shown, false)
    return button === null ? words : `${words} [${button}]`
  }

  const GONE = { settings: null } as const
  const NEVER_READ = { settings: null, lastReadSettings: null } as const
  const PENDING = { ...NEVER_READ, settingsPending: true } as const

  /** Each state, and its line in the tab with the timer and in one without it. */
  const STATES: readonly (readonly [string, Partial<SettingsLineLog>, withTimer: string | null, without: string | null])[] = [
    ['read', {}, null, null],
    ['out of date', { status: 'stepped_aside', ...GONE }, `${UPDATED} [Reload tab]`, `${RELOAD} [Reload tab]`],
    ['out of date, never read', { status: 'stepped_aside', ...NEVER_READ }, `${UPDATED} [Reload tab]`, `${RELOAD} [Reload tab]`],
    ['out of date, something unsaved here', { status: 'stepped_aside', ...GONE, unsavedHere: true }, `${CANT_SAVE} [Open a new tab]`, `${RELOAD} [Reload tab]`],
    ['the database can’t be opened', { status: 'unavailable', ...NEVER_READ }, `${CANT_READ} [Try again]`, `${CANT_READ} [Try again]`],
    ['the browser closed it', { status: 'closed_by_browser', ...GONE }, `${CANT_READ} [Try again]`, `${CANT_READ} [Try again]`],
    ['the read failed', GONE, `${CANT_READ} [Try again]`, `${CANT_READ} [Try again]`],
    ['the first read failed', NEVER_READ, `${CANT_READ} [Try again]`, `${CANT_READ} [Try again]`],
    ['the database opens', { status: 'opening', ...PENDING }, LOADING_SETTINGS, LOADING_SETTINGS],
    ['the first read runs', PENDING, LOADING_SETTINGS, LOADING_SETTINGS],
  ]

  it.each(STATES)('%s', (_name, state, withTimer, without) => {
    expect(settingsSay(state, 'ready')).toBe(withTimer)
    for (const phase of ['elsewhere', 'out_of_date', 'loading'] as const) {
      expect(settingsSay(state, phase), phase).toBe(without)
    }
  })

  it('an older tab holds up the update: close the others, no button', () => {
    expect(settingsSay({ status: 'upgrade_blocked', ...PENDING, tab: 'waiting' }, 'upgrading')).toBe(CLOSE)
    // Out of date comes before that.
    expect(settingsSay({ status: 'upgrade_blocked', ...PENDING, tab: 'out_of_date' }, 'upgrading')).toBe(`${RELOAD} [Reload tab]`)
  })

  it.each(STATES)('%s, while a Try again runs that was pressed about the settings', (name, state, withTimer) => {
    for (const trying of ['loading', 'saving'] as const) {
      // Out of date comes first; else it loads, also once they are back.
      expect(settingsSay({ ...state, trying, tryingSettings: true })).toBe(name.startsWith('out of date') ? withTimer : LOADING_SETTINGS)
    }
  })

  it('a Try again about something else shows nothing while the settings are fine (L2)', () => {
    for (const trying of ['loading', 'saving'] as const) {
      expect(settingsSay({ trying })).toBeNull()
      // They are lost meanwhile: it reads them again too.
      expect(settingsSay({ trying, ...GONE })).toBe(LOADING_SETTINGS)
    }
  })

  it('until they have been read once, the first half second shows neither a line nor the rest, also after a read that failed at once (L4)', () => {
    for (const [name, state] of STATES) {
      const waits = 'lastReadSettings' in state
      expect(settingsWait({ ...READ, ...state }, false), name).toBe(waits)
      expect(settingsWait({ ...READ, ...state }, true), name).toBe(false)
      if (waits) {
        expect(settingsSay(state, 'ready', false), name).toBeNull()
      } else {
        // Read before: whatever happens then shows at once.
        expect(settingsSay(state, 'ready', false), name).toBe(settingsSay(state, 'ready', true))
      }
    }
  })
})
