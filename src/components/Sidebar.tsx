import { NavLink } from 'react-router'
import { DeviceIcon, LogbookMark, SettingsIcon, StatsIcon, TagsIcon, TimerIcon } from './icons.tsx'
import { ThemeToggle } from './ThemeToggle.tsx'
import './Sidebar.css'

const NAV_ITEMS = [
  { to: '/', label: 'Timer', Icon: TimerIcon },
  { to: '/stats', label: 'Stats', Icon: StatsIcon },
  { to: '/tags', label: 'Tags', Icon: TagsIcon },
  { to: '/settings', label: 'Settings', Icon: SettingsIcon },
]

/**
 * Left sidebar (spec 6.3): wordmark, main navigation, and a footer with the
 * "On this device" status and the theme toggle. The account button stays
 * hidden until phase 3 (D-57). Below 720 px it collapses to an icon rail
 * (D-56; see Sidebar.css).
 */
export function Sidebar() {
  return (
    <header className="sidebar">
      <p className="sidebar-brand">
        <LogbookMark className="sidebar-brand-mark" />
        <span className="sidebar-brand-name">Logbook</span>
      </p>

      <nav className="sidebar-nav" aria-label="Main">
        <ul className="sidebar-nav-list">
          {NAV_ITEMS.map(({ to, label, Icon }) => (
            // NavLink sets aria-current="page" on the link to the current page.
            <li key={to}>
              <NavLink to={to} end={to === '/'} className="sidebar-link has-tooltip">
                <Icon />
                <span className="sidebar-label">{label}</span>
                <span className="tooltip" aria-hidden="true">
                  {label}
                </span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="sidebar-footer">
        <p className="device-status has-tooltip">
          <DeviceIcon />
          <span className="sidebar-label">On this device</span>
          <span className="tooltip">Sessions are saved in this browser. Sync arrives with accounts.</span>
        </p>
        <ThemeToggle />
      </div>
    </header>
  )
}
