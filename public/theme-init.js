// Sets the theme on <html> before the first paint, so a reload never shows
// the wrong theme first (spec 6.4, D-53).
//
// This is a classic script file on purpose: it runs before the page is drawn,
// and because it isn't an inline <script>, a strict Content Security Policy
// stays possible. Vite copies it to the build unchanged.
//
// The choice logic is duplicated in src/theme/theme.ts (resolveTheme) on
// purpose, because this file runs before the app's code loads. Keep the two in
// step; src/theme/theme.test.ts runs both against the same cases.
;(function () {
  let stored = null
  try {
    stored = window.localStorage.getItem('logbook.theme')
  } catch {
    // Storage can be blocked (for example by privacy settings): use the device setting.
  }

  let theme
  if (stored === 'light' || stored === 'dark') {
    theme = stored
  } else {
    theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }

  document.documentElement.dataset.theme = theme
})()
