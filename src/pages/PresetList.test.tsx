import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DEEP_WORK, POMODORO_PRESET, presetRecord } from '../testing/presets.ts'
import { currentPresets, listView, onePresetView, PRESETS_CLOSED, type PresetsEvent, type PresetsState, presetsStep } from '../timer/presetList.ts'
import { MAX_PRESETS, type Preset } from '../timer/presets.ts'
import { createTimerState } from '../timer/timer.ts'
import { PRESETS_GAP } from './listPlace.ts'
import { PresetList } from './PresetList.tsx'

// Handoff 4.2 and 4.3 (D-195): the list of presets and one of them in its
// place, from a server render, and what the styles say. What is in it, and what
// each press and key does, comes from timer/presetList.ts, with its own tests;
// its size and place, real presses and keys, and where focus goes are checked
// in a browser. The numbers are slice R15's rules.

const SHORT = presetRecord('11111111-1111-4111-8111-111111111111', 'Short', { focusMinutes: 15, shortBreakMinutes: 3, longBreakMinutes: 10, longBreakAfter: 4 }, 2)
const THREE: readonly Preset[] = [POMODORO_PRESET, DEEP_WORK, SHORT]

/** The open list after `events`, with the first preset in use. */
function openList(presets: readonly Preset[] = THREE, { unread = false }: { readonly unread?: boolean } = {}, ...events: PresetsEvent[]): string {
  const context = { state: createTimerState(presets), unread }
  let state: PresetsState = { ...PRESETS_CLOSED, open: true }
  for (const event of events) {
    state = currentPresets(presetsStep(state, event, context).presets, context.state)
  }
  return renderToStaticMarkup(
    <PresetList ref={null} list={listView(context)} one={onePresetView(state, context)} button={{ current: null }} onEvent={() => undefined} onPressBeside={() => undefined} />,
  )
}

const css = (file: string): string => readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
/** What the styles say for exactly this selector, outside any @media or @supports. */
const styleOf = (file: string, selector: string): string => css(file).split('\n}\n').find((rule) => rule.trimStart().startsWith(`${selector} {`)) ?? ''
/** What is in the @media blocks with exactly this condition. */
const media = (file: string, condition: string): string =>
  css(file)
    .split('\n@media ')
    .filter((block) => block.startsWith(`(${condition}) {`))
    .map((block) => block.slice(0, block.indexOf('\n}\n') + 2))
    .join('\n')

describe('the list (L3, L5, L10)', () => {
  it('is a dialog "Presets" with a group "Preset" in it, and no listbox', () => {
    const html = openList()
    expect(html).toMatch(/^<div id="presets" class="presets" popover="manual" role="dialog" aria-label="Presets" tabindex="-1"/)
    expect(html).toContain('<div class="presets-list" role="group" aria-label="Preset">')
    expect(html).not.toMatch(/role="(?:listbox|option)"|aria-describedby/)
  })

  it('a row is two buttons: a pick, called what it shows, pressed for the one in use, and a pencil called "Change Pomodoro"', () => {
    const html = openList()
    expect(html.match(/<button type="button" class="preset-pick has-tooltip" aria-pressed="true">/g)).toHaveLength(1)
    expect(html.match(/<button type="button" class="preset-pick has-tooltip" aria-pressed="false">/g)).toHaveLength(2)
    // No aria-label: its name is its text, with a space between its two parts.
    expect(html).toMatch(/aria-pressed="true"><span class="preset-tick"><svg.*?<\/svg><\/span><span class="preset-name" data-may-be-cut="">Pomodoro<\/span> <span class="preset-sessions">4 × 25 min<\/span><span class="tooltip preset-name-tooltip" aria-hidden="true">Pomodoro<\/span><\/button>/)
    expect([...html.matchAll(/class="preset-change has-tooltip" aria-label="([^"]*)"/g)].map(([, name]) => name)).toEqual(['Change Pomodoro', 'Change Deep work', 'Change Short'])
    // Only the one in use has a tick.
    expect(html.match(/class="preset-tick"><svg/g)).toHaveLength(1)
  })

  it('New preset is under the rows, not among them, and goes at 12', () => {
    const many = (count: number): readonly Preset[] =>
      Array.from({ length: count }, (_, index) => presetRecord(`${String(index).padStart(8, '0')}-1111-4111-8111-111111111111`, `Preset ${index}`, POMODORO_PRESET, index))
    expect(openList(many(MAX_PRESETS - 1))).toMatch(/<\/div><\/div><div class="presets-last"><button type="button" class="presets-add"><svg.*?<\/svg>New preset<\/button><\/div><\/div><\/div>$/)
    expect(openList(many(MAX_PRESETS))).not.toContain('New preset')
  })

  it('is one line while presets can’t be read, which describes it', () => {
    const html = openList(THREE, { unread: true })
    expect(html).toMatch(/role="dialog" aria-label="Presets" aria-describedby="presets-unread" tabindex="-1"/)
    expect(html).toMatch(/><p id="presets-unread" class="presets-unread">Presets can&#x27;t be changed right now.<\/p><\/div>$/)
    expect(styleOf('./PresetList.css', '.presets-unread')).toMatch(/padding: 16px 12px;[^}]*white-space: nowrap;/)
  })
})

describe('one preset in its place (C1, C2, C5)', () => {
  const change: PresetsEvent = { type: 'change', presetId: DEEP_WORK.id }

  it('Back, its name as a field, four numbers, the strip, the line and the trash can, in that order', () => {
    const html = openList(THREE, {}, change)
    const parts = [
      'class="presets-back has-tooltip" aria-label="Back to your presets"',
      'aria-label="Preset name"',
      ...['Focus', 'Short break', 'Sessions', 'Long break'].map((name) => `<div class="presets-number"><span>${name}</span>`),
      'class="presets-strip" aria-hidden="true"',
      '<span aria-hidden="true">2h 10m with breaks</span><span class="visually-hidden">2 hours 10 minutes with breaks</span>',
      'class="presets-delete has-tooltip" aria-label="Delete this preset"',
    ]
    const places = parts.map((part) => html.indexOf(part))
    expect(places).not.toContain(-1)
    expect(places).toEqual(places.toSorted((a, b) => a - b))
    expect(html).toContain('value="Deep work"')
    expect(html).not.toMatch(/preset-pick|presets-add/)
  })

  it('the line has the limits of the number you are in, which it describes', () => {
    const html = openList(THREE, {}, change, { type: 'focus', field: 'focusMinutes' })
    expect(html).toMatch(/<p id="presets-line" class="presets-line"><span aria-hidden="true">15 to 180 minutes.<\/span>/)
    expect(html).toMatch(/<input[^>]*aria-label="Focus"[^>]*aria-describedby="presets-line"/)
  })

  it('the last preset has no trash can', () => {
    expect(openList([POMODORO_PRESET], {}, { type: 'change', presetId: POMODORO_PRESET.id })).not.toContain('presets-delete')
  })
})

describe('sizes and places (N1 to N3, L1, L4, L5, T2, H1)', () => {
  it('the name is 28 px high, pressed over 44, and cut over 150 px; once a session starts it takes no room at once, and fades in 0.3 seconds', () => {
    expect(styleOf('./PresetList.css', '.card-preset')).toMatch(/min-height: 1\.75rem;/)
    expect(styleOf('./PresetList.css', '.card-preset::before')).toMatch(/inset: calc\(\(100% - var\(--size-hit\)\) \/ 2\)/)
    expect(styleOf('./PresetList.css', '.card-preset-text')).toMatch(/max-width: 150px;[^}]*text-overflow: ellipsis;/)
    expect(styleOf('./PresetList.css', ".card-preset[data-shown='false']")).toMatch(/position: absolute;\s*visibility: hidden;\s*opacity: 0;\s*transition:\s*opacity 0\.3s,\s*visibility 0s 0\.3s;/)
  })

  it('the buttons have a line of their own up to 560 px, and from 561 everything is on one, so Start moves no button (N3)', () => {
    const foot = styleOf('./TimerPage.css', '.card-foot')
    expect(foot).toContain('display: flex;')
    expect(foot).not.toContain('flex-wrap')
    expect(media('./TimerPage.css', 'width <= 560px')).toMatch(/\.card-foot \{\s*flex-direction: column;\s*align-items: stretch;\s*\}\s*\.card-sessions \{\s*flex-wrap: wrap;/)
  })

  it('it is 284 px wide, 8 px under the name, with rows of 40 px, 44 for a finger, and shows five and a half', () => {
    const list = styleOf('./PresetList.css', '.presets')
    expect(list).toMatch(/--presets-width: min\(17\.75rem, 100% - var\(--space-7\)\);\s*--presets-row: 2\.5rem;/)
    expect(media('./PresetList.css', 'pointer: coarse')).toMatch(/\.presets \{\s*--presets-row: var\(--size-hit\);/)
    expect(styleOf('./PresetList.css', '.presets-rows')).toMatch(/max-height: calc\(5\.5 \* var\(--presets-row\)\);\s*overflow-y: auto;/)
    expect(PRESETS_GAP).toBe(8)
  })

  it('the pencil shows with the pointer or keyboard focus on its row, and always where there is no mouse (L4)', () => {
    expect(styleOf('./PresetRow.css', '.preset-change')).toContain('opacity: 0;')
    expect(styleOf('./PresetRow.css', '.preset-row:has(:focus-visible) > .preset-change')).toContain('opacity: 1;')
    expect(media('./PresetRow.css', 'hover: hover')).toMatch(/\.preset-row:hover > \.preset-change \{\s*opacity: 1;/)
    expect(media('./PresetRow.css', 'hover: none')).toMatch(/\.preset-change \{[^}]*width: var\(--size-hit\);\s*height: var\(--size-hit\);\s*opacity: 1;/)
  })

  it('the tooltips of a cut name are placed on the window, so none makes the page scroll sideways (T2)', () => {
    expect(css('./PresetList.css')).toMatch(/@supports \(anchor-scope: all\) \{[\s\S]*?\.card-preset-tooltip \{\s*position: fixed;/)
    expect(css('./PresetRow.css')).toMatch(/@supports \(anchor-scope: all\) \{[\s\S]*?\.preset-name-tooltip \{\s*position: fixed;[\s\S]*?\.preset-change-tooltip \{\s*position: fixed;/)
  })
})
