import { readFileSync } from 'node:fs'
import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PopOut } from '../popout/PopOut.tsx'
import { createSessionLog, type SessionLog } from '../storage/sessionLog.ts'
import { SessionLogContext } from '../storage/useSessionLog.ts'
import { FakePopOutWindow } from '../testing/popOutWindow.ts'
import { POMODORO_AND_DEEP_WORK } from '../testing/presets.ts'
import { DEFAULT_SETTINGS } from '../timer/settings.ts'
import { createTimerStore, type TimerStore } from '../timer/timerStore.ts'
import { TimerStoreContext } from '../timer/useTimer.ts'
import { TimerPage, TimerScreen } from './TimerPage.tsx'

// The quiet buttons as symbols (D-194; spec 6.3, 14): what each shows, what it
// is called and its tooltip, on the card, in distraction-free and in the
// pop-out, in every state of the timer. Finished sessions are in
// FinishedRow.test.tsx and RowTag.test.tsx, and which tooltips there are in
// shell/tooltips.test.ts. That each is whole and covers no other button, that
// they are on one line at 320 px, and that presses reach them is checked in a
// real browser. B1 to I6 are the checks of slice R14.

const LAYOUTS = ['card', 'bare', 'popout'] as const
type Layout = (typeof LAYOUTS)[number]

/** The three layouts of one timer, at the time the test is at. */
function timer({ shortcuts = true } = {}) {
  const clock = { now: Date.parse('2026-12-08T14:00:00Z') }
  const store: TimerStore = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => 'session-id' }))
  store.load(null, POMODORO_AND_DEEP_WORK)
  const opening = createSessionLog({ timer: store, open: () => new Promise(() => undefined), storageManager: undefined, now: () => clock.now })
  const snapshot = { ...opening.getSnapshot(), settings: { ...DEFAULT_SETTINGS, keyboardShortcuts: shortcuts } }
  const log: SessionLog = { ...opening, getSnapshot: () => snapshot }
  const screens = {
    card: <TimerPage />,
    bare: <TimerScreen layout="bare" notes={{ open: false, set: () => undefined }} onDistractionFree={() => undefined} />,
    popout: <PopOut own={new FakePopOutWindow() as unknown as Window} />,
  }
  return {
    store,
    /** Runs what the main button offers to its end. */
    run: (): void => {
      store.act('start')
      clock.now += store.getSnapshot().view.plannedMinutes * 60_000
      store.tick()
    },
    html: (layout: Layout): string =>
      renderToString(
        <TimerStoreContext value={store}>
          <SessionLogContext value={log}>{screens[layout]}</SessionLogContext>
        </TimerStoreContext>,
      ),
  }
}
type Timer = ReturnType<typeof timer>

interface Button {
  /** What a screen reader says: its label, or its words. */
  readonly name: string
  /** What shows: words, or a symbol with its size. */
  readonly words: string
  readonly symbol: string | null
  readonly tooltip: string | null
}

const SYMBOLS = [
  ['sheet with lines', /<rect [^>]*><\/rect><path d="M6\.5 6\.5h5M/],
  ['square', /<rect [^>]*fill="currentColor"/],
  ['triangle and line', /<path [^>]*fill="currentColor"[^>]*><\/path><path /],
  ['tag', /<circle /],
] as const

function buttonOf(html: string, className: string): Button | null {
  const [, attributes, inside] = new RegExp(`<button([^>]* class="(?:[\\w-]+ )*${className}(?: [\\w-]+)*"[^>]*)>(.*?)</button>`).exec(html) ?? []
  if (inside === undefined) {
    return null
  }
  const [, tooltip = null] = /<span class="tooltip[^"]*" aria-hidden="true">([^<]*)<\/span>/.exec(inside) ?? []
  const words = inside.replace(/<span class="tooltip[^>]*>[^<]*<\/span>|<[^>]+>/g, '')
  const svg = /<svg [^>]*\bwidth="(\d+)"[^>]*aria-hidden="true"[^>]*>(.*?)<\/svg>/.exec(inside)
  const kind = svg === null ? undefined : SYMBOLS.filter(([, looks]) => looks.test(svg[2])).at(-1)?.[0]
  return { name: /aria-label="([^"]*)"/.exec(attributes)?.[1] ?? words, words, symbol: svg === null ? null : `${kind ?? 'another'} ${svg[1]}`, tooltip }
}

const start = ({ store }: Timer): void => store.act('start')
const pause = ({ store }: Timer): void => store.act('pause')
const run = ({ run: end }: Timer): void => end()
const skip = ({ store }: Timer): void => store.act('skip')
const FOUR = [run, skip, run, skip, run, skip, run]

/** Every state there is: how it is reached, its main button, and what the other one is. */
const STATES = [
  ['before a session', [], 'Start focus', null],
  ['during a session', [start], 'Pause', 'Stop'],
  ['a paused session', [start, pause], 'Resume', 'Stop'],
  ['a short break on offer', [run], 'Start break', 'Skip break'],
  ['a short break', [run, start], 'Pause', 'Skip break'],
  ['a paused short break', [run, start, pause], 'Resume', 'Skip break'],
  ['a long break on offer', FOUR, 'Start break', 'Skip break'],
  ['a long break', [...FOUR, start], 'Pause', 'Skip break'],
  ['a paused long break', [...FOUR, start, pause], 'Resume', 'Skip break'],
] as const

describe.each(LAYOUTS)('the buttons beside the main one: %s', (layout) => {
  const size = layout === 'popout' ? 18 : 20

  it.each(STATES)('%s: symbols without words, each with its name and its tooltip; the main button keeps its words (B1, B2, B3, I1)', (_state, steps, main, other) => {
    for (const shortcuts of [true, false]) {
      const page = timer({ shortcuts })
      for (const step of steps) {
        step(page)
      }
      const html = page.html(layout)
      const key = (letter: string): string => (shortcuts ? ` (${letter})` : '')
      expect(buttonOf(html, 'card-notes')).toEqual({ name: 'Notes', words: '', symbol: `sheet with lines ${size}`, tooltip: `Notes${key('N')}` })
      expect(buttonOf(html, 'card-secondary')).toEqual(
        other === null ? null : { name: other, words: '', symbol: `${other === 'Stop' ? 'square' : 'triangle and line'} ${size}`, tooltip: `${other}${key('S')}` },
      )
      expect(buttonOf(html, 'card-primary')).toEqual({ name: main, words: main, symbol: null, tooltip: null })
    }
  })

  it('with a note it is called "Notes, has a note", and marked for its color; its tooltip stays (B3)', () => {
    const page = timer()
    expect(page.html(layout)).toMatch(/class="card-button card-notes has-tooltip" data-written="false"/)
    page.store.setNote('Ask Dana')
    const html = page.html(layout)
    expect(buttonOf(html, 'card-notes')).toMatchObject({ name: 'Notes, has a note', words: '', tooltip: 'Notes (N)' })
    expect(html).toMatch(/class="card-button card-notes has-tooltip" data-written="true"/)
  })
})

describe('the empty tag on the card (E1, E2, I1)', () => {
  it.each([
    [true, 'Add a tag (T)'],
    [false, 'Add a tag'],
  ])('is the symbol, called "Add a tag"; with shortcuts on or off (%s) its tooltip is "%s"', (shortcuts, tooltip) => {
    expect(buttonOf(timer({ shortcuts }).html('card'), 'card-tag')).toEqual({ name: 'Add a tag', words: '', symbol: 'tag 16', tooltip })
  })
})

describe('their sizes', () => {
  const css = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  /** What the styles say for exactly this selector, outside any @media. */
  const styleOf = (file: string, selector: string): string => css(file).split('\n}\n').find((rule) => rule.trimStart().startsWith(`${selector} {`)) ?? ''

  it('44 by 44 px, and 36 by 36 in the pop-out (B1)', () => {
    expect(css('../styles/tokens.css')).toContain('--size-hit: 2.75rem;')
    expect(styleOf('./TimerPage.css', '.card-notes,\n.card-secondary')).toMatch(/ width: var\(--size-hit\);\s*padding: 0;/)
    expect(styleOf('../popout/PopOut.css', '.popout .card-notes,\n.popout .card-secondary')).toMatch(/ width: 36px;\s*padding: 0;/)
  })

  it('in distraction-free no rule moves the row in a narrow window: the main button is always in the middle (B5)', () => {
    expect(css('../shell/bare.css')).not.toContain('@container')
  })

  it.each([
    ['a finished session', './FinishedList.css', '.finished-delete', '.finished-delete'],
    ['a preset, and its arrow back,', './PresetList.css', '.presets-delete', '.presets-back,\n.presets-delete'],
  ])('the trash can of %s is 36 by 36 px and takes presses over 44 by 44 (T1)', (_what, file, selector, both) => {
    expect(styleOf(file, both)).toMatch(/position: relative;[^}]* width: 36px;\s*height: 36px;/)
    expect(styleOf(file, `${both.replace(',', '::before,')}::before`)).toMatch(/position: absolute;\s*inset: calc\(\(100% - var\(--size-hit\)\) \/ 2\);\s*content: '';/)
    // And nowhere is it less.
    expect(css(file).split(`${selector}::before {`)).toHaveLength(2)
  })
})
