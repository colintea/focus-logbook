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

/** The theme button in the dark theme: switch to light. */
export function SunIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </Icon>
  )
}

/** The theme button in the light theme: switch to dark. */
export function MoonIcon({ className }: IconProps) {
  return (
    <Icon className={className}>
      <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
    </Icon>
  )
}

/**
 * The icons of the shell (handoff 3.5): the pages', 18 px in the sidebar and
 * 26 px beside the page's title, drawn on an 18-unit grid. Each has the line
 * weight the prototype gives it.
 */
type PageIconProps = { size?: 15 | 18 | 26 }

function PageIcon({ className, size = 18, strokeWidth, children }: PageIconProps & IconProps & { strokeWidth: number; children: ReactNode }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 18 18"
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

/** Today: a sun with eight rays, in the today color (App.css). */
export function TodayIcon({ size }: PageIconProps) {
  return (
    <PageIcon className="today-icon" size={size} strokeWidth={1.6}>
      <circle cx="9" cy="9" r="3.4" fill="currentColor" />
      <path d="M9 1.6v1.6M9 14.8v1.6M1.6 9h1.6M14.8 9h1.6M3.8 3.8l1.1 1.1M13.1 13.1l1.1 1.1M3.8 14.2l1.1-1.1M13.1 4.9l1.1-1.1" />
    </PageIcon>
  )
}

/** History: four bars, in the history color (App.css). */
export function HistoryIcon({ size }: PageIconProps) {
  return (
    <PageIcon className="history-icon" size={size} strokeWidth={1.7}>
      <path d="M3 15V9.5M7 15V3M11 15V7M15 15v-4" />
    </PageIcon>
  )
}

/** A tag's row and page. */
export function TagPageIcon({ size }: PageIconProps) {
  return (
    <PageIcon className="quiet-icon" size={size} strokeWidth={1.5}>
      <path d="M2.5 3.5v5l7 7 6-6-7-7h-5a1 1 0 0 0-1 1z" />
      <circle cx="6" cy="6.2" r=".9" fill="currentColor" />
    </PageIcon>
  )
}

/** Settings: two sliders. It takes the color of what it's in, so the sidebar's turns to the text color on the Settings page. */
export function SettingsIcon({ className, size }: PageIconProps & IconProps) {
  return (
    <PageIcon className={className} size={size} strokeWidth={1.6}>
      <path d="M2.5 5.5h7M14 5.5h1.5M2.5 12.5H4M8.5 12.5h7" />
      <circle cx="11.8" cy="5.5" r="2" />
      <circle cx="6.2" cy="12.5" r="2" />
    </PageIcon>
  )
}

/** The sidebar's New tag. */
export function NewTagIcon() {
  return (
    <PageIcon strokeWidth={1.6}>
      <path d="M9 4v10M4 9h10" />
    </PageIcon>
  )
}

/** A preset's minus and plus, and the plus after the presets' names (handoff 4.3). */
export function StepIcon({ sign }: { sign: 'minus' | 'plus' }) {
  return (
    <PageIcon strokeWidth={1.6}>
      <path d={sign === 'minus' ? 'M4 9h10' : 'M9 4v10M4 9h10'} />
    </PageIcon>
  )
}

/** History's two arrows, to an earlier and a later half year (handoff 4.6). */
export function HalfYearIcon({ direction }: { direction: 'earlier' | 'later' }) {
  return (
    <PageIcon strokeWidth={1.7}>
      <path d={direction === 'earlier' ? 'M11 4.5L6.5 9l4.5 4.5' : 'M7 4.5l4.5 4.5L7 13.5'} />
    </PageIcon>
  )
}

/** The Notes button: a sheet with three lines (handoff 4.4). 15 px in a finished row that has a note (4.5). */
export function NotesIcon({ className, size }: IconProps & PageIconProps) {
  return (
    <PageIcon className={className} size={size} strokeWidth={1.6}>
      <rect x="3.5" y="2.5" width="11" height="13" rx="2" />
      <path d="M6.5 6.5h5M6.5 9.5h5M6.5 12.5h2.5" />
    </PageIcon>
  )
}

/** 14 px, after the preset's name on the card. It points down, and up while the presets are open (PresetPanel.css). */
export function PresetChevronIcon({ className }: IconProps) {
  return (
    <svg
      className={className}
      width="14"
      height="14"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 7.5l4 4 4-4" />
    </svg>
  )
}

/** The buttons at the top of every page: 20 px, on a 20-unit grid. */
function ToolIcon({ children }: { children: ReactNode }) {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
      <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
      {children}
    </svg>
  )
}

/** Open the sidebar: a window with a column at its left. */
export function SidebarIcon() {
  return (
    <ToolIcon>
      <path d="M7.5 3.5v13" />
    </ToolIcon>
  )
}

/** Pop out (D-119): a window with a small, filled one in its lower right corner, the timer that floats above the other apps. */
export function PopOutIcon() {
  return (
    <ToolIcon>
      <rect x="10" y="9.5" width="5" height="4" rx=".8" fill="currentColor" />
    </ToolIcon>
  )
}

const CHEVRON_PATHS = { down: 'M6 9l6 6 6-6', up: 'M6 15l6-6 6 6', left: 'M15 6l-6 6 6 6', right: 'M9 6l6 6-6 6' } as const

/**
 * The pop-out's Show more and Show less (D-118): a chevron pointing down
 * while the section is closed, up while it is open. 16 px, as in the mockup.
 * Left and right: the old heat map's year arrows (D-132).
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
 * it holds up at the smaller size: 16 px on a Tags page row (D-110).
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
 * The tag on the tag pill (D-101):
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

/** 12 px, pointing down after a name on a pill (TagPicker.tsx), with the tag icon's line weight. */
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
