import { useEffect, useSyncExternalStore } from 'react'
import { DARK_SCHEME_QUERY, resolveTheme, THEME_STORAGE_KEY, type Theme } from './theme.ts'

function readStoredTheme(): string | null {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY)
  } catch {
    return null
  }
}

function saveTheme(theme: Theme): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Storage is blocked: the choice still applies until the page is reloaded.
  }
}

/** What renders from the theme (the theme button), told when it changes. */
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  for (const listener of listeners) {
    listener()
  }
}

/** The theme on the page now, as set by public/theme-init.js. Without data-theme the page shows the light tokens, so report light. */
function readAppliedTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

/**
 * Follows live changes to the device's theme while no manual choice is saved
 * (spec 6.4, D-53). The shell runs it, so it works on every page, not only
 * where the theme button is.
 */
export function useFollowDeviceTheme(): void {
  useEffect(() => {
    const media = window.matchMedia(DARK_SCHEME_QUERY)
    function handleDeviceChange(event: MediaQueryListEvent): void {
      // A saved manual choice wins, so this only changes the theme when none is saved.
      applyTheme(resolveTheme(readStoredTheme(), event.matches))
    }
    media.addEventListener('change', handleDeviceChange)
    return () => media.removeEventListener('change', handleDeviceChange)
  }, [])
}

/** The current theme and a toggle, which applies the other theme and saves it as a manual choice (spec 6.4, D-53). */
export function useTheme(): { theme: Theme; toggle: () => void } {
  // Server rendering (the smoke tests) has no page to read: light.
  const theme = useSyncExternalStore(subscribe, readAppliedTheme, () => 'light' as const)

  function toggle(): void {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    applyTheme(next)
    saveTheme(next)
  }

  return { theme, toggle }
}
