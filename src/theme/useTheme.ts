import { useEffect, useSyncExternalStore } from 'react'
import { createThemeStore, DARK_SCHEME_QUERY, THEME_STORAGE_KEY, type ThemeChoice, type ThemeDevice, type ThemeStore } from './theme.ts'

/** The browser, as the theme needs it. The page's theme is data-theme on <html>, as public/theme-init.js sets it before the first paint. */
function browserTheme(): ThemeDevice {
  const page = document.documentElement.dataset
  const dark = window.matchMedia(DARK_SCHEME_QUERY)
  return {
    readStored: () => window.localStorage.getItem(THEME_STORAGE_KEY),
    writeStored: (theme) => {
      if (theme === null) {
        window.localStorage.removeItem(THEME_STORAGE_KEY)
      } else {
        window.localStorage.setItem(THEME_STORAGE_KEY, theme)
      }
    },
    prefersDark: () => dark.matches,
    watchDevice: (onChange) => {
      dark.addEventListener('change', onChange)
      return () => dark.removeEventListener('change', onChange)
    },
    // Without data-theme the page shows the light tokens.
    shown: () => (page.theme === 'dark' ? 'dark' : 'light'),
    show: (theme) => {
      page.theme = theme
    },
    setFading: (fades) => {
      if (fades) {
        page.themeFades = ''
      } else {
        delete page.themeFades
      }
    },
    after: (ms, run) => {
      const timeout = window.setTimeout(run, ms)
      return () => window.clearTimeout(timeout)
    },
  }
}

let store: ThemeStore | null = null

/** The tab's one theme, made when the app first needs it: it reads the stored choice then, and never again. */
function themeStore(): ThemeStore {
  store ??= createThemeStore(browserTheme())
  return store
}

const subscribe = (listener: () => void): (() => void) => themeStore().subscribe(listener)
const getChoice = (): ThemeChoice => themeStore().getChoice()

/** Follows live changes of the device's theme while Auto is picked (spec 6.4). The shell runs it, so it works on every page. */
export function useFollowDeviceTheme(): void {
  useEffect(() => themeStore().followDevice(), [])
}

/** What is picked, and what picks another (theme.ts). */
export function useThemeChoice(): { readonly choice: ThemeChoice; readonly pick: (choice: ThemeChoice) => void } {
  // Server rendering (the smoke tests) has no browser to ask: Auto, the default.
  const choice = useSyncExternalStore(subscribe, getChoice, () => 'auto' as const)
  return { choice, pick: (next) => themeStore().pick(next) }
}
