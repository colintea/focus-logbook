import { useId, type ReactNode } from 'react'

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

/**
 * The same laptop struck through: sessions aren't being saved (D-85). A mask
 * cuts a gap in the laptop either side of the slash so the slash reads as its
 * own stroke at 18 px; the mask's id is unique per icon on the page.
 */
export function NotSavingIcon({ className }: IconProps) {
  const maskId = useId()
  return (
    <Icon className={className}>
      <mask id={maskId}>
        <rect width="24" height="24" fill="white" stroke="none" />
        <path d="M3 3l18 18" stroke="black" strokeWidth="4.4" />
      </mask>
      <g mask={`url(#${maskId})`}>
        <rect x="4" y="5" width="16" height="11" rx="1.5" />
        <path d="M2.5 19h19" />
      </g>
      <path d="M3 3l18 18" />
    </Icon>
  )
}

/**
 * The pop-out button on the Timer page (D-119): a window with a small,
 * filled window in its lower right corner, the timer that floats above the
 * other apps.
 */
export function PopOutIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <rect x="12" y="11.5" width="6" height="5" rx="1" fill="currentColor" />
    </Icon>
  )
}

const CHEVRON_PATHS = { down: 'M6 9l6 6 6-6', up: 'M6 15l6-6 6 6', left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6' } as const

/**
 * The pop-out's Show more and Show less (D-118): a chevron pointing down
 * while the section is closed, up while it is open. 16 px, as in the mockup.
 * Left and right: the heat map's year arrows (D-132).
 */
export function ChevronIcon({ className, direction }: IconProps & { direction: keyof typeof CHEVRON_PATHS }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={CHEVRON_PATHS[direction]} />
    </svg>
  )
}

/**
 * The pop-out's Chime toggle (D-121): a speaker with sound waves while the
 * chime is on, the same speaker with a cross while it is off. 17 px, as in
 * the mockup.
 */
export function SpeakerIcon({ className, on }: IconProps & { on: boolean }) {
  return (
    <svg
      className={className}
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor" stroke="none" />
      <path d={on ? 'M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11' : 'M16 9.5l5 5M21 9.5l-5 5'} />
    </svg>
  )
}

/**
 * Solid, rounded shapes for the timer's buttons, in the button's text color.
 * The viewBox is in pixels, the same as the size, and each shape leaves 1 px
 * clear on every side.
 */
function SolidIcon({ className, size, children }: IconProps & { size: number; children: ReactNode }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      fill="currentColor"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

/**
 * A triangle with rounded corners: the path is the triangle 1.5 px in from
 * the drawn edge, and a 3 px round-joined stroke rounds each corner.
 */
function RoundedTriangle({ d }: { d: string }) {
  return <path d={d} stroke="currentColor" strokeWidth={3} strokeLinejoin="round" />
}

/** 16 px; the triangle is 14 px tall and 12.5 px wide. */
export function PlayIcon({ className }: IconProps) {
  return (
    <SolidIcon className={className} size={16}>
      <RoundedTriangle d="M3.25 2.5v11l9.5-5.5z" />
    </SolidIcon>
  )
}

/** 16 px; two 14 px bars. */
export function PauseIcon({ className }: IconProps) {
  return (
    <SolidIcon className={className} size={16}>
      <rect x="3" y="1" width="3.5" height="14" rx="1" />
      <rect x="9.5" y="1" width="3.5" height="14" rx="1" />
    </SolidIcon>
  )
}

/**
 * 14 px; a 12 px square with 3 px corners. Smaller than play and pause
 * because a square looks bigger than a triangle of the same height, and big
 * enough, at about the label's capital height, not to read as a bullet.
 */
export function StopIcon({ className }: IconProps) {
  return (
    <SolidIcon className={className} size={14}>
      <rect x="1" y="1" width="12" height="12" rx="3" />
    </SolidIcon>
  )
}

/** 16 px; skip to what's next: the rounded play triangle against a bar. */
export function SkipIcon({ className }: IconProps) {
  return (
    <SolidIcon className={className} size={16}>
      <RoundedTriangle d="M2.5 2.5v11l7-5.5z" />
      <rect x="12.5" y="1" width="2.5" height="14" rx="1" />
    </SolidIcon>
  )
}

/**
 * A line pencil, as in the mockups, a little heavier than the 18 px icons so
 * it holds up at the smaller size: 14 px on the selected preset chip (D-97),
 * 16 px on a Tags page row (D-110).
 */
export function PencilIcon({ className, size = 14 }: IconProps & { size?: 14 | 16 }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 20h4L19 9l-4-4L4 16v4z" />
      <path d="M13.5 6.5l4 4" />
    </svg>
  )
}

/** A small icon drawn on the same 24-unit grid, at `size` px. */
function SmallIcon({ className, size, strokeWidth, children }: IconProps & { size: number; strokeWidth: number; children: ReactNode }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

/**
 * The tag on the tag pill (D-101), the sidebar's Tags icon redrawn small:
 * 12 px in the chosen pill, 14 px beside "Add tag", as in the mockup, with
 * heavier lines so it holds up at that size.
 */
export function TagIcon({ className, size }: IconProps & { size: 12 | 14 }) {
  return (
    <SmallIcon className={className} size={size} strokeWidth={size === 12 ? 2 : 1.8}>
      <path d="M3 12V4h8l10 10-8 8L3 12z" />
      <circle cx="7.5" cy="7.5" r="1.2" />
    </SmallIcon>
  )
}

/** 14 px, beside the tag picker's field. */
export function SearchIcon({ className }: IconProps) {
  return (
    <SmallIcon className={className} size={14} strokeWidth={2}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4 4" />
    </SmallIcon>
  )
}

/** 14 px, before Create tag “…” in the tag picker. */
export function PlusIcon({ className }: IconProps) {
  return (
    <SmallIcon className={className} size={14} strokeWidth={2}>
      <path d="M12 5v14M5 12h14" />
    </SmallIcon>
  )
}

/** 14 px, the check on the tag picker's current choice. */
export function CheckIcon({ className }: IconProps) {
  return (
    <SmallIcon className={className} size={14} strokeWidth={2.2}>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </SmallIcon>
  )
}

/** 12 px, pointing down after the name on the Stats tag filter's pill (D-130), with the tag icon's line weight. */
export function SmallChevronIcon({ className }: IconProps) {
  return (
    <SmallIcon className={className} size={12} strokeWidth={2.2}>
      <path d="M6 9l6 6 6-6" />
    </SmallIcon>
  )
}

/** 16 px, the bin on a Tags page row (D-110), with the pencil's line weight. */
export function BinIcon({ className }: IconProps) {
  return (
    <SmallIcon className={className} size={16} strokeWidth={1.8}>
      <path d="M4 7h16" />
      <path d="M9 7V4.5h6V7" />
      <path d="M6.5 7l1 12.5h9l1-12.5" />
      <path d="M10 11v5.5M14 11v5.5" />
    </SmallIcon>
  )
}
