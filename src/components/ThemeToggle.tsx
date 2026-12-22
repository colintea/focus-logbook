import { useTheme } from '../theme/useTheme.ts'
import { MoonIcon, SunIcon } from './icons.tsx'
import './ThemeToggle.css'

/** The sun or moon button on the Settings page (spec 6.4), until the Light, Dark, Auto control takes its place (slice R9). */
export function ThemeToggle() {
  const { theme, toggle } = useTheme()
  const label = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'

  return (
    <button type="button" className="icon-button has-tooltip" aria-label={label} onClick={toggle}>
      {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
      <span className="tooltip tooltip-end" aria-hidden="true">
        {label}
      </span>
    </button>
  )
}
