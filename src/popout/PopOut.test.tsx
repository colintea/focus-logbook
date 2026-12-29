import { readFileSync } from 'node:fs'
import { createRef } from 'react'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { type Message, messageStep, NO_MESSAGE } from '../shell/message.ts'
import { countDownIn, MessageContext } from '../shell/useMessage.ts'
import { createSessionLog } from '../storage/sessionLog.ts'
import { SessionLogContext } from '../storage/useSessionLog.ts'
import { FakePopOutWindow } from '../testing/popOutWindow.ts'
import { DEEP_WORK, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { MOST_PAPER } from '../timer/popOutSize.ts'
import { createTimerStore } from '../timer/timerStore.ts'
import { TimerStoreContext } from '../timer/useTimer.ts'
import { PopOut } from './PopOut.tsx'
import { PopOutCard } from './PopOutCard.tsx'
import { PopOutNames } from './PopOutPapers.tsx'
import type { PopOutOut } from './usePopOutSize.ts'

// What of the pop-out's window (slice R11; handoff 4.12, spec 6.5) can be
// tested without a browser: what is in it in each state of the timer, and that
// nothing in it asks the main window. Its sizes, focus, keys and typing are
// checked in a real browser.

const EIGHT = presetRecord('0b9d2f4e-6a1c-4c3e-9f57-2d8e1a7b3c42', 'Eight', { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, longBreakAfter: 8 }, 2)

function popOut({ message = NO_MESSAGE }: { readonly message?: Message } = {}) {
  const clock = { now: Date.parse('2026-12-08T14:00:00Z') }
  const store = createTimerStore(() => ({ now: clock.now, timeZone: 'America/Toronto', newId: () => crypto.randomUUID() }))
  store.load(null, [POMODORO_PRESET, DEEP_WORK, EIGHT])
  const log = createSessionLog({ timer: store, open: () => new Promise(() => undefined), storageManager: undefined, now: () => clock.now })
  const html = (): string =>
    renderToString(
      <TimerStoreContext value={store}>
        <SessionLogContext value={log}>
          <MessageContext value={{ message, onEvent: () => undefined, canUndo: () => true, undo: () => undefined }}>
            <PopOut own={new FakePopOutWindow() as unknown as Window} />
          </MessageContext>
        </SessionLogContext>
      </TimerStoreContext>,
    )
  return {
    store,
    html,
    passes: (minutes: number): void => {
      clock.now += minutes * 60_000
      store.tick()
    },
    /** Each button on the card that can be reached: the name a screen reader says, and what shows on it. */
    buttons: () =>
      [...html().split('<div class="popout-area">')[0].matchAll(/<button([^>]*)>(.*?)<\/button>/g)]
        .filter(([, tag]) => !tag.includes('inert'))
        .map(([, tag, inside]) => {
          const text = inside.replace(/<span class="tooltip[^>]*>[^<]*<\/span>/g, '').replace(/<[^>]+>/g, '')
          const name = /aria-label="([^"]*)"/.exec(tag)?.[1]
          return name === undefined || name === text ? text : `${name} (${text})`
        }),
  }
}

const STOPPED = messageStep(NO_MESSAGE, { type: 'say', kind: 'stopped_early', at: 0 })

describe('the card in the pop-out (C1, C5)', () => {
  it('ready: the name’s field, a clock that is no button (P3), the dots as one image, the preset’s name, Notes and Start focus', () => {
    const page = popOut()
    const html = page.html()
    expect(html).toMatch(/^<section class="popout" [^>]*data-mode="focus"[^>]*aria-label="Timer"/)
    expect(html).toMatch(/<input class="card-name popout-name" type="text" aria-label="What are you working on\?"/)
    expect(html).toMatch(/<p class="popout-clock tabular-nums" role="timer">25:00<\/p>/)
    expect(html).toContain('role="img" aria-label="Session 1 of 4"')
    expect(page.buttons()).toEqual(['Preset: Pomodoro (Pomodoro)', 'Notes ()', 'Start focus'])
    expect(html.match(/data-timer-primary/g)).toHaveLength(1)
  })

  it('nothing of the main window’s card that it doesn’t have: no tag, no "Up next", no numbers, no total', () => {
    const page = popOut()
    page.store.act('start')
    page.passes(25)
    expect(page.html()).not.toMatch(/tag-pill|card-next|card-sessions-label|class="presets"|just-once|timer-today/)
  })

  it('running: Pause and Stop, and the preset’s name can’t be reached', () => {
    const page = popOut()
    page.store.act('start')
    expect(page.buttons()).toEqual(['Notes ()', 'Stop ()', 'Pause'])
    page.store.act('pause')
    expect(page.buttons()).toEqual(['Notes ()', 'Stop ()', 'Resume'])
  })

  it('a break: its name, what is done, and Skip break, a symbol like Notes (D-194)', () => {
    const page = popOut()
    page.store.act('start')
    page.passes(25)
    const html = page.html()
    expect(html).toMatch(/data-mode="short_break"/)
    expect(html).toMatch(/<p class="card-break popout-name"[^>]*>Short break<\/p>/)
    expect(html).toContain('role="img" aria-label="1 of 4 done"')
    expect(page.buttons()).toEqual(['Notes ()', 'Skip break ()', 'Start break'])
  })

  it('Notes says that there is a note, and has its key in its tooltip', () => {
    const page = popOut()
    expect(page.html()).toContain('aria-hidden="true">Notes (N)</span>')
    page.store.setNote('Ask Dana')
    expect(page.buttons()).toContain('Notes, has a note ()')
    expect(page.html()).toMatch(/class="card-button card-notes has-tooltip" data-written="true"/)
  })

  it('14 px dots, and 10 with more than 5 sessions, which are marked: they go first in a narrow window (Z1)', () => {
    const page = popOut()
    expect(page.html().match(/class="card-dot" [^>]*width="14"/g)).toHaveLength(4)
    expect(page.html().match(/class="card-dot" [^>]*aria-hidden="true"/g)).toHaveLength(4) // One image, with one name (C5).
    page.store.switchPreset(EIGHT.id)
    const html = page.html()
    expect(html.match(/class="card-dot" [^>]*width="10"/g)).toHaveLength(8)
    expect(html).toContain('data-many="true"')
  })
})

describe('what slides out (S1, P1, P2, P6)', () => {
  const ROWS = [
    { id: 'a', name: 'Pomodoro', sessions: '4 × 25 min', ticked: true },
    { id: 'b', name: 'Short', sessions: '4 × 15 min', ticked: false },
  ]
  const card = (out: PopOutOut): string =>
    renderToString(<PopOutCard own={new FakePopOutWindow() as unknown as Window} mode="focus" name="" clock="" sessions="" buttons="" bar="" out={out} names="the names" note="the note" />)

  it('it opens with nothing open: both papers are closed, and nothing in them can be reached', () => {
    const html = popOut().html()
    expect(html).toContain('data-rest="true"')
    expect(html.match(/class="popout-paper" data-open="false" data-out="false" inert=""/g)).toHaveLength(2)
    expect(html).toMatch(/aria-label="Preset: Pomodoro" aria-expanded="false" aria-controls="names"/)
    expect(html).toMatch(/aria-label="Notes" aria-expanded="false" aria-controls="notes"/)
  })

  it('with one open it is the small layout at once, and only that one can be reached (L1)', () => {
    for (const [out, open, closed] of [
      ['names', 'names', 'notes'],
      ['notes', 'notes', 'names'],
    ] as const) {
      const html = card(out)
      expect(html).toContain('data-rest="false"')
      // It waits for the window to grow, and takes focus already.
      expect(html).toContain(`<div id="${open}" class="popout-paper" data-open="true" data-out="false">`)
      expect(html).toContain(`<div id="${closed}" class="popout-paper" data-open="false" data-out="false" inert="">`)
    }
    expect(card(null)).toContain('data-rest="true"')
  })

  it('the presets are the rows of the list, the one in use pressed, and nothing else: no pencil, no New preset, no field (P1)', () => {
    const html = renderToStaticMarkup(<PopOutNames ref={createRef()} rows={ROWS} onPick={() => undefined} />)
    expect(html).toMatch(/^<div class="popout-names" role="group" aria-label="Preset"/)
    expect([...html.matchAll(/<button [^>]*aria-pressed="(\w+)"[^>]*>.*?<span class="preset-name"[^>]*>([^<]*)<\/span> <span class="preset-sessions">([^<]*)</g)].map(([, pressed, name, sessions]) => [name, sessions, pressed])).toEqual([
      ['Pomodoro', '4 × 25 min', 'true'],
      ['Short', '4 × 15 min', 'false'],
    ])
    expect(html.match(/<button/g)).toHaveLength(2)
    expect(html).not.toMatch(/<input|<label|New preset|Delete|preset-change|data-changes="true"/)
  })

  it('presets that can’t be read are one line, which describes what has focus then (P6)', () => {
    expect(renderToStaticMarkup(<PopOutNames ref={createRef()} rows={null} onPick={() => undefined} />)).toBe(
      '<div class="popout-names" role="group" aria-label="Preset" aria-describedby="names-unread" tabindex="-1" data-timer-control="" data-preset-control=""><p id="names-unread" class="popout-unread">Presets can&#x27;t be changed right now.</p></div>',
    )
  })

  it('five and a half rows and their space fit into what may slide out, on a touchscreen too (P2)', () => {
    const css = readFileSync(new URL('./PopOut.css', import.meta.url), 'utf8')
    const [, padding] = /\.popout-names \{[^}]*\n {2}padding: (\d+)px;/.exec(css) ?? []
    const [, above, below] = /\.popout-names \{\s*--presets-row: var\(--size-hit\);\s*padding-block: (\d+)px (\d+)px;/.exec(css) ?? []
    expect(5.5 * 40 + 2 * Number(padding)).toBeLessThanOrEqual(MOST_PAPER)
    expect(5.5 * 44 + Number(above) + Number(below)).toBeLessThanOrEqual(MOST_PAPER)
    expect(padding).toBe('6')
  })
})

describe('after an early stop (U1)', () => {
  it('"Not saved" and Undo take the place of the dots and the preset’s name; its status region says the whole sentence', () => {
    const page = popOut({ message: STOPPED })
    const html = page.html()
    expect(html).toMatch(/<span class="popout-not-saved" aria-hidden="true">Not saved<\/span>/)
    expect(page.buttons()).toEqual(['Undo', 'Notes ()', 'Start focus'])
    expect(html).not.toMatch(/card-dots|popout-preset/)
    expect(html).toMatch(/role="status"[^>]*><span><\/span><span>Sessions under 15 minutes aren&#x27;t saved\.<\/span>/)
  })

  it('no other message shows there', () => {
    const page = popOut({ message: messageStep(NO_MESSAGE, { type: 'say', kind: 'preset_deleted', name: 'Short', at: 0 }) })
    expect(page.html()).not.toMatch(/Undo|Deleted/)
  })
})

describe('its status region (C6)', () => {
  it('doesn’t say again what was said before it opened', () => {
    const page = popOut()
    page.store.announce('Short selected')
    expect(page.html()).toMatch(/role="status"[^>]*><span><\/span><span><\/span>/)
  })
})

describe('the note is held by each window (C2, D-178)', () => {
  /** A break with a note and no task name: when it ends, the note goes on following its session only while the cursor is in it. */
  function breakWithNote() {
    const page = popOut()
    page.store.act('start')
    page.passes(25)
    page.store.act('start')
    page.store.setNote('Call Dana')
    return { ...page, follows: () => page.store.getSnapshot().state.follows !== null, ends: () => page.passes(6) }
  }

  it('leaving it in the pop-out, or closing that window, isn’t leaving it in the main one', () => {
    const { store, follows, ends } = breakWithNote()
    store.holdNote(true, 'popout')
    store.holdNote(true, 'card')
    store.holdNote(false, 'popout')
    expect(store.getSnapshot().inNote).toBe(true)
    ends()
    expect(follows()).toBe(true)
    store.holdNote(false, 'card')
    expect(store.getSnapshot().inNote).toBe(false)
    expect(follows()).toBe(false)
  })

  it('and the other way round; a tab that gives the timer away holds none', () => {
    const { store, follows, ends } = breakWithNote()
    store.holdNote(true)
    store.holdNote(true, 'popout')
    store.holdNote(false)
    ends()
    expect(follows()).toBe(true)
    store.unload()
    store.load(null, [POMODORO_PRESET])
    store.holdNote(true, 'card')
    store.holdNote(false, 'card')
    expect(store.getSnapshot().inNote).toBe(false)
  })
})

describe('the message’s countdown, in both windows (U2)', () => {
  it('runs in each while nothing holds it, and not while it is held or gone', () => {
    const own = new FakePopOutWindow()
    const over: string[] = []
    const start = (message: Message) => countDownIn(own, message, (event) => over.push(event.type))
    const shown = messageStep(NO_MESSAGE, { type: 'say', kind: 'stopped_early', at: performance.now() - 7_000 })
    start(shown)
    own.pass(1)
    expect(over).toEqual(['time_up'])
    for (const message of [NO_MESSAGE, messageStep(shown, { type: 'hold', by: 'popout_pointer', at: performance.now() })]) {
      start(message)
      own.pass(60_000)
    }
    const stop = start(shown)
    stop()
    own.pass(60_000)
    expect(over).toEqual(['time_up'])
  })
})

describe('nothing in it asks the main window (C3)', () => {
  const code = (file: string): string => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '')

  it.each(['popout/PopOut.tsx', 'popout/PopOutCard.tsx', 'popout/PopOutPapers.tsx', 'popout/usePopOutSize.ts', 'popout/useKeptFocus.ts', 'pages/NoteField.tsx', 'pages/fieldTyping.ts', 'shell/followTooltips.ts', 'components/swallowNextClick.ts', 'components/useStatusRegion.ts'])(
    '%s: no `window` or `document` but as a default, and no `instanceof`',
    (file) => {
      // `own = window`, `own ?? window` and `document: page` are what it is left out for.
      const others = code(file)
        .split('\n')
        .filter((line) => /(?<![\w.'"-])(?:window|document)\b/.test(line) && !/(?:\?\?|=) window\b|\{ document: page \}/.test(line))
      expect(others).toEqual([])
      expect(code(file)).not.toContain('instanceof')
    },
  )
})

describe('its styles', () => {
  it('win over the card’s by themselves: each rule for one of the card’s parts starts with .popout', () => {
    const css = readFileSync(new URL('./PopOut.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const selectors = [...css.matchAll(/([^{}]+)\{/g)].flatMap(([, list]) => list.split(',').map((one) => one.trim().replace(/\s+/g, ' ')))
    const ofTheCard = selectors.filter((selector) => /\.card-|\.tooltip/.test(selector))
    expect(ofTheCard.length).toBeGreaterThan(8)
    expect(ofTheCard.filter((selector) => !/^\.popout[ [>]/.test(selector))).toEqual([])
  })
})
