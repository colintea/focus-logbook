import { renderToString } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DEEP_WORK, DEEP_WORK_LENGTHS, POMODORO_AND_DEEP_WORK, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { POMODORO_ID } from '../timer/defaults.ts'
import { PRESET_WORDS } from '../timer/presets.ts'
import { type PresetEditor, presetEditorView, type PresetEvent, presetRow, presetStep } from '../timer/presetScreen.ts'
import { createTimerState, pauseTimer, startTimer, stopFocus, type TimerState } from '../timer/timer.ts'
import { PresetRow } from './PresetRow.tsx'

// The chip row and the editor as the page renders them (D-96 to D-98). These
// tests run in Node without a DOM (D-69): focus, keys, the tooltips showing
// on hover and keyboard focus, and the editor's place are checked in a
// headless browser.

const T0 = Date.parse('2026-12-10T14:00:00Z')
const ctx = (minutes: number) => ({ now: T0 + minutes * 60_000, timeZone: 'America/Toronto', newId: () => 'unused' })

const READY = createTimerState(POMODORO_AND_DEEP_WORK)
const RUNNING = startTimer(READY, ctx(0)).state
const BREAK_PAUSED = pauseTimer(startTimer(stopFocus(RUNNING, ctx(20)).state, ctx(21)).state, ctx(22)).state

function render(state: TimerState, editor: PresetEditor | null = null): string {
  return renderToString(
    <PresetRow
      ref={{ current: null }}
      row={presetRow(state)}
      editor={editor}
      editorView={editor === null ? null : presetEditorView(editor, state)}
      onEvent={() => undefined}
    />,
  )
}

/** The editor after `events`, from closed. */
function editorAfter(state: TimerState, ...events: PresetEvent[]): PresetEditor | null {
  return events.reduce<PresetEditor | null>((editor, event) => presetStep(editor, event, state).editor, null)
}

/** The opening tag of the element with this id. */
function tagWithId(html: string, id: string): string {
  const match = new RegExp(`<[a-z0-9]+ [^>]*id="${id}"[^>]*>`).exec(html)
  expect(match, id).not.toBeNull()
  return match?.[0] ?? ''
}

describe('the chip row (D-96, D-97)', () => {
  it('is a group labelled "Presets": toggle buttons named in words, the selected one pressed with its pencil, + Preset last', () => {
    const html = render(READY)
    expect(html).toMatch(/^<div class="preset-row" role="group" aria-label="Presets" data-timer-control="">/)
    expect(html).toContain(
      '<button type="button" class="preset-chip-button has-tooltip" aria-label="Pomodoro, 25 minute focus, 5 minute break" aria-pressed="true">Pomodoro · 25 / 5</button>',
    )
    expect(html).toContain(
      '<button type="button" class="preset-chip-button has-tooltip" aria-label="Deep work, 50 minute focus, 10 minute break" aria-pressed="false">Deep work · 50 / 10</button>',
    )
    expect(html).toContain('aria-label="Edit the Pomodoro preset"')
    expect(html.match(/class="preset-pencil/g)).toHaveLength(1)
    expect(html.indexOf('preset-pencil')).toBeLessThan(html.indexOf('Deep work · 50 / 10'))
    expect(html.indexOf('class="preset-add')).toBeGreaterThan(html.indexOf('Deep work · 50 / 10'))
    // Active: nothing greyed, and the pencil's tooltip is "Edit preset".
    expect(html).not.toContain('aria-disabled')
    expect(html).toContain('<span id="preset-pencil-tooltip" class="tooltip" aria-hidden="true">Edit preset</span>')
  })

  it.each([
    ['a running focus session', RUNNING, PRESET_WORDS.focusUnderWay],
    ['a paused break', BREAK_PAUSED, PRESET_WORDS.breakUnderWay],
  ] as const)('during %s: every chip, the pencil and + Preset are greyed but focusable, each described by its tooltip', (_name, state, words) => {
    const html = render(state)
    expect(html).not.toMatch(/ disabled=""/)
    for (const id of [`preset-chip-tooltip-${POMODORO_ID}`, `preset-chip-tooltip-${DEEP_WORK.id}`, 'preset-pencil-tooltip', 'preset-add-tooltip']) {
      expect(tagWithId(html, id)).toBe(`<span id="${id}" class="tooltip" aria-hidden="true">`)
      expect(html).toContain(`<span id="${id}" class="tooltip" aria-hidden="true">${words}</span>`)
      expect(html).toContain(`aria-disabled="true" aria-describedby="${id}"`)
    }
    expect(html.match(/data-greyed="true"/g)).toHaveLength(3)
  })

  it('+ Preset is named "New preset": the visible text stays "+ Preset", with the "+" hidden from screen readers (D-97)', () => {
    const html = render(READY)
    const button = /<button [^>]*class="preset-add[^"]*"[^>]*>(.*?)<\/button>/.exec(html)
    expect(button).not.toBeNull()
    const [tag, content] = [button?.[0] ?? '', button?.[1] ?? '']
    expect(tag).toContain(' aria-label="New preset"')
    expect(content).toMatch(/^<span aria-hidden="true">\+<\/span> (<!-- -->)?Preset$/)
    // Greyed, it keeps the name, and its tooltip is still linked.
    const greyed = /<button [^>]*class="preset-add[^"]*"[^>]*>/.exec(render(RUNNING))?.[0] ?? ''
    expect(greyed).toContain(' aria-label="New preset" aria-disabled="true" aria-describedby="preset-add-tooltip"')
  })

  it.each([
    ['ready', READY],
    ['a running focus session', RUNNING],
  ] as const)('%s: the whole row carries data-timer-control, so focus on a chip, the pencil or + Preset counts as on the timer (D-99)', (_name, state) => {
    const html = render(state)
    // With the editor closed the row is all there is: one element, marked, holding every chip, the pencil and + Preset.
    expect(html).toMatch(/^<div class="preset-row" [^>]*data-timer-control="">/)
    // The first element closes only at the very end: everything else is inside it.
    let depth = 0
    let closedAt = -1
    for (const tag of html.matchAll(/<(\/?)div\b[^>]*>/g)) {
      depth += tag[1] === '/' ? -1 : 1
      if (depth === 0) {
        closedAt = tag.index + tag[0].length
        break
      }
    }
    expect(closedAt).toBe(html.length)
    expect(html.match(/class="preset-chip-button/g)).toHaveLength(2)
    expect(html.match(/class="preset-pencil/g)).toHaveLength(1)
    expect(html.match(/class="preset-add/g)).toHaveLength(1)
  })

  it('with 12 presets, + Preset is greyed with "You can have up to 12 presets."', () => {
    const presets = [
      POMODORO_PRESET,
      ...Array.from({ length: 11 }, (_, index) =>
        presetRecord(`00000000-0000-4000-8000-0000000000${10 + index}`, `Preset ${index + 2}`, DEEP_WORK_LENGTHS, index + 1),
      ),
    ]
    const html = render(createTimerState(presets))
    expect(html).toContain('<span id="preset-add-tooltip" class="tooltip" aria-hidden="true">You can have up to 12 presets.</span>')
    expect(html.match(/aria-disabled="true"/g)).toHaveLength(1)
  })
})

describe('the editor (D-92, D-98)', () => {
  it('"Edit preset": a wide dialog titled by its heading, the name on top, the four lengths with units and ranges, Delete preset, Cancel, Save preset', () => {
    const html = render(READY, editorAfter(READY, { type: 'open_edit' }))
    expect(tagWithId(html, 'preset-editor')).toBe(
      '<div id="preset-editor" class="popover-dialog preset-editor" data-variant="wide" popover="manual" role="dialog" aria-modal="true" aria-labelledby="preset-editor-title" tabindex="-1">',
    )
    expect(html).toContain('<h2 id="preset-editor-title" class="popover-title">Edit preset</h2>')
    const order = ['Name', 'value="Pomodoro"', 'Focus', '15–180 min', 'Short break', '1–30 min', 'Long break', '5–60 min', 'Long break after', '2–8 sessions']
    const positions = order.map((text) => html.indexOf(text))
    expect(positions.every((position) => position > 0)).toBe(true)
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
    expect(html.match(/>min</g)).toHaveLength(3)
    expect(html).toContain('>sessions<')
    const del = html.indexOf('>Delete preset<')
    const cancel = html.indexOf('>Cancel<')
    const save = html.indexOf('>Save preset<')
    expect(del).toBeGreaterThan(positions.at(-1) ?? 0)
    expect(cancel).toBeGreaterThan(del)
    expect(save).toBeGreaterThan(cancel)
    // No close button: Cancel and Esc already close it (D-98).
    expect(html).not.toContain('Close')
  })

  it('"New preset": an empty name, 25 / 5 / 15 after 4, and no Delete preset', () => {
    const html = render(READY, editorAfter(READY, { type: 'open_new' }))
    expect(html).toContain('<h2 id="preset-editor-title" class="popover-title">New preset</h2>')
    expect(tagWithId(html, 'preset-field-name')).toContain('value=""')
    expect(tagWithId(html, 'preset-field-focusMinutes')).toContain('value="25"')
    expect(tagWithId(html, 'preset-field-shortBreakMinutes')).toContain('value="5"')
    expect(tagWithId(html, 'preset-field-longBreakMinutes')).toContain('value="15"')
    expect(tagWithId(html, 'preset-field-longBreakAfter')).toContain('value="4"')
    expect(html).not.toContain('Delete preset')
  })

  it('no Delete preset for the only preset', () => {
    const only = createTimerState([POMODORO_PRESET])
    expect(render(only, editorAfter(only, { type: 'open_edit' }))).not.toContain('Delete preset')
  })

  it('each message under its own field: the range line becomes the length’s message, and the name gets its own line', () => {
    const editor = editorAfter(
      READY,
      { type: 'open_new' },
      { type: 'field', field: 'focusMinutes', text: '14' },
      { type: 'field', field: 'longBreakAfter', text: '9' },
      { type: 'save' },
    )
    const html = render(READY, editor)
    expect(tagWithId(html, 'preset-field-name')).toContain('aria-invalid="true" aria-describedby="preset-hint-name"')
    expect(html).toContain('<p id="preset-hint-name" class="preset-hint" data-error="true">Enter a name</p>')
    expect(html).toContain('<p id="preset-hint-focusMinutes" class="preset-hint" data-error="true">At least 15 min</p>')
    expect(html).toContain('<p id="preset-hint-shortBreakMinutes" class="preset-hint" data-error="false">1–30 min</p>')
    expect(html).toContain('<p id="preset-hint-longBreakAfter" class="preset-hint" data-error="true">At most 8 sessions</p>')
    expect(html).toContain('<p class="visually-hidden" role="alert">Name: Enter a name</p>')
  })

  it('the delete confirmation replaces the buttons: "Delete Pomodoro?" with Keep first, and the rest of the editor inert', () => {
    const html = render(READY, editorAfter(READY, { type: 'open_edit' }, { type: 'ask_delete' }))
    expect(html).toContain('<div class="popover-body" inert="">')
    expect(html).toContain(
      '<div class="popover-actions popover-question" role="group" aria-labelledby="preset-editor-question"><p id="preset-editor-question" class="popover-question-text">Delete Pomodoro?</p>',
    )
    expect(html.indexOf('>Keep<')).toBeLessThan(html.indexOf('>Delete<'))
    expect(html).not.toContain('Save preset')
    expect(html).not.toContain('Delete preset')
  })
})
