export type Theme = 'light' | 'dark'

/** localStorage key for the manual theme choice (spec 8.1, D-53). */
export const THEME_STORAGE_KEY = 'logbook.theme'

/** Media query for the device's dark setting. */
export const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)'

/**
 * Picks the theme: a saved manual choice wins; otherwise follow the device.
 *
 * The same logic is duplicated on purpose in public/theme-init.js, which runs
 * before the app loads so the first paint already has the right theme. Keep
 * the two in step; theme.test.ts runs both against the same cases.
 */
export function resolveTheme(stored: string | null, systemPrefersDark: boolean): Theme {
  if (stored === 'light' || stored === 'dark') {
    return stored
  }
  return systemPrefersDark ? 'dark' : 'light'
}
