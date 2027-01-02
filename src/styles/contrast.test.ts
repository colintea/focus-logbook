import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// D-58: every text/background token pair must reach WCAG AA contrast (4.5:1)
// in both themes, hover included. D-70: every progress bar fill/track pair
// must reach 3:1, the WCAG minimum for non-text graphics, and so must the
// outlines and the strip under a preset's numbers. D-96: greyed-out (inactive)
// text must stay legible at 3:1, though WCAG sets no minimum for inactive
// controls. D-116, D-185: each part of a Settings switch (track, outline, knob) at 3:1
// (WCAG 1.4.11), and D-187: the outline of the chosen theme. D-124: the darkest shade of History's grid at 3:1 on the
// background. D-156: text gone quiet while a session runs at 3:1, the one
// exception to the 4.5:1. The colors are read from tokens.css itself, so a
// later color change can't quietly make any of them hard to see.
//
// The hover color is see-through: it is laid over the background it shows on
// before anything is measured, as the browser does.

const TEXT_MIN_RATIO = 4.5
const NON_TEXT_MIN_RATIO = 3

const COLOR_TOKENS = [
  'bg',
  'sidebar',
  'surface',
  'paper',
  'text',
  'text-secondary',
  'line',
  'border-strong',
  'hover',
  'accent',
  'accent-strong',
  'on-accent',
  'accent-tint',
  'break',
  'on-break',
  'break-tint',
  'segment',
  'text-inactive',
  // The chosen part of the Light, Dark, Auto control.
  'segment-on',
  // In no pair: listed so they are checked to be defined in both themes. The two icons'
  // own colors (each beside its page's name), the dimming behind the
  // sidebar's panel, and the Last 7 days bars (D-134).
  'today',
  'history',
  'dim',
  'chart-bar',
  // The shades of History's grid (D-124, D-134). Only heat-4 is in a pair (HEAT_CHECKS).
  'heat-0',
  'heat-1',
  'heat-2',
  'heat-3',
  'heat-4',
] as const
type ColorToken = (typeof COLOR_TOKENS)[number]

/** One color, or several laid over each other, the lowest first: ['sidebar', 'hover'] is the hover color over the sidebar. */
type Layers = ColorToken | readonly [ColorToken, ...ColorToken[]]

type Rgb = readonly [number, number, number]

/** A color as tokens.css has it: its channels, and how solid it is, 0 to 1. */
interface Color {
  readonly rgb: Rgb
  readonly alpha: number
}

type Colors = ReadonlyMap<string, Color>

/** One check: two colors as they end up on screen, and the least contrast they may have. */
interface Check {
  readonly name: string
  readonly min: number
  /** Every token it needs. */
  readonly tokens: readonly ColorToken[]
  readonly pair: (colors: Colors, quiet: number) => readonly [Rgb, Rgb]
}

const layersOf = (layers: Layers): readonly ColorToken[] => (typeof layers === 'string' ? [layers] : layers)

/** "hover over sidebar", the highest first, as it is said. */
const nameOf = (layers: Layers): string => [...layersOf(layers)].reverse().join(' over ')

/** `fg` on `bg`, at `min`; `kind` starts the check's name. */
function check(kind: string, fg: Layers, bg: Layers, min: number): Check {
  return {
    name: `${kind} ${nameOf(fg)} on ${nameOf(bg)}`,
    min,
    tokens: [...layersOf(fg), ...layersOf(bg)],
    pair: (colors) => [flatten(colors, fg), flatten(colors, bg)],
  }
}

/** Each of these colors on each of these backgrounds, as it is and with the hover color over it (C3). */
function withHover(foregrounds: readonly ColorToken[], backgrounds: readonly ColorToken[]): Check[] {
  return foregrounds.flatMap((fg) =>
    backgrounds.flatMap((bg) => [check('text', fg, bg, TEXT_MIN_RATIO), check('text', fg, [bg, 'hover'], TEXT_MIN_RATIO)]),
  )
}

/** Text: foreground on background. */
const TEXT_CHECKS: readonly Check[] = [
  ...withHover(['text', 'text-secondary'], ['bg', 'sidebar', 'surface', 'paper']),
  ...withHover(['accent', 'break'], ['bg', 'surface']),
  // The blue note icon while you point at it, on the card and in distraction-free (D-197), and over its box while the note is open.
  ...withHover(['accent-strong'], ['surface', 'bg']),
  // New preset, in the list of presets (handoff 4.3).
  ...withHover(['accent'], ['paper']),
  // The notes (D-178) are among the pairs above: the note and its hint are `text` and `text-secondary` on `paper`, the
  // Notes button `text-secondary` on `surface`, and its icon `accent` there, both with the hover color over it too.
  // So is a finished row (D-179): its name `text` on `bg`, its tag, its start and its note's icon `text-secondary`, with
  // the hover color over it too; open, all of it on `surface`, the name's field with the hover color, and the icon
  // `accent`; and on the `paper` under it the note, Delete (`text-secondary`) and Work on this again (`accent`).
  // And so is the tag list (D-186), all of it on `surface`, with the hover color over it on a row under the mouse or
  // highlighted: names `text`, "No tag" and the limit `text-secondary`, Add and the check `accent`. The tag that opens
  // it is `text-secondary` on the hover color, or `accent` on `accent-tint`, on the card and in an open row alike.
  ...(
    [
      ['accent', 'accent-tint'],
      ['on-accent', 'accent'],
      ['on-break', 'break'],
      ['text', 'segment'],
      ['text-secondary', 'segment'],
      // The theme picked in Settings. The other two are `text-secondary` on `segment`.
      ['text', 'segment-on'],
      // The message at the bottom, the page's colors turned around (handoff 4.11): its words, Undo, and Undo's focus ring.
      ['bg', 'text'],
    ] as const
  ).map(([fg, bg]) => check('text', fg, bg, TEXT_MIN_RATIO)),
]

/** Progress bar: fill on track, focus then break (D-70). */
const FILL_TRACK_CHECKS: readonly Check[] = [
  check('fill/track', 'accent', 'accent-tint', NON_TEXT_MIN_RATIO),
  check('fill/track', 'break', 'break-tint', NON_TEXT_MIN_RATIO),
]

/** The strip under a preset's numbers, one round to scale: its focus sessions are `accent` on `paper`, checked as text above. */
const STRIP_CHECKS: readonly Check[] = [check('strip', 'break', 'paper', NON_TEXT_MIN_RATIO)]

/** Outlines: empty dots, field borders, a switch that's off (D-165), a minus or plus at its limit (D-177). */
const OUTLINE_CHECKS: readonly Check[] = (['bg', 'sidebar', 'surface', 'paper'] as const).map((bg) =>
  check('outline', 'border-strong', bg, NON_TEXT_MIN_RATIO),
)

/** What is greyed out on the page (D-96): the grid's arrows. */
const INACTIVE_CHECKS: readonly Check[] = [
  check('inactive', 'text-inactive', 'bg', NON_TEXT_MIN_RATIO),
]

/**
 * The two switches in Settings (D-116, D-185): each part against what is
 * around it, at 3:1, the WCAG 1.4.11 minimum for the parts of a control. The
 * ring and the knob of one that can't be changed, and an off track, are
 * `border-strong` on `bg`, checked as an outline above.
 */
const SWITCH_CHECKS: readonly Check[] = [
  check('switch on: track against the background', 'accent', 'bg', NON_TEXT_MIN_RATIO),
  check('switch on: knob on the track', 'on-accent', 'accent', NON_TEXT_MIN_RATIO),
  check('switch off: knob on the track', 'on-accent', 'border-strong', NON_TEXT_MIN_RATIO),
]

/** The outline around the chosen theme when the system asks for more contrast (D-187): inside its edge, so on the part itself, and against the control around it. */
const CHOSEN_THEME_CHECKS: readonly Check[] = (['segment-on', 'segment'] as const).map((bg) => check('chosen theme: outline', 'text', bg, NON_TEXT_MIN_RATIO))

/**
 * History's grid (D-124, D-134): its darkest shade against the background, at
 * the non-text 3:1. The lighter steps (heat-0 to heat-3) are left unchecked
 * on purpose: every day's time is also available as text, its name and its
 * tooltip (D-126), so a shade is never the only way to tell it (WCAG 1.4.1).
 */
const HEAT_CHECKS: readonly Check[] = [check('heat map darkest shade', 'heat-4', 'bg', NON_TEXT_MIN_RATIO)]

/**
 * Text gone quiet while a session runs (D-156), at 3:1. It turns
 * text-secondary, and everything but the card fades to the quiet opacity over
 * the page. The sidebar fades as a whole, so its own fill, and its selected
 * row's, are mixed into the page as the text is.
 */
const QUIET_PLACES: readonly (readonly [place: string, on: Layers, ink?: ColorToken])[] = [
  ['on the background', 'bg'],
  ['inside the sidebar', 'sidebar'],
  ["on the sidebar's selected row", ['sidebar', 'hover']],
  // An open row in the Finished list, and what slid out from under it. On a break, Work on this again is there too.
  ['on an open row', 'surface'],
  ["on an open row's paper", 'paper'],
  ["on an open row, its note's icon", 'surface', 'accent'],
  ["on an open row's paper, Work on this again", 'paper', 'accent'],
]

/** A key in Settings that does nothing while the shortcuts are off, and what it does (D-187): they fade to the same opacity. */
const FADED_KEYS: typeof QUIET_PLACES = [
  ['on a faded key', 'surface', 'text'],
  ['beside a faded key', 'bg'],
]

const QUIET_CHECKS: readonly Check[] = [...QUIET_PLACES, ...FADED_KEYS].map(([place, layers, ink = 'text-secondary']) => ({
  name: `quiet text ${place}`,
  min: NON_TEXT_MIN_RATIO,
  tokens: [ink, 'bg', ...layersOf(layers)],
  pair: (colors, quiet) => {
    const page = flatten(colors, 'bg')
    return [
      layOver({ rgb: flatten(colors, ink), alpha: quiet }, page),
      layOver({ rgb: flatten(colors, layers), alpha: quiet }, page),
    ]
  },
}))

const CHECKS = [
  ...TEXT_CHECKS,
  ...HEAT_CHECKS,
  ...FILL_TRACK_CHECKS,
  ...STRIP_CHECKS,
  ...OUTLINE_CHECKS,
  ...INACTIVE_CHECKS,
  ...SWITCH_CHECKS,
  ...CHOSEN_THEME_CHECKS,
  ...QUIET_CHECKS,
]

const THEME_SELECTORS = {
  light: ':root',
  dark: ':root[data-theme="dark"]',
}

/** WCAG relative luminance of an sRGB color. */
function luminance([r, g, b]: Rgb): number {
  const linear = (channel: number) => {
    const c = channel / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/** WCAG contrast ratio, from 1 (no contrast) to 21 (black on white). */
function contrastRatio(a: Rgb, b: Rgb): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (lighter + 0.05) / (darker + 0.05)
}

/** `top` laid over a solid `base`, as the browser mixes them. */
function layOver(top: Color, base: Rgb): Rgb {
  const mix = (channel: 0 | 1 | 2) => top.rgb[channel] * top.alpha + base[channel] * (1 - top.alpha)
  return [mix(0), mix(1), mix(2)]
}

/** The color these layers show as. The lowest one must be solid. */
function flatten(colors: Colors, layers: Layers): Rgb {
  const [base, ...rest] = layersOf(layers).map((token) => {
    const color = colors.get(token)
    if (color === undefined) {
      throw new Error(`--color-${token} is missing`)
    }
    return color
  })
  if (base.alpha !== 1) {
    throw new Error(`${nameOf(layers)}: the lowest color is see-through`)
  }
  return rest.reduce<Rgb>((under, color) => layOver(color, under), base.rgb)
}

/** "#1C1F26" or "rgba(30, 38, 60, 0.065)"; null for anything else. */
function parseColor(value: string): Color | null {
  if (/^#[0-9a-f]{6}$/i.test(value)) {
    const number = Number.parseInt(value.slice(1), 16)
    return { rgb: [(number >> 16) & 255, (number >> 8) & 255, number & 255], alpha: 1 }
  }
  const match = /^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(0|1|0?\.\d+)\s*\)$/i.exec(value)
  if (match === null) {
    return null
  }
  const [r, g, b, alpha] = match.slice(1).map(Number)
  return { rgb: [r, g, b], alpha }
}

/** The custom properties declared in one selector's rule in the CSS, by name without the dashes. */
function readTokens(css: string, selector: string): Map<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // The selector must start a rule: at the top of the file or after a closing brace.
  const rule = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css)
  return new Map([...(rule?.[1] ?? '').matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+?)\s*;/gi)].map(([, name, value]) => [name, value]))
}

/** The --color-* tokens declared in one selector's rule, those that are a color the test can read. */
function readColorTokens(css: string, selector: string): Map<string, Color> {
  const colors = new Map<string, Color>()
  for (const [name, value] of readTokens(css, selector)) {
    const color = name.startsWith('color-') ? parseColor(value) : null
    if (color !== null) {
      colors.set(name.slice('color-'.length), color)
    }
  }
  return colors
}

const tokensCss = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

describe('contrastRatio', () => {
  it('gives 21:1 for black on white and 1:1 for a color on itself', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5)
    expect(contrastRatio([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 5)
    expect(contrastRatio([75, 79, 209], [75, 79, 209])).toBe(1)
  })
})

describe('see-through colors', () => {
  it('reads a 6-digit hex color as solid, an rgba() color with its opacity, and nothing else', () => {
    expect(parseColor('#1C1F26')).toEqual({ rgb: [28, 31, 38], alpha: 1 })
    expect(parseColor('rgba(30, 38, 60, 0.065)')).toEqual({ rgb: [30, 38, 60], alpha: 0.065 })
    expect(parseColor('rgba(30,38,60,.065)')).toEqual({ rgb: [30, 38, 60], alpha: 0.065 })
    expect(parseColor('#fff')).toBeNull()
    expect(parseColor('var(--color-bg)')).toBeNull()
  })

  it('mixes one into the background under it', () => {
    expect(layOver({ rgb: [0, 0, 0], alpha: 0.5 }, [255, 255, 255])).toEqual([127.5, 127.5, 127.5])
    expect(layOver({ rgb: [200, 100, 0], alpha: 0.25 }, [0, 100, 200])).toEqual([50, 100, 150])
    expect(layOver({ rgb: [200, 100, 0], alpha: 0 }, [1, 2, 3])).toEqual([1, 2, 3])
    expect(layOver({ rgb: [200, 100, 0], alpha: 1 }, [1, 2, 3])).toEqual([200, 100, 0])
  })

  it('lays them in order, the lowest first, and never starts from a see-through one', () => {
    const colors: Colors = new Map([
      ['bg', { rgb: [255, 255, 255], alpha: 1 }],
      ['hover', { rgb: [0, 0, 0], alpha: 0.2 }],
    ])
    expect(flatten(colors, ['bg', 'hover'])).toEqual([204, 204, 204])
    expect(() => flatten(colors, 'hover')).toThrow('the lowest color is see-through')
  })
})

describe('the quiet opacity', () => {
  it('is 1 in both themes when the system asks for more contrast (D-156)', () => {
    const more = /@media \(prefers-contrast: more\) \{([\s\S]*?\})\s*\}/.exec(tokensCss)
    const [selectors, body] = (more?.[1] ?? '').split('{')
    // Both selectors: the dark theme's own rule would win over a plain :root.
    expect(selectors.split(',').map((selector) => selector.trim())).toEqual([THEME_SELECTORS.light, THEME_SELECTORS.dark])
    expect(body).toMatch(/--opacity-quiet:\s*1;/)
    // After both themes, so it wins over them.
    expect(more?.index).toBeGreaterThan(tokensCss.lastIndexOf('--color-'))
  })
})

describe.each(Object.entries(THEME_SELECTORS))('%s theme', (theme, selector) => {
  const colors = readColorTokens(tokensCss, selector)
  const quiet = Number(readTokens(tokensCss, selector).get('opacity-quiet'))

  it(`defines every color token as a hex or rgba value in ${selector}`, () => {
    const missing = COLOR_TOKENS.filter((token) => !colors.has(token)).map((token) => `--color-${token}`)
    expect(missing, `${theme} theme: missing, or not a 6-digit hex or rgba() value: ${missing.join(', ')}`).toEqual([])
  })

  it('has only the hover colors and the dimming see-through', () => {
    expect([...colors].filter(([, color]) => color.alpha !== 1).map(([token]) => token)).toEqual(['hover', 'dim', 'heat-0'])
  })

  it('fades to a quiet opacity between 0 and 1', () => {
    expect(quiet).toBeGreaterThan(0)
    expect(quiet).toBeLessThan(1)
  })

  for (const { name, min, tokens, pair } of CHECKS) {
    const missing = tokens.filter((token) => !colors.has(token))
    const ratio = missing.length === 0 ? contrastRatio(...pair(colors, quiet)) : Number.NaN

    it(`${name}: ${ratio.toFixed(2)}:1 (at least ${min}:1)`, () => {
      expect(missing, `${theme} theme: ${name} can't be checked, a color is missing`).toEqual([])
      expect(ratio, `${theme} theme: ${name} is ${ratio.toFixed(2)}:1, below ${min}:1`).toBeGreaterThanOrEqual(min)
    })
  }
})
