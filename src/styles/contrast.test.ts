import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// D-58: every text/background token pair must reach WCAG AA contrast (4.5:1)
// in both themes. D-70: every progress bar fill/track pair must reach 3:1,
// the WCAG minimum for non-text graphics. D-96: greyed-out (inactive) chips
// must stay legible at 3:1: WCAG sets no minimum for inactive controls, but
// they still say which preset is in use. D-116: each part of a Settings
// switch (track, outline, knob) at 3:1 (WCAG 1.4.11). D-124: the heat map's
// darkest shade at 3:1 on the background. The colors are read
// from tokens.css itself, so a later color change can't quietly make text,
// the progress bar, the greyed chips or a switch hard to see.

const TEXT_MIN_RATIO = 4.5
const NON_TEXT_MIN_RATIO = 3

const COLOR_TOKENS = [
  'bg',
  'surface',
  'text',
  'text-secondary',
  'line',
  'border-strong',
  'accent',
  'on-accent',
  'accent-tint',
  'break',
  'on-break',
  'break-tint',
  'chip-selected-bg',
  'chip-selected-text',
  'text-inactive',
  'chip-selected-inactive-bg',
  // In no pair (the Last 7 days bars, D-134): listed so it is checked to be defined in both themes.
  'chart-bar',
  // The heat map's shades (D-124, D-134). Only heat-4 is in a pair (HEAT_PAIRS).
  'heat-0',
  'heat-1',
  'heat-2',
  'heat-3',
  'heat-4',
] as const
type ColorToken = (typeof COLOR_TOKENS)[number]

/** Text: foreground on background. */
const TEXT_PAIRS: ReadonlyArray<readonly [ColorToken, ColorToken]> = [
  ['text', 'bg'],
  ['text', 'surface'],
  ['text-secondary', 'bg'],
  ['text-secondary', 'surface'],
  ['accent', 'bg'],
  ['on-accent', 'accent'],
  ['accent', 'accent-tint'],
  ['break', 'bg'],
  ['on-break', 'break'],
  ['chip-selected-text', 'chip-selected-bg'],
  // The tag pill with a tag chosen, and its hover and open fill (D-101).
  ['text', 'line'],
  ['text', 'border-strong'],
  // The tag picker's rows on its surface, and on the highlight (D-101): a tag,
  // "No tag" and the Create row.
  ['accent', 'surface'],
  ['text', 'accent-tint'],
  ['text-secondary', 'accent-tint'],
]

/** Progress bar: fill on track, focus then break (D-70). */
const FILL_TRACK_PAIRS: ReadonlyArray<readonly [ColorToken, ColorToken]> = [
  ['accent', 'accent-tint'],
  ['break', 'break-tint'],
]

/** Greyed-out chips while presets can't change (D-96): their text on the page, and the selected chip's text on its greyed fill. */
const INACTIVE_PAIRS: ReadonlyArray<readonly [ColorToken, ColorToken]> = [
  ['text-inactive', 'bg'],
  ['chip-selected-text', 'chip-selected-inactive-bg'],
]

/**
 * The Settings page's switches (D-116): each part of the control against
 * what is around it, at 3:1, the WCAG 1.4.11 minimum for the parts of a
 * control. Named by part, so a failure says which one.
 */
const SWITCH_PAIRS: ReadonlyArray<readonly [string, ColorToken, ColorToken]> = [
  ['switch on: track against the background', 'accent', 'bg'],
  ['switch on: knob on the track', 'on-accent', 'accent'],
  ['switch off: outline against the background', 'text-secondary', 'bg'],
  ['switch off: knob on the surface track', 'text-secondary', 'surface'],
  ['switch greyed: track against the background', 'text-inactive', 'bg'],
  ['switch greyed: knob on the track', 'surface', 'text-inactive'],
]

/**
 * The heat map (D-124, D-134): its darkest shade against the background, at
 * the non-text 3:1. The lighter steps (heat-0 to heat-3) are left unchecked
 * on purpose: every day's time is also available as text, its name and its
 * tooltip (D-126), so a shade is never the only way to tell it (WCAG 1.4.1).
 */
const HEAT_PAIRS: ReadonlyArray<readonly [ColorToken, ColorToken]> = [['heat-4', 'bg']]

const CHECKS = [
  ...TEXT_PAIRS.map(([fg, bg]) => ({ fg, bg, kind: 'text', min: TEXT_MIN_RATIO })),
  ...HEAT_PAIRS.map(([fg, bg]) => ({ fg, bg, kind: 'heat map darkest shade', min: NON_TEXT_MIN_RATIO })),
  ...FILL_TRACK_PAIRS.map(([fg, bg]) => ({ fg, bg, kind: 'fill/track', min: NON_TEXT_MIN_RATIO })),
  ...INACTIVE_PAIRS.map(([fg, bg]) => ({ fg, bg, kind: 'inactive', min: NON_TEXT_MIN_RATIO })),
  ...SWITCH_PAIRS.map(([part, fg, bg]) => ({ fg, bg, kind: part, min: NON_TEXT_MIN_RATIO })),
]

const THEME_SELECTORS = {
  light: ':root',
  dark: ':root[data-theme="dark"]',
}

type Rgb = readonly [number, number, number]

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

function hexToRgb(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16)
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255]
}

/** The 6-digit hex --color-* tokens declared in one selector's rule in the CSS. */
function readColorTokens(css: string, selector: string): Map<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // The selector must start a rule: at the top of the file or after a closing brace.
  const rule = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`).exec(css)
  const tokens = new Map<string, string>()
  for (const [, name, hex] of (rule?.[1] ?? '').matchAll(/--color-([a-z0-9-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)) {
    tokens.set(name, hex)
  }
  return tokens
}

const tokensCss = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

describe('contrastRatio', () => {
  it('gives 21:1 for black on white and 1:1 for a color on itself', () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5)
    expect(contrastRatio([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 5)
    expect(contrastRatio([75, 79, 209], [75, 79, 209])).toBe(1)
  })
})

describe.each(Object.entries(THEME_SELECTORS))('%s theme', (theme, selector) => {
  const colors = readColorTokens(tokensCss, selector)

  it(`defines every color token as a hex value in ${selector}`, () => {
    const missing = COLOR_TOKENS.filter((token) => !colors.has(token)).map((token) => `--color-${token}`)
    expect(missing, `${theme} theme: missing, or not a 6-digit hex value: ${missing.join(', ')}`).toEqual([])
  })

  for (const { fg, bg, kind, min } of CHECKS) {
    const fgHex = colors.get(fg)
    const bgHex = colors.get(bg)
    const ratio = fgHex && bgHex ? contrastRatio(hexToRgb(fgHex), hexToRgb(bgHex)) : Number.NaN

    it(`${kind} ${fg} on ${bg}: ${ratio.toFixed(2)}:1 (at least ${min}:1)`, () => {
      expect(fgHex && bgHex, `${theme} theme: ${fg} on ${bg} can't be checked, a color is missing`).toBeTruthy()
      expect(ratio, `${theme} theme: ${kind} ${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${min}:1`).toBeGreaterThanOrEqual(
        min,
      )
    })
  }
})
