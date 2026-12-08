import { useEffect, useState } from 'react'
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

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
}

/** The theme on the page now, as set by public/theme-init.js. */
function readAppliedTheme(): Theme {
  if (typeof document === 'undefined') {
    return 'light' // Server rendering (the smoke test): no page to read.
  }
  // Without data-theme the page shows the light tokens, so report light.
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

/**
 * The current theme and a toggle (spec 6.4, D-53).
 *
 * toggle() applies the other theme and saves it as a manual choice. While no
 * manual choice is saved, the theme follows live changes to the device setting.
 */
export function useTheme(): { theme: Theme; toggle: () => void } {
  const [theme, setTheme] = useState<Theme>(readAppliedTheme)

  useEffect(() => {
    const media = window.matchMedia(DARK_SCHEME_QUERY)
    function handleDeviceChange(event: MediaQueryListEvent): void {
      // A saved manual choice wins, so this only changes the theme when none is saved.
      const next = resolveTheme(readStoredTheme(), event.matches)
      applyTheme(next)
      setTheme(next)
    }
    media.addEventListener('change', handleDeviceChange)
    return () => media.removeEventListener('change', handleDeviceChange)
  }, [])

  function toggle(): void {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    applyTheme(next)
    saveTheme(next)
    setTheme(next)
  }

  return { theme, toggle }
}
