import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { DARK_SCHEME_QUERY, resolveTheme, THEME_STORAGE_KEY } from './theme.ts'

// Spec 14, themes: the first visit follows the device setting, a manual
// choice wins over it, and an invalid saved value falls back to it.
const cases = [
  { name: 'no saved choice on a light device → light', stored: null, systemPrefersDark: false, expected: 'light' },
  { name: 'no saved choice on a dark device → dark', stored: null, systemPrefersDark: true, expected: 'dark' },
  { name: '"dark" saved on a light device → dark', stored: 'dark', systemPrefersDark: false, expected: 'dark' },
  { name: '"light" saved on a dark device → light', stored: 'light', systemPrefersDark: true, expected: 'light' },
  { name: 'an invalid saved value on a dark device → dark', stored: 'purple', systemPrefersDark: true, expected: 'dark' },
  { name: 'an invalid saved value on a light device → light', stored: 'DARK', systemPrefersDark: false, expected: 'light' },
] as const

describe('resolveTheme', () => {
  it.each(cases)('$name', ({ stored, systemPrefersDark, expected }) => {
    expect(resolveTheme(stored, systemPrefersDark)).toBe(expected)
  })
})

// public/theme-init.js duplicates resolveTheme on purpose (D-53). Running the
// real file against the same cases keeps the two copies in step.
describe('public/theme-init.js', () => {
  const script = readFileSync(new URL('../../public/theme-init.js', import.meta.url), 'utf8')

  function runThemeInit(getItem: (key: string) => string | null, systemPrefersDark: boolean): string | undefined {
    const dataset: { theme?: string } = {}
    const browser = {
      localStorage: { getItem },
      matchMedia: (query: string) => ({ matches: query === DARK_SCHEME_QUERY && systemPrefersDark }),
      document: { documentElement: { dataset } },
    }
    runInNewContext(script, { ...browser, window: browser })
    return dataset.theme
  }

  it.each(cases)('$name', ({ stored, systemPrefersDark, expected }) => {
    const getItem = (key: string) => (key === THEME_STORAGE_KEY ? stored : null)
    expect(runThemeInit(getItem, systemPrefersDark)).toBe(expected)
  })

  it('follows the device setting when storage access is blocked', () => {
    const getItem = () => {
      throw new Error('SecurityError: storage is blocked')
    }
    expect(runThemeInit(getItem, true)).toBe('dark')
    expect(runThemeInit(getItem, false)).toBe('light')
  })
})
