import { describe, expect, it } from 'vitest'
import { currentStreak } from '../stats/streaks.ts'
import { STORAGE_WORDS, type TimerPagePhase } from '../storage/sessionLog.ts'
import { ONLY_POMODORO } from '../testing/presets.ts'
import { sessionOn } from '../testing/sessions.ts'
import { AZ_104 } from '../testing/tags.ts'
import { createTimerStore } from '../timer/timerStore.ts'
import { type AroundCardLog, AROUND_CARD_WORDS, aroundCard, type CardLine, isQuiet } from './aroundCard.ts'
import type { ShownPage } from './pages.ts'

// Slice R3b (D-159, D-162, D-175). The numbers in the names (E1 to
// E6, S9 and Q1) are the checks in the slice's plan.

const TODAY = '2026-12-08'

/** The session log in the tab with the timer, with a session saved on each of these dates; December 8, 2026 is today. */
function logWith(dates: readonly string[], more: Partial<AroundCardLog> = {}): AroundCardLog {
  return {
    status: 'ready',
    tab: 'in_charge',
    sessionsPending: false,
    unsaved: null,
    saveFailed: false,
    restoreFailed: false,
    pauseEnd: null,
    unsavedHere: false,
    finishedHere: null,
    trying: null,
    sessions: dates.map((date) => sessionOn(date)),
    streak: currentStreak(dates, TODAY),
    ...more,
  }
}

/** The line under the card with a session on each of these dates. */
const lineFor = (...dates: string[]): CardLine | null => aroundCard(logWith(dates), 'ready').line
const FIRST_VISIT: CardLine = { kind: 'first_visit' }

describe('the line under the card', () => {
  it('says where sessions will show up while there is none, on any day (E1)', () => {
    expect(lineFor()).toEqual(FIRST_VISIT)
    expect(AROUND_CARD_WORDS.firstVisit).toBe('Finished sessions show up here.')
    // One long ago is enough for only the card.
    expect(lineFor('2026-01-15')).toBeNull()
  })

  it('reminds you of a streak of 2 days or more while nothing is finished today (E2)', () => {
    expect(lineFor('2026-12-06', '2026-12-07')).toEqual({ kind: 'streak', days: '2 days' })
    expect(lineFor('2026-12-05', '2026-12-06', '2026-12-07')).toEqual({ kind: 'streak', days: '3 days' })
    expect(AROUND_CARD_WORDS.inARow).toBe('in a row. Focus today to keep it going.')
  })

  it('says nothing of a streak of 1 or 0 days (E3)', () => {
    expect(lineFor('2026-12-07')).toBeNull()
    expect(lineFor('2026-12-05', '2026-12-06')).toBeNull()
  })

  it.each([1, 2, 3])('goes once a session dated today is saved: a streak of %i days that is going (E5)', (days) => {
    expect(lineFor(...['2026-12-08', '2026-12-07', '2026-12-06'].slice(0, days))).toBeNull()
  })

  it.each(['2026-12-09', '2026-12-10'])('says nothing when a session dated %s keeps the streak (E3)', (ahead) => {
    expect(lineFor('2026-12-06', '2026-12-07', ahead)).toBeNull()
  })

  it('never shows with a message about trouble, which wins (E4)', () => {
    for (const dates of [[], ['2026-12-06', '2026-12-07']]) {
      const failed = aroundCard(logWith(dates, { unsaved: 'retrying', saveFailed: true }), 'ready')
      expect(failed).toMatchObject({ trouble: { text: STORAGE_WORDS.saveFailed }, line: null })
      const notRestored = aroundCard(logWith(dates, { restoreFailed: true }), 'ready')
      expect(notRestored).toMatchObject({ trouble: { text: STORAGE_WORDS.restoreFailed }, line: null })
      const ended = aroundCard(logWith(dates, { pauseEnd: { focusedSeconds: 1080, saved: true } }), 'ready')
      expect(ended).toMatchObject({ trouble: { text: 'Your session ended after an hour on pause. 18 minutes are saved.' }, line: null })
    }
  })

  it('shows in a tab without the timer too, under the message on the card', () => {
    expect(aroundCard(logWith([], { tab: 'waiting' }), 'elsewhere')).toMatchObject({ trouble: null, line: FIRST_VISIT })
  })
})

describe('the sessions for the list', () => {
  const dates = ['2026-12-06', '2026-12-07', TODAY]

  it('are the checked ones the total comes from, with a message about trouble or without', () => {
    const log = logWith(dates)
    for (const more of [{}, { restoreFailed: true }, { saveFailed: true }, { unsaved: 'retrying' as const, saveFailed: true }]) {
      const around = aroundCard({ ...log, ...more }, 'ready')
      expect(around.sessions).toBe(log.sessions)
      expect(around.totalShown).toBe(true)
    }
  })

  it.each([
    ['the database is opening', { status: 'opening', sessions: null, streak: null }],
    ['there is no database', { status: 'unavailable', sessions: null, streak: null }],
    ['the browser closed it', { status: 'closed_by_browser', sessions: null, streak: null }],
    ['the tab stepped aside', { status: 'stepped_aside', sessions: null, streak: null }],
    // Turned away by Use here, with its connection still open: it has the last list, which could be old.
    ['the tab is out of date', { tab: 'out_of_date' }],
  ] as const)('are none, with neither line, while %s (E6)', (_why, change) => {
    const phases: readonly TimerPagePhase[] = ['ready', 'elsewhere', 'out_of_date', 'upgrading']
    for (const phase of phases) {
      for (const log of [logWith([], change), logWith(['2026-12-06', '2026-12-07'], change)]) {
        expect(aroundCard(log, phase)).toMatchObject({ sessions: null, line: null, totalShown: false })
      }
    }
  })

  it('out of date with the timer, are only what finished here and isn’t saved, with no total (O2)', () => {
    const finishedHere = [sessionOn(TODAY)]
    for (const change of [{ status: 'stepped_aside', sessions: null, streak: null, finishedHere }, { tab: 'out_of_date', finishedHere }] as const) {
      const around = aroundCard(logWith(['2026-12-07'], change), 'ready')
      expect(around.sessions).toBe(finishedHere)
      expect(around.totalShown).toBe(false)
      // Handed over, or with nothing of its own, it has no list.
      expect(aroundCard(logWith(['2026-12-07'], change), 'out_of_date').sessions).toBeNull()
      expect(aroundCard(logWith(['2026-12-07'], { ...change, finishedHere: null }), 'ready').sessions).toBeNull()
    }
  })

  it('wait while the line says they are being loaded, after Try again (W3)', () => {
    expect(aroundCard(logWith(dates, { trying: 'loading' }), 'ready')).toMatchObject({ sessions: null, totalShown: false, line: null })
    expect(aroundCard(logWith(dates, { trying: 'saving' }), 'ready').totalShown).toBe(true)
  })
})

describe('what waits for the card (S9)', () => {
  it('nothing shows before the card, or the notice in its place, does', () => {
    expect(aroundCard(logWith([]), 'loading')).toMatchObject({ cardShown: false, line: null })
    for (const phase of ['ready', 'elsewhere', 'out_of_date', 'upgrading'] as const) {
      expect(aroundCard(logWith([]), phase)).toMatchObject({ cardShown: true, line: FIRST_VISIT })
    }
  })
})

describe('going quiet (Q1)', () => {
  const TODAY_PAGE: ShownPage = { kind: 'today' }
  const OTHER_PAGES: readonly ShownPage[] = [
    { kind: 'history' },
    { kind: 'tag', tagId: AZ_104.id, name: AZ_104.name, readable: true },
    { kind: 'settings' },
    { kind: 'tags' },
    { kind: 'nothing_here' },
    { kind: 'waiting' },
    { kind: 'moved', to: '/' },
  ]

  /** Each state the timer goes through in one session and its break, with whether its clock runs. */
  function states() {
    const clock = { now: Date.parse('2026-12-08T14:00:00Z') }
    const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
    store.load(null, ONLY_POMODORO)
    const seen = [{ name: 'before a session', runs: false, view: store.getSnapshot().view }]
    const then = (name: string, runs: boolean, step: () => void): void => {
      step()
      seen.push({ name, runs, view: store.getSnapshot().view })
    }
    then('focus running', true, () => store.act('start'))
    then('focus paused', false, () => store.act('pause'))
    then('focus resumed', true, () => store.act('resume'))
    then('a break on offer', false, () => {
      clock.now += 25 * 60_000
      store.tick()
    })
    then('a break running', true, () => store.act('start'))
    then('a break paused', false, () => store.act('pause'))
    then('the next session', false, () => store.act('skip'))
    return seen
  }

  it.each(states())('on Today, $name: $runs', ({ runs, view }) => {
    expect(isQuiet(TODAY_PAGE, 'ready', view)).toBe(runs)
  })

  it('the break is a break', () => {
    expect(states().map(({ view }) => `${view.mode} ${view.status}`)).toEqual([
      'focus idle',
      'focus running',
      'focus paused',
      'focus running',
      'short_break idle',
      'short_break running',
      'short_break paused',
      'focus idle',
    ])
  })

  it('never on another page', () => {
    for (const page of OTHER_PAGES) {
      expect(isQuiet(page, 'ready', { status: 'running' })).toBe(false)
    }
  })

  it('never without the timer in this tab, whatever the other tab’s clock does', () => {
    for (const phase of ['upgrading', 'out_of_date', 'elsewhere', 'loading'] as const) {
      expect(isQuiet(TODAY_PAGE, phase, { status: 'running' })).toBe(false)
    }
  })
})
