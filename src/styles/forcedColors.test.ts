import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Slice R12: the system's own high-contrast colors (forced-colors: active; spec
// 6.3, D-190). The browser replaces every background there and drops every
// shadow and gradient. How it all looks, that nothing moves (H6) and that every
// control has its ring (H5) is checked in a browser; this reads the stylesheets,
// so an edge, a fill or a mark can't go quietly. The numbers in the names (H1 to
// H8) are the checks in the slice's plan.

const SRC = new URL('../', import.meta.url)
const MEDIA = /@media \(forced-colors: active\) \{([\s\S]*?)\n\}/g

/** What each selector gets with high-contrast colors: its declarations, by file. */
const FORCED = globSync('**/*.css', { cwd: SRC }).flatMap((name) => {
  const file = name.replaceAll('\\', '/')
  const css = readFileSync(new URL(file, SRC), 'utf8').replaceAll('\r\n', '\n').replace(/\/\*[\s\S]*?\*\//g, '')
  return [...css.matchAll(MEDIA)].flatMap(([, block]) =>
    [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selectors, body]) => ({
      file,
      selectors: selectors.split(/,(?![^()]*\))/).map((selector) => selector.trim().replace(/\s+/g, ' ')),
      style: Object.fromEntries(
        body.split(';').flatMap((line) => {
          const colon = line.indexOf(':')
          return colon === -1 ? [] : [[line.slice(0, colon).trim(), line.slice(colon + 1).trim().replace(/\s+/g, ' ')]]
        }),
      ) as Record<string, string>,
    })),
  )
})

/** Everything a selector gets, its rules in the order they are in. */
function forced(selector: string): Record<string, string> {
  return Object.assign({}, ...FORCED.filter(({ selectors }) => selectors.includes(selector)).map(({ style }) => style)) as Record<string, string>
}

const EDGE = { outline: '1px solid CanvasText', 'outline-offset': '-1px' }

describe('high-contrast colors', () => {
  it.each([
    ['the card', '.card'],
    ['the notes', ".timer > .notes:is([data-shows='edge'], [data-shows='open'])"],
    ['the list of presets', '.presets:not(:focus-visible)'],
    ['a preset’s row being dragged', '.presets-rows > [data-held]'],
    ['an open finished row', ".finished-row[data-open='true'] > .finished-top::before"],
    ['its paper', ".finished-row[data-open='true'] > .finished-paper"],
    ['Just this once', '.just-once'],
    ['the menu in distraction-free', '.bare-menu'],
    ['the note in distraction-free', '.bare .notes-text'],
    ['the tag list', '.tag-picker:not(:focus-visible)'],
    ['the tag page’s menu', '.tag-menu'],
    ['the message at the bottom', '.message'],
    ['a tooltip', '.tooltip'],
    ['a day’s tooltip', '.heat-tooltip[popover]'],
    ['the pop-out’s card', '.popout-card'],
    ['the pop-out’s paper', '.popout-paper'],
  ])('%s has an edge, inside its box (H1, H6)', (_, selector) => {
    expect(forced(selector)).toEqual(EDGE)
  })

  it('the sidebar’s edge is around it, so only the side towards the page shows (H1)', () => {
    expect(forced('.sidebar')).toEqual({ outline: '1px solid CanvasText' })
  })

  it.each(['.card-primary', '.message-card-button'])('%s has its edge as a shadow, and leaves the outline to the ring (H1, H5)', (selector) => {
    expect(forced(selector)).toEqual({ 'background-color': 'ButtonFace', 'box-shadow': 'inset 0 0 0 1px ButtonText', color: 'ButtonText', 'forced-color-adjust': 'none' })
  })

  it.each(['.card-tag', ".card-tag[data-chosen='true']", '.row-tag', ".row-tag[data-chosen='true']"])('%s has its edge as a shadow too, on the card and in an open row, chosen or not (D-191)', (selector) => {
    expect(forced(selector)).toEqual({ 'background-color': 'ButtonFace', 'box-shadow': 'inset 0 0 0 1px ButtonText', color: 'ButtonText', 'forced-color-adjust': 'none' })
  })

  it('the bar is filled on a track with an edge (H2)', () => {
    expect(forced('.card-bar')).toEqual({ outline: '1px solid CanvasText' })
    expect(forced('.card-bar-fill')).toEqual({ 'background-color': 'Highlight' })
  })

  it('the last 7 days are filled, an empty one too, and today’s in Highlight (H2)', () => {
    expect(forced('.history-bar')).toEqual({ 'background-color': 'CanvasText' })
    // As specific as the rule for an empty day with normal colors, which would win otherwise.
    expect(forced(".history-bar-day .history-bar[data-empty='true']")).toEqual({ 'background-color': 'CanvasText' })
    expect(forced(".history-bar-day[data-today='true'] .history-bar:not([data-empty='true'])")).toEqual({ 'background-color': 'Highlight' })
  })

  it('the tick alone marks the preset in use in its list (H3, D-195)', () => {
    expect(FORCED.flatMap(({ selectors }) => selectors).filter((selector) => /\.preset-(?:pick|name|tick)/.test(selector))).toEqual([])
  })

  it('the strip under a preset is filled, its breaks too (H2)', () => {
    expect(forced('.presets-strip > i')).toEqual({ 'background-color': 'CanvasText' })
    expect(forced(".presets-strip > i[data-kind='break']")).toEqual({ 'background-color': 'CanvasText' })
  })

  it('what is chosen has 2 px of Highlight inside its box (H3)', () => {
    const mark = { outline: '2px solid Highlight', 'outline-offset': '-2px' }
    expect(forced(".tag-picker-option[aria-selected='true']")).toEqual(mark)
    expect(forced(".popout-pick[aria-pressed='true']")).toMatchObject({ 'box-shadow': 'inset 0 0 0 2px Highlight', 'forced-color-adjust': 'none' })
    for (const current of [".sidebar-row[aria-current='page']", ".sidebar-settings[aria-current='page']"]) {
      expect(forced(`${current}::after`)).toMatchObject({ inset: '0', border: '2px solid Highlight' })
      // Their ring is inside too: it goes where the mark was.
      expect(forced(`${current}:focus-visible::after`)).toEqual({ inset: '3px' })
    }
  })

  it('every square of the grid has an edge, and fills up from the bottom by its level (H4)', () => {
    expect(forced('.heat-day[data-level]')).toEqual({
      background: 'linear-gradient(CanvasText, CanvasText) bottom / 100% 0 no-repeat Canvas',
      'box-shadow': 'inset 0 0 0 1px CanvasText',
      'forced-color-adjust': 'none',
    })
    expect([0, 1, 2, 3, 4].map((level) => forced(`.heat-day[data-level='${level}']`)['background-size'])).toEqual([undefined, '100% 25%', '100% 50%', '100% 75%', '100% 100%'])
  })

  it('the ring is in the color of the text, and there where it is only a shadow or a color otherwise (H5)', () => {
    expect(forced(':focus-visible')).toEqual({ 'outline-color': 'CanvasText' })
    expect(forced('.heat-day:focus-visible')).toMatchObject({ outline: '3px solid CanvasText' })
    expect(forced('.finished-name-field:focus-within')).toMatchObject({ outline: '2px solid CanvasText' })
    expect(forced('.sidebar-field')).toMatchObject({ outline: '2px solid CanvasText' })
  })

  it('no control has an outline as its edge, where its ring would be (H5)', () => {
    const outlined = FORCED.filter(({ style }) => 'outline' in style).flatMap(({ selectors }) => selectors)
    const controls = ['.card-primary', '.card-tag', '.row-tag', '.message-card-button', '.sidebar-row', '.sidebar-settings', '.popout-pick', '.heat-day']
    expect(outlined.filter((selector) => controls.some((control) => selector.startsWith(control)) && !selector.includes(':focus-visible'))).toEqual([])
  })

  it('nothing takes up space it doesn’t have otherwise (H6)', () => {
    const takes = /^(?:border|padding|margin|width|height|min-|max-|font|display|gap)/
    const found = FORCED.flatMap(({ file, selectors, style }) => Object.keys(style).filter((name) => takes.test(name)).map((name) => `${file}: ${selectors.join(', ')}: ${name}`))
    // The mark of the page you're on is laid over its row.
    const mark = "shell/Sidebar.css: .sidebar-row[aria-current='page']::after, .sidebar-settings[aria-current='page']::after"
    expect(found).toEqual([`${mark}: border`, `${mark}: border-radius`])
    expect(forced(".sidebar-row[aria-current='page']::after")).toMatchObject({ position: 'absolute' })
  })

  it('nothing goes quiet (H7)', () => {
    expect(forced(':root')).toEqual({ '--opacity-quiet': '1' })
    expect(forced(':root[data-theme="dark"]')).toEqual({ '--opacity-quiet': '1' })
    const fading = readFileSync(new URL('shell/useFading.ts', SRC), 'utf8')
    expect(fading).toContain("'(prefers-contrast: more), (forced-colors: active)'")
  })

  it('only the system’s own colors, and no token (H8)', () => {
    const SYSTEM = new Set(['Canvas', 'CanvasText', 'ButtonFace', 'ButtonText', 'Highlight', 'HighlightText', 'GrayText'])
    const colored = FORCED.flatMap(({ file, selectors, style }) =>
      Object.entries(style)
        .filter(([name]) => /color|background|border$|outline$|shadow/.test(name) && !['forced-color-adjust', 'background-size'].includes(name))
        .map(([name, value]) => ({ where: `${file}: ${selectors[0]}: ${name}: ${value}`, words: value.match(/#\w+|--[\w-]+|(?:rgba?|hsla?|color-mix|var)\(|\b[A-Z]\w+/g) ?? [], value })),
    )
    expect(colored.length).toBeGreaterThan(30)
    expect(colored.filter(({ words, value }) => value !== 'none' && (words.length === 0 || words.some((word) => !SYSTEM.has(word)))).map(({ where }) => where)).toEqual([])
  })
})
