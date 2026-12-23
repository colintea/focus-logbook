import { type ReactNode, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { NothingHerePage } from '../pages/NothingHerePage.tsx'
import { SettingsPage } from '../pages/SettingsPage.tsx'
import { StatsPage } from '../pages/StatsPage.tsx'
import { TagsPage } from '../pages/TagsPage.tsx'
import { TimerPage } from '../pages/TimerPage.tsx'
import { usePopOut } from '../popout/usePopOut.ts'
import { timerPagePhase } from '../storage/sessionLog.ts'
import { useSessionLog } from '../storage/useSessionLog.ts'
import { useFollowDeviceTheme } from '../theme/useTheme.ts'
import { isUndoKey } from '../timer/shortcuts.ts'
import { useTimer } from '../timer/useTimer.ts'
import { isQuiet } from './aroundCard.ts'
import { MessageBar } from './MessageBar.tsx'
import { addressOf, browserTitle, pageAt, type ShownPage } from './pages.ts'
import { NARROW_QUERY, type Panel, PANEL_AT_REST, type PanelEvent, panelKey, panelStep } from './panel.ts'
import { Sidebar } from './Sidebar.tsx'
import { runningClock, SHELL_WORDS, sidebarView } from './sidebarView.ts'
import { TopBar } from './TopBar.tsx'
import { useMessage } from './useMessage.ts'
import './Shell.css'
import './quiet.css'

/** The page itself. Nothing while a tag's address waits for the tags, or while an old address moves on. */
function PageContent({ page }: { readonly page: ShownPage }): ReactNode {
  switch (page.kind) {
    case 'today':
      return <TimerPage />
    case 'history':
      return <StatsPage />
    case 'tag':
      return <StatsPage tag={page} />
    case 'settings':
      return <SettingsPage />
    case 'tags':
      return <TagsPage />
    case 'nothing_here':
      return <NothingHerePage />
    case 'waiting':
      return null
    case 'moved':
      return <Navigate to={page.to} replace />
  }
}

/** Nothing has keyboard focus: what had it has left the page. */
function focusIsLost(): boolean {
  return document.activeElement === null || document.activeElement === document.body
}

/** On screen, so focus can stay on it. The sidebar and the buttons at the top left each go in one of the two layouts. */
function isShown(element: Element): boolean {
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
}

/** The sidebar's link to the page you're on, or its first link. */
function currentLink(sidebar: HTMLElement | null): HTMLElement | null {
  return sidebar?.querySelector<HTMLElement>('a[aria-current="page"]') ?? sidebar?.querySelector<HTMLElement>('a') ?? null
}

/**
 * The frame around every page (handoff 4.1, 4.11, 4.14, 4.17): the sidebar,
 * the buttons at the top, the page in its column, and the message at the
 * bottom. Which page an address shows comes from pages.ts, what the sidebar
 * shows from sidebarView.ts, the panel's rules from panel.ts and the
 * message's from message.ts (D-69); this component renders them, names the
 * browser tab, and moves keyboard focus.
 *
 * In a narrow window the sidebar is a panel over the page. While it is open,
 * the page is inert: nothing in it can be clicked, focused or read. The
 * message isn't part of the page, so its Undo still can.
 */
export function Shell() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const log = useSessionLog()
  const { snapshot } = useTimer()
  const popOut = usePopOut()
  useFollowDeviceTheme()

  const page = pageAt(addressOf(pathname), log)
  const phase = timerPagePhase(log, snapshot.loaded)
  const clock = runningClock(phase, snapshot.view)

  const [panel, setPanel] = useState<Panel>(PANEL_AT_REST)
  const dispatch = (event: PanelEvent): void => setPanel((last) => panelStep(last, event))
  // Any change of page closes the panel, Back too: worked out while rendering, so the new page never shows behind it.
  const [panelPath, setPanelPath] = useState(pathname)
  if (panelPath !== pathname) {
    setPanelPath(pathname)
    dispatch({ type: 'page_changed' })
  }
  const sidebar = useRef<HTMLElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const sidebarButton = useRef<HTMLButtonElement>(null)
  const main = useRef<HTMLElement>(null)

  const title = browserTitle(page, clock)
  useEffect(() => {
    document.title = title
  }, [title])

  // Every page starts at the top, with Back and Forward too, so the browser doesn't put the old scroll position back.
  useEffect(() => {
    window.history.scrollRestoration = 'manual'
  }, [])
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  // The message's Undo, or Ctrl+Z on any page. What comes back is on Today, so another page goes there first.
  const { message, onEvent: onMessageEvent, canUndo, undo } = useMessage()
  const undone = useRef<'came_back' | 'closed' | null>(null)
  function onUndo(): void {
    if (!undo()) {
      undone.current = 'closed'
      return
    }
    undone.current = 'came_back'
    dispatch({ type: 'undone' })
    if (page.kind !== 'today') {
      void navigate('/')
    }
  }
  // Outside a text field Ctrl+Z is only ever this Undo. The browser's own would take back the last letters typed
  // anywhere on the page, so a second Ctrl+Z, or one held down, would empty the task's name out of sight.
  const onUndoKey = useEffectEvent((event: KeyboardEvent) => {
    if (isUndoKey(event, event.target instanceof HTMLElement ? event.target : null)) {
      event.preventDefault()
      if (canUndo() && !event.repeat) {
        onUndo()
      }
    }
  })
  useEffect(() => {
    window.addEventListener('keydown', onUndoKey)
    return () => window.removeEventListener('keydown', onUndoKey)
  }, [])

  // After Undo, focus goes to the main button, once Today shows it (spec 6.8). An Undo that only closed the message
  // moves focus only if it was on it. Before the rule below, which would give a new page's title the focus.
  useLayoutEffect(() => {
    const button = (): HTMLElement | null => main.current?.querySelector<HTMLElement>('[data-timer-primary]') ?? null
    if (undone.current === 'came_back') {
      const primary = page.kind === 'today' ? button() : null
      if (primary !== null) {
        undone.current = null
        primary.focus()
      }
    } else if (undone.current === 'closed') {
      undone.current = null
      if (focusIsLost()) {
        const target = panel.open ? currentLink(sidebar.current) : (button() ?? main.current?.querySelector<HTMLElement>('h1'))
        target?.focus({ preventScroll: true })
      }
    }
  })

  // What had focus may leave with the old page: Go to Today, the clock beside the button, or a tag deleted
  // while you're on its page. Then the new page's title takes it, so it is never lost (spec 6.8).
  const pageKey = page.kind === 'waiting' || page.kind === 'moved' ? null : `${pathname} ${page.kind}`
  const lastPageKey = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (pageKey === null || pageKey === lastPageKey.current) {
      return
    }
    const isFirst = lastPageKey.current === null
    lastPageKey.current = pageKey
    if (!isFirst && focusIsLost()) {
      main.current?.querySelector('h1')?.focus({ preventScroll: true })
    }
  }, [pageKey])

  // Where focus goes after the panel's last step, once the page is no longer inert.
  useEffect(() => {
    if (panel.focus === 'button') {
      sidebarButton.current?.focus()
    } else if (panel.focus === 'link') {
      currentLink(sidebar.current)?.focus()
    }
  }, [panel])

  // Keys while the panel is open, before the page hears them.
  useEffect(() => {
    if (!panel.open) {
      return undefined
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      const meaning = panelKey(event)
      if (meaning === 'pass') {
        return
      }
      event.stopPropagation()
      if (meaning === 'close') {
        event.preventDefault()
        setPanel((last) => panelStep(last, { type: 'close' }))
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [panel.open])

  // The window going past 796 px, either way. The browser may have taken focus from what no longer shows by the
  // time this hears of it, so what had it last is remembered, unless focus was let go of while it still showed.
  useEffect(() => {
    let last: Element | null = null
    const onFocusIn = ({ target }: FocusEvent): void => {
      last = target instanceof Element ? target : null
    }
    const onFocusOut = (): void => {
      if (last !== null && focusIsLost() && isShown(last)) {
        last = null
      }
    }
    const media = window.matchMedia(NARROW_QUERY)
    const onChange = ({ matches }: MediaQueryListEvent): void => {
      const active = focusIsLost() ? last : document.activeElement
      const focusIn = sidebar.current?.contains(active) ? 'sidebar' : menu.current?.contains(active) ? 'menu' : 'elsewhere'
      setPanel((panel) => panelStep(panel, { type: matches ? 'narrowed' : 'widened', focusIn }))
    }
    document.addEventListener('focusin', onFocusIn)
    document.addEventListener('focusout', onFocusOut)
    media.addEventListener('change', onChange)
    return () => {
      document.removeEventListener('focusin', onFocusIn)
      document.removeEventListener('focusout', onFocusOut)
      media.removeEventListener('change', onChange)
    }
  }, [])

  return (
    // While the clock runs on Today, everything but the card goes quiet (quiet.css).
    <div className="app" data-quiet={isQuiet(page, phase, snapshot.view)}>
      {/* The dimmed page behind the panel: a click on it closes the panel and does nothing else. Not a Tab stop; Esc is the keyboard's way. */}
      <button type="button" tabIndex={-1} className="sidebar-veil" aria-label={SHELL_WORDS.closeSidebar} data-open={panel.open} onClick={() => dispatch({ type: 'close' })} />
      <Sidebar view={sidebarView(page, clock, log)} open={panel.open} root={sidebar} onPick={() => dispatch({ type: 'close' })} />
      <div className="app-main" inert={panel.open}>
        <TopBar
          panelOpen={panel.open}
          onOpenSidebar={() => dispatch({ type: 'open' })}
          clock={page.kind === 'today' ? null : clock}
          popOut={popOut}
          menu={menu}
          sidebarButton={sidebarButton}
        />
        <main ref={main} className="app-page-area">
          {/* Keyed by its address, so each page is new: it starts at rest and fades in. */}
          <div key={pathname} className="app-page">
            <PageContent page={page} />
          </div>
        </main>
      </div>
      <MessageBar message={message} onEvent={onMessageEvent} onUndo={onUndo} />
    </div>
  )
}
