import type { MouseEvent, ReactNode, RefObject } from 'react'
import { Link } from 'react-router'
import { APP_NAME } from '../appName.ts'
import { HistoryIcon, NewTagIcon, SettingsIcon, TagPageIcon, TodayIcon } from '../components/icons.tsx'
import { STATS_WORDS } from '../stats/statsPage.ts'
import { SETTINGS_PAGE_WORDS } from '../timer/settingsPage.ts'
import { PAGE_WORDS, PATHS } from './pages.ts'
import { type RowTime, SHELL_WORDS, type SidebarView } from './sidebarView.ts'
import './Sidebar.css'

/** The sidebar's id, which the button that opens it as a panel names. */
export const SIDEBAR_ID = 'sidebar'

/** A press that follows the link here. With Ctrl, say, it opens a tab of its own, and this page stays as it is. */
function isPlainPress(event: MouseEvent): boolean {
  return event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey
}

interface RowProps {
  readonly to: string
  readonly icon: ReactNode
  readonly name: string
  readonly current: boolean
  readonly time?: RowTime | null
  readonly onPress: (event: MouseEvent) => void
}

/** A page's row: a real link with its name, cut short with "…" only on screen, and its time, read out in words. */
function Row({ to, icon, name, current, time = null, onPress }: RowProps) {
  return (
    <li>
      <Link to={to} className="sidebar-row" aria-current={current ? 'page' : undefined} onClick={onPress}>
        {icon}
        <span className="sidebar-name">{name}</span>
        {time !== null && (
          <span className="sidebar-time tabular-nums">
            <span aria-hidden="true">{time.text}</span>
            <span className="visually-hidden">{`, ${time.spoken}`}</span>
          </span>
        )}
      </Link>
    </li>
  )
}

export interface SidebarProps {
  readonly view: SidebarView
  /** In a narrow window, the sidebar is open as a panel over the page. */
  readonly open: boolean
  readonly root: RefObject<HTMLElement | null>
  /** A page was picked. */
  readonly onPick: () => void
}

/**
 * The sidebar (handoff 4.1, 4.14): the name, Today, History and the tags with
 * their times, then New tag and Settings at the bottom. What it shows comes
 * from sidebarView.ts (D-69). Under 796 px it is a panel (Sidebar.css), which
 * the shell opens and closes.
 */
export function Sidebar({ view, open, root, onPick }: SidebarProps) {
  function onPress(event: MouseEvent): void {
    if (isPlainPress(event)) {
      onPick()
    }
  }
  return (
    <nav ref={root} id={SIDEBAR_ID} className="sidebar" aria-label={SHELL_WORDS.navigation} data-open={open}>
      <p className="sidebar-brand">{APP_NAME}</p>
      <ul className="sidebar-list">
        <Row to={PATHS.today} icon={<TodayIcon />} name={PAGE_WORDS.today} {...view.today} onPress={onPress} />
        <Row to={PATHS.history} icon={<HistoryIcon />} name={STATS_WORDS.title} {...view.history} onPress={onPress} />
      </ul>
      {/* The one part that scrolls, with many tags or in a short window. */}
      {view.tags.length > 0 && (
        <ul className="sidebar-list sidebar-tags" aria-label={SHELL_WORDS.tags}>
          {view.tags.map((tag) => (
            <Row key={tag.tagId} to={PATHS.tag(tag.tagId)} icon={<TagPageIcon />} name={tag.name} current={tag.current} time={tag.time} onPress={onPress} />
          ))}
        </ul>
      )}
      <div className="sidebar-bottom">
        {view.newTag && (
          <Link to={PATHS.tags} className="sidebar-new-tag" onClick={onPress}>
            <NewTagIcon />
            {SHELL_WORDS.newTag}
          </Link>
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
