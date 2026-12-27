import { type ReactNode, type RefObject, useCallback, useEffect, useEffectEvent, useLayoutEffect, useReducer, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { focusIsLost } from '../components/focus.ts'
import { useShownAfter } from '../components/useShownAfter.ts'
import { HistoryPage } from '../pages/HistoryPage.tsx'
import { NothingHerePage } from '../pages/NothingHerePage.tsx'
import { SettingsPage } from '../pages/SettingsPage.tsx'
import { StatsPage } from '../pages/StatsPage.tsx'
import { TagsPage } from '../pages/TagsPage.tsx'
import { TimerPage } from '../pages/TimerPage.tsx'
import { usePopOut } from '../popout/usePopOut.ts'
import { statsPageLoading } from '../stats/statsPage.ts'
import { type SessionLogSnapshot, type TimerPagePhase, timerPagePhase } from '../storage/sessionLog.ts'
import { useSessionLog } from '../storage/useSessionLog.ts'
import { useFollowDeviceTheme } from '../theme/useTheme.ts'
import { isUndoElsewhere, isUndoKey } from '../timer/shortcuts.ts'
import { useTimer } from '../timer/useTimer.ts'
import { isQuiet } from './aroundCard.ts'
import { cardMessage, spokenCardMessage } from './cardMessage.ts'
import { followTooltips } from './followTooltips.ts'
import { MessageBar } from './MessageBar.tsx'
import { addressOf, browserTitle, pageAt, type ShownPage, tagsAreLoading } from './pages.ts'
import { NARROW_QUERY, type Panel, PANEL_AT_REST, type PanelEvent, panelKey, panelStep } from './panel.ts'
import { Sidebar } from './Sidebar.tsx'
import { runningClock, SHELL_WORDS, sidebarView } from './sidebarView.ts'
import { TopBar } from './TopBar.tsx'
import { asksBeforeClosing, LOADING_LINE_AFTER_MS, type SlowLoading, type TroubleLine, troubleLine } from './troubleLine.ts'
import { TroubleRow } from './TroubleRow.tsx'
import { type CameBack, useMessage } from './useMessage.ts'
import './Shell.css'
import './quiet.css'

interface PageContentProps {
  readonly page: ShownPage
  readonly slow: SlowLoading
  /** The page's line about trouble, or null. Today works out its own, with what else is around the card (aroundCard.ts). */
  readonly trouble: TroubleLine | null
  /** Whether the notes are open under Today's card. Kept here, so they stay open while you visit another page (D-178). */
  readonly notes: { readonly open: boolean; readonly set: (open: boolean) => void }
  /** Work on this again in History put a task on the card: Today shows it once it opens. */
  readonly taskTaken: RefObject<boolean>
  readonly onAgain: () => void
}

/** The page itself. While a tag's address waits for the tags, at most the line that says so; nothing while an old address moves on. */
function PageContent({ page, slow, trouble, notes, taskTaken, onAgain }: PageContentProps): ReactNode {
  switch (page.kind) {
    case 'today':
      return <TimerPage slow={slow} notes={notes} taskTaken={taskTaken} />
    case 'history':
      return <HistoryPage trouble={trouble} onAgain={onAgain} />
    case 'tag':
      return <StatsPage tag={page} trouble={trouble} />
    case 'settings':
      return <SettingsPage />
    case 'tags':
      return <TagsPage />
    case 'nothing_here':
      return <NothingHerePage />
    case 'waiting':
      return trouble === null ? null : (
        <div className="app-waiting">
          <TroubleRow line={trouble} />
        </div>
      )
    case 'moved':
      return <Navigate to={page.to} replace />
  }
}

/**
 * What has been loading for more than half a second (spec 6.10). Counted here
 * rather than on a page, so it goes from when the loading starts, whichever
 * page opens meanwhile (D-176).
 */
function useSlowLoading(log: SessionLogSnapshot, phase: TimerPagePhase): SlowLoading {
  return {
    timer: useShownAfter(phase === 'loading', LOADING_LINE_AFTER_MS),
    sessions: useShownAfter(statsPageLoading(log), LOADING_LINE_AFTER_MS),
    tags: useShownAfter(tagsAreLoading(log), LOADING_LINE_AFTER_MS),
  }
}

/**
 * While something is unsaved in an out-of-date tab that has the timer,
 * closing or reloading it asks first, in the browser's own words (D-170).
 */
function useAskBeforeClosing(asks: boolean): void {
  useEffect(() => {
    if (!asks) {
      return undefined
    }
    const onBeforeUnload = (event: BeforeUnloadEvent): void => event.preventDefault()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [asks])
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
 * browser tab, and moves keyboard focus. It also reads out the message on the
 * card (cardMessage.ts) and the line about trouble (troubleLine.ts), whose
 * words the pages show: its status regions are there before any page is.
 *
 * In a narrow window the sidebar is a panel over the page. While it is open,
 * the page is inert: nothing in it can be clicked, focused or read. The
 * message isn't part of the page, so its Undo still can.
 */
export function Shell() {
  const { pathname, key: visit } = useLocation()
  const navigate = useNavigate()
  const log = useSessionLog()
  const { snapshot } = useTimer()
  const popOut = usePopOut()
  useFollowDeviceTheme()

  const page = pageAt(addressOf(pathname), log)
  const phase = timerPagePhase(log, snapshot.loaded)
  const clock = runningClock(phase, snapshot.view)
  const slow = useSlowLoading(log, phase)
  const trouble = troubleLine(log, page.kind, phase, slow)
  const onCard = page.kind === 'today' ? cardMessage(phase, log.tab) : null
  useAskBeforeClosing(asksBeforeClosing(log, phase))

  const [notesOpen, setNotesOpen] = useState(false)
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

  // Every tooltip in this window but the grid's days (tooltips.ts). The clock only goes forward.
  useEffect(() => followTooltips(() => performance.now()), [])

  const title = browserTitle(page, clock)
  useEffect(() => {
    document.title = title
  }, [title])

  // Every page starts at the top, with Back and Forward too, so the browser doesn't put the old scroll position back.
  // Pressing the page you're on goes to its top as well (D-183): the path stays, and the visit is a new one.
  useEffect(() => {
    window.history.scrollRestoration = 'manual'
  }, [])
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname, visit])

  // The message's Undo, or Ctrl+Z on any page. A session comes back on Today, so another page goes there first. A
  // preset comes back in the list only, so the page stays (D-177), and focus moves off Undo as when nothing came back.
  // A finished session comes back on every page, and the page stays too (D-179): it answers once it is saved.
  const { message, onEvent: onMessageEvent, canUndo, undo } = useMessage()
  const undone = useRef<'came_back' | 'closed' | { readonly session: string } | null>(null)
  // The page that shows by the time an Undo has been saved.
  const latestPage = useRef(page.kind)
  useLayoutEffect(() => {
    latestPage.current = page.kind
  })
  const [, renderForFocus] = useReducer((count: number) => count + 1, 0)
  function onUndone(cameBack: CameBack): void {
    if (cameBack !== null && typeof cameBack === 'object' && 'tag' in cameBack) {
      undone.current = 'closed'
      return
    }
    if (cameBack !== null && typeof cameBack === 'object') {
      undone.current = cameBack
      if (latestPage.current === 'today' || latestPage.current === 'history') {
        dispatch({ type: 'undone' }) // Its row is back there, and takes the focus.
      }
      renderForFocus()
      return
    }
    if (cameBack === null || (cameBack === 'preset' && page.kind !== 'today')) {
      undone.current = 'closed'
      return
    }
    undone.current = 'came_back'
    dispatch({ type: 'undone' })
    if (page.kind !== 'today') {
      void navigate('/')
    }
  }
  const onUndo = (): void => undo(onUndone)

  // Work on this again in History (D-179): Today opens, and its card shows the task as after a press there.
  const taskTaken = useRef(false)
  const onAgain = useCallback(() => {
    taskTaken.current = true
    void navigate('/')
  }, [navigate])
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
  // In a text field the browser's own undo and redo run, and never change another field (D-178).
  useEffect(() => {
    const onBeforeInput = (event: InputEvent): void => {
      if (isUndoElsewhere(event, document.activeElement)) {
        event.preventDefault()
      }
    }
    document.addEventListener('beforeinput', onBeforeInput, true)
    return () => document.removeEventListener('beforeinput', onBeforeInput, true)
  }, [])

  /** The row of the session that came back, on Today or in History; or, if the list there doesn't have it, the page's title. */
  function focusWhatCameBack({ session }: { readonly session: string }): void {
    const row = main.current?.querySelector<HTMLElement>(`[data-session="${CSS.escape(session)}"]`)
    if (row === null || row === undefined) {
      main.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true })
    } else {
      row.focus()
    }
  }

  // After Undo, focus goes to the main button, once Today shows it (spec 6.8). An Undo that only closed the message,
  // or brought a preset back from another page, moves focus only if it was on it. Before the rule below, which would give a new page's title the focus.
  useLayoutEffect(() => {
    const button = (): HTMLElement | null => main.current?.querySelector<HTMLElement>('[data-timer-primary]') ?? null
    if (undone.current === 'came_back') {
      const primary = page.kind === 'today' ? button() : null
      if (primary !== null) {
        undone.current = null
        primary.focus()
      }
    } else if (undone.current !== null && typeof undone.current === 'object') {
      // The session is in the list by the time its Undo is saved. The sidebar's panel stays open on another page: then
      // the page can't take focus, and it only moves if it was on Undo.
      const cameBack = undone.current
      undone.current = null
      if (!panel.open) {
        focusWhatCameBack(cameBack)
      } else if (focusIsLost()) {
        currentLink(sidebar.current)?.focus({ preventScroll: true })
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
      {/* First, and outside the page, which is inert behind the open panel. Each message is read out when it appears and when it changes. */}
      <p className="visually-hidden" role="status">
        {onCard === null ? '' : spokenCardMessage(onCard)}
      </p>
      <p className="visually-hidden" role="status">
        {trouble?.text ?? ''}
      </p>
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
            <PageContent page={page} slow={slow} trouble={trouble} notes={{ open: notesOpen, set: setNotesOpen }} taskTaken={taskTaken} onAgain={onAgain} />
          </div>
        </main>
      </div>
      <MessageBar message={message} onEvent={onMessageEvent} onUndo={onUndo} />
    </div>
  )
}
