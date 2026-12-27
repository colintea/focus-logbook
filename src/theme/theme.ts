export type Theme = 'light' | 'dark'

/** What is picked in Settings (spec 6.4, D-155): Light, Dark, or Auto, which follows the device. */
export type ThemeChoice = Theme | 'auto'

/** localStorage key for a picked Light or Dark (spec 8.1, D-53). With Auto nothing is stored. */
export const THEME_STORAGE_KEY = 'logbook.theme'

/** Media query for the device's dark setting. */
export const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)'

/** How long the page is told to fade its colors after a pick: a little over the 0.35 seconds the fade takes (global.css). */
export const THEME_FADE_MS = 400

/** What was picked, from what is stored: anything but Light or Dark is Auto. */
export function themeChoiceOf(stored: string | null): ThemeChoice {
  return stored === 'light' || stored === 'dark' ? stored : 'auto'
}

/**
 * Picks the theme: a saved Light or Dark wins; otherwise follow the device.
 *
 * The same logic is duplicated on purpose in public/theme-init.js, which runs
 * before the app loads so the first paint already has the right theme. Keep
 * the two in step; theme.test.ts runs both against the same cases.
 */
export function resolveTheme(stored: string | null, systemPrefersDark: boolean): Theme {
  const choice = themeChoiceOf(stored)
  if (choice !== 'auto') {
    return choice
  }
  return systemPrefersDark ? 'dark' : 'light'
}

/** What the theme needs from the browser. A browser that blocks storage makes `readStored` and `writeStored` throw. */
export interface ThemeDevice {
  readonly readStored: () => string | null
  /** Null takes the stored choice away. */
  readonly writeStored: (theme: Theme | null) => void
  readonly prefersDark: () => boolean
  /** Calls `onChange` when the device's setting changes; returns the function that stops. */
  readonly watchDevice: (onChange: () => void) => () => void
  /** The theme on the page now. */
  readonly shown: () => Theme
  readonly show: (theme: Theme) => void
  /** Whether a change of the colors fades from now on. */
  readonly setFading: (fades: boolean) => void
  /** Runs `run` in `ms` milliseconds; returns the function that calls it off. */
  readonly after: (ms: number, run: () => void) => () => void
}

export interface ThemeStore {
  readonly getChoice: () => ThemeChoice
  readonly subscribe: (listener: () => void) => () => void
  /** Light, Dark or Auto was picked in Settings: the colors fade to it, and it is stored for the next page load. */
  readonly pick: (choice: ThemeChoice) => void
  /** Follows the device from now on, at once and without a fade, for as long as Auto is picked. Returns the function that stops. */
  readonly followDevice: () => () => void
}

/**
 * This tab's theme (spec 6.4, D-187). It reads the stored choice once, when it
 * is made, and goes by its own after that. So a pick in another tab changes
 * nothing here before a reload, and one made while storage is blocked lasts
 * until then, whatever the device does.
 */
export function createThemeStore(device: ThemeDevice): ThemeStore {
  let choice = readChoice()
  let stopFading: (() => void) | null = null
  const listeners = new Set<() => void>()

  function readChoice(): ThemeChoice {
    try {
      return themeChoiceOf(device.readStored())
    } catch {
      return 'auto'
    }
  }

  function endFade(): void {
    stopFading?.()
    stopFading = null
    device.setFading(false)
  }

  function showNow(): void {
    const theme = resolveTheme(choice, device.prefersDark())
    if (theme !== device.shown()) {
      endFade()
      device.show(theme)
    }
  }

  function pick(next: ThemeChoice): void {
    choice = next
    try {
      device.writeStored(next === 'auto' ? null : next)
    } catch {
      // Storage is blocked: the pick still applies until the page is reloaded.
    }
    const theme = resolveTheme(next, device.prefersDark())
    if (theme !== device.shown()) {
      stopFading?.()
      device.setFading(true)
      stopFading = device.after(THEME_FADE_MS, endFade)
      device.show(theme)
    }
    for (const listener of listeners) {
      listener()
    }
  }

  return {
    getChoice: () => choice,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    pick,
    followDevice: () => {
      showNow() // It may have changed since the page's first paint.
      return device.watchDevice(showNow)
    },
  }
}
