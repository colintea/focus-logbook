import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import { createThemeStore, DARK_SCHEME_QUERY, resolveTheme, type Theme, THEME_FADE_MS, THEME_STORAGE_KEY, themeChoiceOf, type ThemeDevice } from './theme.ts'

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

// Slice R9's checks T1 to T5 (D-155, D-187). What the fade looks like, and that
// no other theme flashes on a reload, is checked in a browser.

/** A browser for one tab: its storage can be shared with another tab's, or blocked. */
function browser({ stored = new Map<string, string>(), dark = false, blocked = false } = {}) {
  let shown: Theme = resolveTheme(blocked ? null : (stored.get(THEME_STORAGE_KEY) ?? null), dark) // theme-init.js.
  let fades = false
  let prefersDark = dark
  let reads = 0
  const log: string[] = []
  const watchers = new Set<() => void>()
  // Each by itself, as a browser keeps them: one that isn't called off still ends, whatever comes after it.
  const timeouts = new Set<{ readonly run: () => void; readonly at: number }>()
  let now = 0
  const storage = (): Map<string, string> => {
    if (blocked) {
      throw new Error('SecurityError: storage is blocked')
    }
    return stored
  }
  const device: ThemeDevice = {
    readStored: () => {
      reads += 1
      return storage().get(THEME_STORAGE_KEY) ?? null
    },
    writeStored: (theme) => {
      if (theme === null) {
        storage().delete(THEME_STORAGE_KEY)
      } else {
        storage().set(THEME_STORAGE_KEY, theme)
      }
    },
    prefersDark: () => prefersDark,
    watchDevice: (onChange) => {
      watchers.add(onChange)
      return () => watchers.delete(onChange)
    },
    shown: () => shown,
    show: (theme) => {
      shown = theme
      log.push(fades ? `fades to ${theme}` : theme)
    },
    setFading: (next) => {
      fades = next
    },
    after: (ms, run) => {
      const timeout = { run, at: now + ms }
      timeouts.add(timeout)
      return () => timeouts.delete(timeout)
    },
  }
  return {
    device,
    stored,
    log,
    shown: () => shown,
    fades: () => fades,
    reads: () => reads,
    waiting: () => [...timeouts].map(({ at }) => at - now),
    deviceIs: (next: Theme) => {
      prefersDark = next === 'dark'
      for (const onChange of watchers) {
        onChange()
      }
    },
    /** So many milliseconds, or as long as it takes. */
    timePasses: (ms = Infinity) => {
      now += ms === Infinity ? Math.max(0, ...[...timeouts].map(({ at }) => at - now)) : ms
      for (const timeout of [...timeouts]) {
        if (timeout.at <= now) {
          timeouts.delete(timeout)
          timeout.run()
        }
      }
    },
  }
}

describe('Light, Dark or Auto (T1)', () => {
  it('nothing stored, or anything but light and dark, is Auto', () => {
    for (const stored of [null, '', 'auto', 'purple', 'DARK', 'null']) {
      expect(themeChoiceOf(stored)).toBe('auto')
    }
    expect([themeChoiceOf('light'), themeChoiceOf('dark')]).toEqual(['light', 'dark'])
  })

  it('stores Light and Dark, and Auto takes the stored choice away', () => {
    const tab = browser()
    const theme = createThemeStore(tab.device)
    const heard: string[] = []
    theme.subscribe(() => heard.push(theme.getChoice()))
    theme.pick('dark')
    expect([...tab.stored]).toEqual([['logbook.theme', 'dark']])
    theme.pick('light')
    expect([...tab.stored]).toEqual([['logbook.theme', 'light']])
    theme.pick('auto')
    expect(tab.stored.size).toBe(0)
    expect(heard).toEqual(['dark', 'light', 'auto'])
  })

  it('Auto shows the device’s theme at once', () => {
    const tab = browser({ dark: true, stored: new Map([[THEME_STORAGE_KEY, 'light']]) })
    const theme = createThemeStore(tab.device)
    expect([theme.getChoice(), tab.shown()]).toEqual(['light', 'light'])
    theme.pick('auto')
    expect(tab.shown()).toBe('dark')
  })
})

describe('a tab goes by its own choice (T2, T3)', () => {
  it('a pick in another tab changes neither its theme nor its control, before a reload', () => {
    const stored = new Map<string, string>()
    const [one, two] = [browser({ stored }), browser({ stored })]
    const [first, second] = [createThemeStore(one.device), createThemeStore(two.device)]
    second.followDevice()
    first.pick('dark')
    // The device changes there and back: only Auto listens, and that is still what this one has.
    two.deviceIs('dark')
    two.deviceIs('light')
    expect([second.getChoice(), two.shown()]).toEqual(['auto', 'light'])
    expect(two.reads()).toBe(1)
    const reloaded = browser({ stored })
    expect([createThemeStore(reloaded.device).getChoice(), reloaded.shown()]).toEqual(['dark', 'dark'])
  })

  it('the device counts only with Auto', () => {
    const tab = browser()
    const theme = createThemeStore(tab.device)
    const stop = theme.followDevice()
    tab.deviceIs('dark')
    expect(tab.shown()).toBe('dark')
    theme.pick('light')
    tab.deviceIs('light')
    tab.deviceIs('dark')
    expect(tab.shown()).toBe('light')
    theme.pick('auto')
    expect(tab.shown()).toBe('dark')
    stop()
    tab.deviceIs('light')
    expect(tab.shown()).toBe('dark')
  })

  it('a device that changed before the app started is followed as well', () => {
    const tab = browser()
    const theme = createThemeStore(tab.device)
    tab.deviceIs('dark')
    theme.followDevice()
    expect(tab.log).toEqual(['dark'])
  })

  it('with localStorage blocked a pick lasts until a reload, whatever the device does (T3)', () => {
    const tab = browser({ blocked: true })
    const theme = createThemeStore(tab.device)
    theme.followDevice()
    expect(theme.getChoice()).toBe('auto')
    theme.pick('dark')
    tab.deviceIs('dark')
    tab.deviceIs('light')
    expect([theme.getChoice(), tab.shown()]).toEqual(['dark', 'dark'])
    expect(createThemeStore(browser({ blocked: true }).device).getChoice()).toBe('auto')
  })
})

describe('the fade (T4, T5)', () => {
  it('a pick fades, for 0.4 seconds, and then the page is told to stop', () => {
    const tab = browser()
    createThemeStore(tab.device).pick('dark')
    expect(tab.log).toEqual(['fades to dark'])
    expect(tab.fades()).toBe(true)
    expect(THEME_FADE_MS).toBe(400)
    expect(tab.waiting()).toEqual([400])
    tab.timePasses()
    expect(tab.fades()).toBe(false)
  })

  it('another pick while it fades starts the time again, and it still ends', () => {
    const tab = browser()
    const theme = createThemeStore(tab.device)
    theme.pick('dark')
    theme.pick('light')
    theme.pick('dark')
    expect(tab.log).toEqual(['fades to dark', 'fades to light', 'fades to dark'])
    expect(tab.waiting()).toHaveLength(1)
    tab.timePasses()
    expect(tab.fades()).toBe(false)
  })

  it('a second pick 300 ms into the first fade has all of its own 0.4 seconds: the first one’s end is called off (slice R10: T1)', () => {
    const tab = browser()
    const theme = createThemeStore(tab.device)
    theme.pick('dark')
    tab.timePasses(300)
    theme.pick('light')
    expect(tab.waiting()).toEqual([400])
    tab.timePasses(399)
    expect(tab.fades()).toBe(true)
    tab.timePasses(1)
    expect(tab.fades()).toBe(false)
  })

  it('a pick that changes no color doesn’t fade: Dark, on a device that is dark', () => {
    const tab = browser({ dark: true })
    createThemeStore(tab.device).pick('dark')
    expect([tab.log, tab.fades(), tab.waiting()]).toEqual([[], false, []])
  })

  it('a change of the device shows at once, also while a pick still fades', () => {
    const tab = browser({ dark: true, stored: new Map([[THEME_STORAGE_KEY, 'light']]) })
    const theme = createThemeStore(tab.device)
    theme.followDevice()
    theme.pick('auto')
    tab.deviceIs('light')
    expect(tab.log).toEqual(['fades to dark', 'light'])
    expect([tab.fades(), tab.waiting()]).toEqual([false, []])
  })

  it('the styles that fade are only for those who don’t ask for reduced motion, and only while the page is told to', () => {
    const css = readFileSync(new URL('../styles/global.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    const [, inside] = /@media \(prefers-reduced-motion: no-preference\) \{([\s\S]*?\n)\}/.exec(css) ?? []
    expect(inside).toContain(':root[data-theme-fades] *')
    expect(css.replace(inside, '')).not.toContain('data-theme-fades')
    const [selectors] = inside.split('{')
    for (const selector of selectors.split(',')) {
      expect(selector.trim()).toMatch(/^:root\[data-theme-fades\]/)
    }
  })
})
