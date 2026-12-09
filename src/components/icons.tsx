import type { ReactNode } from 'react'

// Our own simple line icons (spec 6.3: no icon library). They draw in
// currentColor, so they follow the surrounding text color and both themes,
// and are hidden from screen readers: the label next to them, or the button's
// aria-label, carries the meaning.

type IconProps = { className?: string }

function Icon({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg
      className={className}
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

/** The Logbook mark: a clock face whose hands, at 3 o'clock, form an L. */
export function LogbookMark({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5h5" />
    </Icon>
  )
}

export function TimerIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="13" r="8" />
      <path d="M12 9v4l2.5 2.5M9.5 2.5h5" />
    </Icon>
  )
}

export function StatsIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M5 20v-7M12 20V5M19 20v-11" />
    </Icon>
  )
}

export function TagsIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M3 12V4h8l10 10-8 8L3 12z" />
      <circle cx="7.5" cy="7.5" r="1.2" />
    </Icon>
  )
}

export function SettingsIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="10" cy="12" r="2" />
      <circle cx="18" cy="18" r="2" />
    </Icon>
  )
}

export function SunIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </Icon>
  )
}

export function MoonIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
    </Icon>
  )
}

/** A laptop: sessions are saved on this device (D-57). */
export function DeviceIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="4" y="5" width="16" height="11" rx="1.5" />
      <path d="M2.5 19h19" />
    </Icon>
  )
}

/** Solid shapes for the timer's main button, which draw in the button's text color. */
function SolidIcon({ className, children }: IconProps & { children: ReactNode }) {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      {children}
    </svg>
  )
}

export function PlayIcon({ className }: IconProps) {
  return (
    <SolidIcon className={className}>
      <path d="M8 5v14l11-7z" />
    </SolidIcon>
  )
}

export function PauseIcon({ className }: IconProps) {
  return (
    <SolidIcon className={className}>
      <path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" />
    </SolidIcon>
  )
}
