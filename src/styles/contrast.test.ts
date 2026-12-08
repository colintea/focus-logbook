import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// D-58: every text/background token pair must reach WCAG AA contrast (4.5:1)
// in both themes. The colors are read from tokens.css itself, so a later
// color change can't quietly make text unreadable.

const MIN_RATIO = 4.5

const COLOR_TOKENS = [
  'bg',
  'surface',
  'text',
  'text-secondary',
  'line',
  'accent',
  'on-accent',
  'accent-tint',
  'break',
  'on-break',
  'chip-selected-bg',
  'chip-selected-text',
] as const
type ColorToken = (typeof COLOR_TOKENS)[number]

/** Foreground on background. */
const PAIRS: ReadonlyArray<readonly [ColorToken, ColorToken]> = [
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
  for (const [, name, hex] of (rule?.[1] ?? '').matchAll(/--color-([a-z-]+)\s*:\s*(#[0-9a-f]{6})\s*;/gi)) {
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

  for (const [fg, bg] of PAIRS) {
    const fgHex = colors.get(fg)
    const bgHex = colors.get(bg)
    const ratio = fgHex && bgHex ? contrastRatio(hexToRgb(fgHex), hexToRgb(bgHex)) : Number.NaN

    it(`${fg} on ${bg}: ${ratio.toFixed(2)}:1`, () => {
      expect(fgHex && bgHex, `${theme} theme: ${fg} on ${bg} can't be checked, a color is missing`).toBeTruthy()
      expect(ratio, `${theme} theme: ${fg} on ${bg} is ${ratio.toFixed(2)}:1, below ${MIN_RATIO}:1`).toBeGreaterThanOrEqual(
        MIN_RATIO,
      )
    })
  }
})
