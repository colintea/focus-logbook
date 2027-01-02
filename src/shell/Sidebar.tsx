import { type MouseEvent, type ReactNode, type RefObject, useCallback, useId, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { APP_NAME } from '../appName.ts'
import { focusIsLost } from '../components/focus.ts'
import { HistoryIcon, MoreTagsIcon, NewTagIcon, SettingsIcon, StopwatchIcon, TagPageIcon } from '../components/icons.tsx'
import { rowForFocus } from '../pages/openRow.ts'
import { STATS_WORDS } from '../stats/statsPage.ts'
import { SETTINGS_PAGE_WORDS } from '../timer/settingsPage.ts'
import { type NewTagEnd, NewTagField } from './NewTagField.tsx'
import { PAGE_WORDS, PATHS } from './pages.ts'
import { MORE, NEW_TAG, sidebarPlace } from './sidebarPlace.ts'
import { type RowTime, SHELL_WORDS, type SidebarTag, type SidebarView } from './sidebarView.ts'
import type { Stopwatch } from './stopwatch.ts'
import './Sidebar.css'

/** The sidebar's id, which the button that opens it as a panel names. */
export const SIDEBAR_ID = 'sidebar'

/** A press that follows the link here. With Ctrl, say, it opens a tab of its own, and this page stays as it is. */
function isPlainPress(event: MouseEvent): boolean {
  return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
}

/** A row's time: short on screen, in words for screen readers. */
function Time({ time }: { readonly time: RowTime | null }) {
  return (
    time !== null && (
      <span className="sidebar-time tabular-nums">
        <span aria-hidden="true">{time.text}</span>
        <span className="visually-hidden">{`, ${time.spoken}`}</span>
      </span>
    )
  )
}

interface RowProps {
  readonly to: string
  readonly icon: ReactNode
  readonly name: string
  readonly current: boolean
  readonly time?: RowTime | null
  readonly onPress: (event: MouseEvent) => void
}

/** A page's row: a real link with its name, and its time. */
function Row({ to, icon, name, current, time = null, onPress }: RowProps) {
  return (
    <li>
      <Link to={to} className="sidebar-row" aria-current={current ? 'page' : undefined} onClick={onPress}>
        {icon}
        <span className="sidebar-name">{name}</span>
        <Time time={time} />
      </Link>
    </li>
  )
}

/** The ref of what can leave the tags with focus in it. */
type HoldRow = (element: HTMLElement | null) => (() => void) | undefined

interface TagRowsProps {
  readonly tags: readonly SidebarTag[]
  readonly hold: HoldRow
  readonly onPress: (event: MouseEvent) => void
}

/**
 * The tags' rows. A name cut short with "…" has a tooltip, which the list that
 * scrolls doesn't cut off (Sidebar.css); a screen reader reads all of it
 * anyway. The ref is on the item around the link, because useRowFocusHeld needs
 * the clean-up it returns, and that doesn't survive Link (its mergeRefs).
 */
function TagRows({ tags, hold, onPress }: TagRowsProps) {
  return tags.map(({ tagId, name, current, time }) => (
    <li ref={hold} key={tagId}>
      <Link to={PATHS.tag(tagId)} className="sidebar-row has-tooltip" data-place={tagId} aria-current={current ? 'page' : undefined} onClick={onPress}>
        <TagPageIcon />
        <span className="sidebar-name" data-may-be-cut="">
          {name}
        </span>
        <Time time={time} />
        <span className="tooltip sidebar-tooltip" aria-hidden="true">
          {name}
        </span>
      </Link>
    </li>
  ))
}

/**
 * Keeps focus from being lost with a tag's row, or with one of the two buttons
 * (spec 6.8): a tag that tucks away or comes back is another row then, and one
 * deleted in another tab is none. Focus goes to where it is now, else to the
 * next one as they were listed, else to the one before, else to Today.
 */
function useRowFocusHeld(sidebar: RefObject<HTMLElement | null>, places: readonly string[]): HoldRow {
  const wentAway = useRef<string | null>(null)
  const before = useRef<readonly string[]>(places)
  useLayoutEffect(() => {
    const from = wentAway.current
    if (from !== null && focusIsLost()) {
      const to = rowForFocus(before.current, from, places)
      const target = to === null ? null : sidebarPlace(sidebar.current, to)
      ;(target ?? sidebar.current?.querySelector<HTMLElement>('a'))?.focus()
    }
    wentAway.current = null
    before.current = places
  })
  return useCallback((element) => {
    if (element === null) {
      return undefined
    }
    return () => {
      const focused = document.activeElement
      if (element.contains(focused)) {
        wentAway.current = focused?.closest<HTMLElement>('[data-place]')?.dataset.place ?? null
      }
    }
  }, [])
}

export interface SidebarProps {
  readonly view: SidebarView
  /** The one beside Focus, the same as in the page's title. */
  readonly stopwatch: Stopwatch
  /** In a narrow window, the sidebar is open as a panel over the page. */
  readonly open: boolean
  /** Only the timer shows (D-188): it is out of sight and out of reach, also while it still slides away. */
  readonly away: boolean
  readonly root: RefObject<HTMLElement | null>
  /** The tags under "Show 8 more" show. */
  readonly moreOpen: boolean
  readonly onMore: () => void
  /** A page was picked. */
  readonly onPick: () => void
  /** Enter in the New tag field: this tag's page opens. */
  readonly onOpenTag: (tagId: string) => void
}

/**
 * The sidebar (handoff 4.1, 4.7, 4.14): the app's icon and name, Focus, History and the tags
 * with their times, New tag's field among them while it is open, the tags
 * tucked away under "Show 8 more", then New tag and Settings at the bottom.
 * What it shows comes from sidebarView.ts (D-69). Under 796 px it is a panel
 * (Sidebar.css), which the shell opens and closes.
 */
export function Sidebar({ view, stopwatch, open, away, root, moreOpen, onMore, onPick, onOpenTag }: SidebarProps) {
  const { tags, tucked } = view
  const moreId = useId()
  // Each New tag field has a number of its own, so the next one starts empty; null while there is none.
  const [field, setField] = useState<number | null>(null)
  const places = [...tags, ...(moreOpen ? tucked : [])].map(({ tagId }) => tagId)
  const hold = useRowFocusHeld(root, [...places, ...(tucked.length > 0 ? [MORE] : []), ...(view.newTag ? [NEW_TAG] : [])])

  function onPress(event: MouseEvent): void {
    if (isPlainPress(event)) {
      onPick()
    }
  }

  function onNewTag(): void {
    if (field === null) {
      setField(0)
    } else {
      root.current?.querySelector<HTMLInputElement>('.sidebar-field-name')?.focus() // It is still there with a name that couldn't be saved.
    }
  }

  function onEnd(end: NewTagEnd): void {
    setField((number) => (end.type === 'again' && number !== null ? number + 1 : null))
    if (end.type === 'back') {
      // New tag goes at 30 tags: then the last row above it, or Today.
      const last = tucked.length > 0 ? MORE : (places.at(-1) ?? '')
      ;(sidebarPlace(root.current, NEW_TAG) ?? sidebarPlace(root.current, last) ?? root.current?.querySelector<HTMLElement>('a'))?.focus()
    } else if (end.type === 'open') {
      onOpenTag(end.tagId)
    }
  }

  return (
    <nav ref={root} id={SIDEBAR_ID} className="sidebar" aria-label={SHELL_WORDS.navigation} data-open={open} inert={away}>
      <p className="sidebar-brand">
        {/* The tab's icon too (index.html). Its name is beside it, so it has none of its own (D-199). */}
        <img src="/favicon.svg" alt="" width="20" height="20" />
        {APP_NAME}
      </p>
      <ul className="sidebar-list">
        <Row to={PATHS.today} icon={<StopwatchIcon {...stopwatch} />} name={PAGE_WORDS.today} {...view.today} onPress={onPress} />
        <Row to={PATHS.history} icon={<HistoryIcon />} name={STATS_WORDS.title} {...view.history} onPress={onPress} />
      </ul>
      {/* The one part that scrolls, with many tags or in a short window. */}
      {(tags.length > 0 || tucked.length > 0 || field !== null) && (
        <ul className="sidebar-list sidebar-tags" aria-label={SHELL_WORDS.tags}>
          <TagRows tags={tags} hold={hold} onPress={onPress} />
          {field !== null && <NewTagField key={`field ${field}`} onEnd={onEnd} />}
          {tucked.length > 0 && (
            <li key="more" className="sidebar-more" data-open={moreOpen}>
              <div id={moreId} className="sidebar-more-roll">
                <ul className="sidebar-list">
                  <TagRows tags={tucked} hold={hold} onPress={onPress} />
                </ul>
              </div>
              <button ref={hold} type="button" className="sidebar-more-button" data-place={MORE} aria-expanded={moreOpen} aria-controls={moreId} onClick={onMore}>
                <MoreTagsIcon />
                {moreOpen ? SHELL_WORDS.showFewer : SHELL_WORDS.showMore(tucked.length)}
              </button>
            </li>
          )}
        </ul>
      )}
      <div className="sidebar-bottom">
        {view.newTag && (
          <button ref={hold} type="button" className="sidebar-new-tag" data-place={NEW_TAG} onClick={onNewTag}>
            <NewTagIcon />
            {SHELL_WORDS.newTag}
          </button>
        )}
        <Link
          to={PATHS.settings}
          className="sidebar-settings has-tooltip"
          aria-label={SETTINGS_PAGE_WORDS.title}
          aria-current={view.settings.current ? 'page' : undefined}
          onClick={onPress}
        >
          <SettingsIcon />
          <span className="tooltip tooltip-end" aria-hidden="true">
            {SETTINGS_PAGE_WORDS.title}
          </span>
        </Link>
      </div>
    </nav>
  )
}
