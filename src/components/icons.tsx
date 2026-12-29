import type { ReactNode } from 'react'

// Our own simple line icons (spec 6.3: no icon library). They draw in
// currentColor, so they follow the surrounding text color and both themes,
// and are hidden from screen readers: the label next to them, or the button's
// aria-label, carries the meaning.

type IconProps = { className?: string }

/**
 * The icons of the shell (handoff 3.5): the pages', 18 px in the sidebar and
 * 26 px beside the page's title, drawn on an 18-unit grid. Each has the line
 * weight the prototype gives it.
 */
type PageIconProps = { size?: 15 | 16 | 18 | 20 | 26 }

function PageIcon({ className, isBreak, size = 18, strokeWidth, children }: PageIconProps & IconProps & { isBreak?: boolean; strokeWidth: number; children: ReactNode }) {
  return (
    <svg
      className={className}
      data-break={isBreak}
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

interface StopwatchIconProps extends PageIconProps {
  readonly isBreak: boolean
  /** The filled part of its face, or null for none (shell/stopwatch.ts). */
  readonly face: string | null
}

/** Focus: a stopwatch, in the today color or on a break the break's (App.css). The hand is the edge of what is left on its face. */
export function StopwatchIcon({ size, isBreak, face }: StopwatchIconProps) {
  return (
    <PageIcon className="stopwatch-icon" isBreak={isBreak} size={size} strokeWidth={1.5}>
      <path d="M7.4 1.9h3.2M9 1.9v2.2M13.5 4.7l.9.9" />
      <circle cx="9" cy="10.4" r="5.9" />
      {face !== null && <path d={face} fill="currentColor" stroke="none" />}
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

/** A tag's row in the sidebar and in the tag list, and its page. */
export function TagPageIcon({ size }: PageIconProps) {
  return (
    <PageIcon className="quiet-icon" size={size} strokeWidth={1.5}>
      <path d="M2.5 3.5v5l7 7 6-6-7-7h-5a1 1 0 0 0-1 1z" />
      <circle cx="6" cy="6.2" r=".9" fill="currentColor" />
    </PageIcon>
  )
}

/** No tag, on the card and in an open row, where it is all there is of the tag (D-194): the tag's picture, in the color of what it's in. */
export function EmptyTagIcon() {
  return (
    <PageIcon size={16} strokeWidth={1.6}>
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

/** The sidebar's New tag, and the row that adds one in the tag list. */
export function NewTagIcon() {
  return (
    <PageIcon strokeWidth={1.6}>
      <path d="M9 4v10M4 9h10" />
    </PageIcon>
  )
}

/** A check: the tag list's current choice (handoff 4.7), and notifications that are on (4.8). */
export function TickIcon({ className }: IconProps) {
  return (
    <PageIcon className={className} strokeWidth={1.8}>
      <path d="M4.2 9.6l3.2 3.2 6.4-7" />
    </PageIcon>
  )
}

/** A preset's minus and plus, and the plus of New preset (handoff 4.3). */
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

/** The Notes button: a sheet with three lines (handoff 4.4), 20 px, or 18 in the pop-out. 15 px in a finished row that has a note (4.5). */
export function NotesIcon({ className, size }: IconProps & PageIconProps) {
  return (
    <PageIcon className={className} size={size} strokeWidth={1.6}>
      <rect x="3.5" y="2.5" width="11" height="13" rx="2" />
      <path d="M6.5 6.5h5M6.5 9.5h5M6.5 12.5h2.5" />
    </PageIcon>
  )
}

/** Stop: a filled square (handoff 3.5; D-194). 20 px, or 18 in the pop-out. */
export function StopIcon({ size }: PageIconProps) {
  return (
    <PageIcon size={size} strokeWidth={1.6}>
      <rect x="4.2" y="4.2" width="9.6" height="9.6" rx="2" fill="currentColor" stroke="none" />
    </PageIcon>
  )
}

/** Skip break: a filled triangle, and a line at its point (handoff 3.5; D-194). */
export function SkipIcon({ size }: PageIconProps) {
  return (
    <PageIcon size={size} strokeWidth={1.8}>
      <path d="M4 4.5v9c0 .6.6.9 1 .6l6.3-4.5c.4-.3.4-.9 0-1.2L5 3.9c-.4-.3-1 0-1 .6z" fill="currentColor" stroke="none" />
      <path d="M13.9 4.4v9.2" />
    </PageIcon>
  )
}

/** Delete, for a finished session and for a preset: a trash can, 20 px (handoff 3.5; D-194). */
export function TrashIcon() {
  return (
    <PageIcon size={20} strokeWidth={1.5}>
      <path d="M3.4 5h11.2M7 4.8V3.6c0-.5.4-.9.9-.9h2.2c.5 0 .9.4.9.9v1.2M4.9 5.2l.6 8.8c.05.7.6 1.2 1.3 1.2h4.4c.7 0 1.25-.5 1.3-1.2l.6-8.8M7.7 8.2v4M10.3 8.2v4" />
    </PageIcon>
  )
}

/** A preset's row: change it (handoff 4.3; D-195). */
export function PencilIcon() {
  return (
    <PageIcon strokeWidth={1.5}>
      <path d="M11.7 3.7l2.6 2.6-7.8 7.8-3.2.6.6-3.2zM10.2 5.2l2.6 2.6" />
    </PageIcon>
  )
}

/** One preset: back to the list of them. */
export function BackIcon() {
  return (
    <PageIcon strokeWidth={1.5}>
      <path d="M11 4.5L6.5 9l4.5 4.5" />
    </PageIcon>
  )
}

/** 14 px, after the preset's name on the card. It points down, and up while the presets are open (PresetList.css). */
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

/** Distraction-free (handoff 4.9): the four corners of a frame around the timer, a dot. */
export function FocusCornersIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 7V5A1.5 1.5 0 0 1 5 3.5h2M13 3.5h2A1.5 1.5 0 0 1 16.5 5v2M16.5 13v2a1.5 1.5 0 0 1-1.5 1.5h-2M7 16.5H5A1.5 1.5 0 0 1 3.5 15v-2" />
      <circle cx="10" cy="10" r="2.6" fill="currentColor" stroke="none" />
    </svg>
  )
}

/** The options of a tag's page: three dots, 20 px (handoff 3.5). */
export function MoreIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
      <circle cx="4.5" cy="10" r="1.5" />
      <circle cx="10" cy="10" r="1.5" />
      <circle cx="15.5" cy="10" r="1.5" />
    </svg>
  )
}

/** "Show 8 more" in the sidebar (handoff 4.7): 16 px. It points down, and up while the tags under it show (Sidebar.css). */
export function MoreTagsIcon() {
  return (
    <svg className="sidebar-more-chevron" width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4.5 7l4.5 4.5L13.5 7" />
    </svg>
  )
}

/** Play, in Settings (handoff 3.5): 13 px, on a 16-unit grid. */
export function PlayChimeIcon() {
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M4 2.6v10.8a.8.8 0 0 0 1.2.7l8.6-5.4a.8.8 0 0 0 0-1.4L5.2 1.9a.8.8 0 0 0-1.2.7z" />
    </svg>
  )
}
