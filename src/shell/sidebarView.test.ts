import { describe, expect, it } from 'vitest'
import type { StorageStatus, TimerPagePhase } from '../storage/sessionLog.ts'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { sessionOn } from '../testing/sessions.ts'
import { AZ_104, tagRecord, WRITING } from '../testing/tags.ts'
import { MAX_TAGS } from '../timer/tags.ts'
import { createTimerStore, type TimerStore } from '../timer/timerStore.ts'
import { browserTitle, type ShownPage } from './pages.ts'
import { isTucked, type RunningClock, runningClock, SHELL_WORDS, type SidebarLog, sidebarView, type TuckedAway } from './sidebarView.ts'

const MINUTE = 60_000

/** Every page. */
const TODAY_PAGE: ShownPage = { kind: 'today' }
const AZ_PAGE: ShownPage = { kind: 'tag', tagId: AZ_104.id, name: AZ_104.name, readable: true }
const OTHER_PAGES: readonly ShownPage[] = [{ kind: 'history' }, AZ_PAGE, { kind: 'settings' }, { kind: 'nothing_here' }, { kind: 'waiting' }]

/** Sessions and tags read, in the tab with the timer: 1h 55m today, 1h 15m of it for AZ-104 study. */
const READ: SidebarLog = {
  status: 'ready',
  tab: 'in_charge',
  sessions: [sessionOn('2026-12-08')],
  todaySeconds: 115 * 60,
  tagSecondsToday: new Map([[AZ_104.id, 75 * 60]]),
  tags: [AZ_104, WRITING],
  lastReadTags: [AZ_104, WRITING],
}
/** What the session log has once the sessions and tags can't be read any more. */
const UNREAD = { sessions: null, todaySeconds: null, tagSecondsToday: null, tags: null } as const

/** A timer on a clock the test moves, 25 minutes of focus and a 5-minute break. */
function timerIn(state: 'ready' | 'running' | 'paused' | 'break offered' | 'break running' | 'break paused'): TimerStore {
  const clock = { now: Date.parse('2026-12-08T14:00:00Z') }
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => 'session-id' }))
  store.load(null, ONLY_POMODORO)
  if (state === 'ready') {
    return store
  }
  store.act('start')
  if (state === 'running' || state === 'paused') {
    clock.now += 47_000
    store.tick()
    if (state === 'paused') {
      store.act('pause')
    }
    return store
  }
  clock.now += 25 * MINUTE
  store.tick()
  if (state !== 'break offered') {
    store.act('start')
    clock.now += MINUTE
    store.tick()
    if (state === 'break paused') {
      store.act('pause')
    }
  }
  return store
}

const clockOf = (state: Parameters<typeof timerIn>[0], phase: TimerPagePhase = 'ready'): RunningClock | null => runningClock(phase, timerIn(state).getSnapshot().view)

describe('the clock of a session or break under way (handoff 4.1, 4.14, 4.17)', () => {
  it.each([
    ['running', { time: '24:13', tone: 'focus', tabTitle: '24:13 · Focus' }],
    ['paused', { time: '24:13', tone: 'focus', tabTitle: 'Paused · 24:13 · Focus' }],
    ['break running', { time: '04:00', tone: 'break', tabTitle: '4:00 · Short break' }],
    ['break paused', { time: '04:00', tone: 'break', tabTitle: 'Paused · 4:00 · Short break' }],
  ] as const)('%s', (state, clock) => {
    expect(clockOf(state)).toEqual(clock)
  })

  it('there is none before a session, nor with a break only on offer', () => {
    expect(clockOf('ready')).toBeNull()
    expect(clockOf('break offered')).toBeNull()
  })

  it.each(['upgrading', 'out_of_date', 'elsewhere', 'loading'] as const)('nor in a tab without the timer (%s), whatever its own timer holds', (phase) => {
    for (const state of ['running', 'paused', 'break running', 'break paused'] as const) {
      expect(clockOf(state, phase)).toBeNull()
    }
  })
})

describe('the browser tab’s title in each timer state (D-68, handoff 4.17)', () => {
  it.each([
    ['ready', 'Focus · Wellspent', 'History · Wellspent'],
    ['running', '24:13 · Focus', '24:13 · Focus'],
    ['paused', 'Paused · 24:13 · Focus', 'Paused · 24:13 · Focus'],
    ['break offered', 'Focus · Wellspent', 'History · Wellspent'],
    ['break running', '4:00 · Short break', '4:00 · Short break'],
  ] as const)('%s: %s on the Focus page, %s on History', (state, today, history) => {
    expect(browserTitle(TODAY_PAGE, clockOf(state))).toBe(today)
    expect(browserTitle({ kind: 'history' }, clockOf(state))).toBe(history)
  })

  it('a tab without the timer has the page’s name', () => {
    expect(browserTitle({ kind: 'history' }, clockOf('running', 'elsewhere'))).toBe('History · Wellspent')
    expect(browserTitle(TODAY_PAGE, clockOf('running', 'elsewhere'))).toBe('Focus · Wellspent')
  })
})

describe('Today in the sidebar', () => {
  const total = { text: '1h 55m', spoken: '1 hour 55 minutes' }

  it('shows today’s total, in words for screen readers', () => {
    for (const page of [TODAY_PAGE, ...OTHER_PAGES]) {
      expect(sidebarView(page, null, READ).today.time).toEqual(total)
    }
  })

  it('is blank at zero, and while the sessions can’t be read', () => {
    expect(sidebarView(TODAY_PAGE, null, { ...READ, todaySeconds: 0 }).today.time).toBeNull()
    expect(sidebarView(TODAY_PAGE, null, { ...READ, ...UNREAD }).today.time).toBeNull()
  })

  it.each(['running', 'paused', 'break running', 'break paused'] as const)('shows the clock instead on another page while %s, and the total on Today', (state) => {
    const clock = clockOf(state)
    for (const page of OTHER_PAGES) {
      expect(sidebarView(page, clock, READ).today.time?.text).toBe(clock?.time)
    }
    expect(sidebarView(TODAY_PAGE, clock, READ).today.time).toEqual(total)
    // With no sessions to count, the clock shows all the same.
    expect(sidebarView({ kind: 'history' }, clock, { ...READ, ...UNREAD, status: 'unavailable' }).today.time?.text).toBe(clock?.time)
  })

  it('keeps the total before a session and with a break on offer', () => {
    for (const state of ['ready', 'break offered'] as const) {
      expect(sidebarView({ kind: 'history' }, clockOf(state), READ).today.time).toEqual(total)
    }
  })
})

describe('which row is the page you’re on', () => {
  const currentRows = (page: ShownPage): string[] => {
    const view = sidebarView(page, null, READ)
    return [
      ...(view.today.current ? ['Today'] : []),
      ...(view.history.current ? ['History'] : []),
      ...view.tags.filter((tag) => tag.current).map((tag) => tag.name),
      ...(view.settings.current ? ['Settings'] : []),
    ]
  }

  it.each([
    [TODAY_PAGE, ['Today']],
    [{ kind: 'history' }, ['History']],
    [AZ_PAGE, ['AZ-104 study']],
    [{ kind: 'settings' }, ['Settings']],
    [{ kind: 'nothing_here' }, []],
    [{ kind: 'waiting' }, []],
  ] as readonly [ShownPage, string[]][])('%o: %o', (page, rows) => {
    expect(currentRows(page)).toEqual(rows)
  })
})

describe('the tags in the sidebar', () => {
  it('are listed A to Z as the session log keeps them, each with its time today, blank for none', () => {
    expect(sidebarView(TODAY_PAGE, null, READ)).toMatchObject({
      tags: [
        { tagId: AZ_104.id, name: 'AZ-104 study', time: { text: '1h 15m', spoken: '1 hour 15 minutes' } },
        { tagId: WRITING.id, name: 'Writing', time: null },
      ],
      newTag: true,
    })
  })

  it('New tag stays with no tags, and goes at 30 of them, tucked away or not (B3, D-154)', () => {
    expect(sidebarView(TODAY_PAGE, null, { ...READ, tags: [] })).toMatchObject({ tags: [], newTag: true })
    const thirty = Array.from({ length: MAX_TAGS }, (_, index) => tagRecord(index + 10, `tag ${index}`))
    const view = sidebarView(TODAY_PAGE, null, { ...READ, tags: thirty })
    expect(view.tags).toHaveLength(MAX_TAGS)
    expect(view.newTag).toBe(false)
    expect(sidebarView(TODAY_PAGE, null, { ...READ, tags: thirty }, { tucked: new Set(thirty.slice(2).map(({ id }) => id)), onCard: null }).newTag).toBe(false)
    expect(sidebarView(TODAY_PAGE, null, { ...READ, tags: thirty.slice(1) }).newTag).toBe(true)
  })

  it.each(['opening', 'upgrade_blocked', 'unavailable', 'closed_by_browser', 'ready'] as readonly StorageStatus[])(
    'they and New tag are left out while the sessions or the tags can’t be read (%s)',
    (status) => {
      expect(sidebarView(TODAY_PAGE, null, { ...READ, ...UNREAD, status })).toMatchObject({ tags: [], newTag: false })
      // Only one of the two.
      expect(sidebarView(TODAY_PAGE, null, { ...READ, status, tags: null })).toMatchObject({ tags: [], newTag: false })
      expect(sidebarView(TODAY_PAGE, null, { ...READ, status, sessions: null, todaySeconds: null, tagSecondsToday: null })).toMatchObject({ tags: [], newTag: false })
    },
  )

  it.each([
    ['the tab with the timer', { status: 'stepped_aside', tab: 'in_charge' }],
    ['a tab without it', { status: 'stepped_aside', tab: 'out_of_date' }],
    ['one told by another tab, its database still open', { status: 'ready', tab: 'out_of_date' }],
  ] as const)('an out-of-date tab keeps the tags it last read, without times and without New tag: %s', (_name, facts) => {
    const quiet = [
      { name: 'AZ-104 study', time: null },
      { name: 'Writing', time: null },
    ]
    expect(sidebarView(TODAY_PAGE, null, { ...READ, ...UNREAD, ...facts })).toMatchObject({ tags: quiet, newTag: false })
    // The same even if it still has sessions and tags in memory.
    expect(sidebarView(TODAY_PAGE, null, { ...READ, ...facts })).toMatchObject({ tags: quiet, newTag: false })
  })

  it('an out-of-date tab that never read them shows none', () => {
    expect(sidebarView(TODAY_PAGE, null, { ...READ, ...UNREAD, lastReadTags: null, status: 'stepped_aside' }).tags).toEqual([])
  })

  it('a tab without the timer shows them all, with their times', () => {
    expect(sidebarView(TODAY_PAGE, null, { ...READ, tab: 'waiting' })).toEqual(sidebarView(TODAY_PAGE, null, READ))
  })
})

describe('the tags tucked away under "Show 8 more" (B1, K2)', () => {
  const [garden, piano, reading] = [tagRecord(20, 'Garden'), tagRecord(21, 'Piano'), tagRecord(22, 'Reading')]
  const TAGS = [AZ_104, garden, piano, reading, WRITING]
  const LOG: SidebarLog = { ...READ, tags: TAGS, lastReadTags: TAGS }
  const TUCKED = new Set([garden.id, reading.id])
  const rows = (log: SidebarLog, away: TuckedAway, page = TODAY_PAGE) => {
    const { tags, tucked } = sidebarView(page, null, log, away)
    return [tags.map(({ name }) => name), tucked.map(({ name }) => name)]
  }

  it('each tag is in one of the two parts, both A to Z', () => {
    expect(rows(LOG, { tucked: TUCKED, onCard: null })).toEqual([['AZ-104 study', 'Piano', 'Writing'], ['Garden', 'Reading']])
  })

  it('the tag on the card is never tucked away (K2)', () => {
    expect(rows(LOG, { tucked: TUCKED, onCard: reading.id })).toEqual([['AZ-104 study', 'Piano', 'Reading', 'Writing'], ['Garden']])
    expect(isTucked(reading.id, { tucked: TUCKED, onCard: reading.id })).toBe(false)
    expect(isTucked(garden.id, { tucked: TUCKED, onCard: reading.id })).toBe(true)
  })

  it('a tucked one is marked like any other while you’re on its page', () => {
    const page: ShownPage = { kind: 'tag', tagId: garden.id, name: garden.name, readable: true }
    expect(sidebarView(page, null, LOG, { tucked: TUCKED, onCard: null }).tucked.map(({ current }) => current)).toEqual([true, false])
  })

  it('an out-of-date tab keeps each one where it was', () => {
    expect(rows({ ...LOG, ...UNREAD, status: 'stepped_aside', tab: 'out_of_date' }, { tucked: TUCKED, onCard: null })).toEqual([['AZ-104 study', 'Piano', 'Writing'], ['Garden', 'Reading']])
  })

  it('the button counts them', () => {
    expect([SHELL_WORDS.showMore(8), SHELL_WORDS.showMore(1), SHELL_WORDS.showFewer]).toEqual(['Show 8 more', 'Show 1 more', 'Show fewer'])
  })
})
