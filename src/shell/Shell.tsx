import { type ReactNode, type RefObject, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { focusIsLost, focusPageTitle } from '../components/focus.ts'
import { useShownAfter } from '../components/useShownAfter.ts'
import { HistoryPage } from '../pages/HistoryPage.tsx'
import { NothingHerePage } from '../pages/NothingHerePage.tsx'
import { SettingsPage } from '../pages/SettingsPage.tsx'
import { rowForFocus } from '../pages/openRow.ts'
import { TagPage } from '../pages/TagPage.tsx'
import { type Arriving, TimerPage, TimerScreen } from '../pages/TimerPage.tsx'
import { usePopOut } from '../popout/usePopOut.ts'
import { statsPageLoading } from '../stats/statsPage.ts'
import { type SessionLogSnapshot, type TimerPagePhase, timerPagePhase } from '../storage/sessionLog.ts'
import { useRowEditsSource } from '../storage/useRowEdits.ts'
import { useSessionLog } from '../storage/useSessionLog.ts'
import { useTagEdits } from '../storage/useTagEdits.ts'
import { useFollowDeviceTheme } from '../theme/useTheme.ts'
import { actElsewhere } from '../timer/acting.ts'
import { settingsInEffect } from '../timer/settings.ts'
import { isUndoElsewhere, isUndoKey, keyElsewhere, keyTargetOf } from '../timer/shortcuts.ts'
import { useTimer } from '../timer/useTimer.ts'
import { isQuiet } from './aroundCard.ts'
import { BehindContext } from './behind.ts'
import { cardMessage, spokenCardMessage } from './cardMessage.ts'
import { hasDistractionFree, pageAfterUndo } from './distractionFree.ts'
import { followTooltips } from './followTooltips.ts'
import { MessageBar } from './MessageBar.tsx'
import { addressOf, browserTitle, isSameTagPage, pageAt, pageShown, pageWithRow, PATHS, type ShownPage, type ShownTagPage, tagsAreLoading } from './pages.ts'
import { NARROW_QUERY, type Panel, PANEL_AT_REST, type PanelEvent, panelKey, panelStep } from './panel.ts'
import { PickSaid } from './PickSaid.tsx'
import { Sidebar } from './Sidebar.tsx'
import { sidebarPlace } from './sidebarPlace.ts'
import { runningClock, SHELL_WORDS, sidebarView } from './sidebarView.ts'
import { stopwatchOf } from './stopwatch.ts'
import { type TagsHere, TagsHereContext } from './tagsHere.ts'
import { TopBar } from './TopBar.tsx'
import { asksBeforeClosing, isPauseEndLine, LOADING_LINE_AFTER_MS, settingsLine, settingsWait, type SlowLoading, type TroubleLine, troubleLine } from './troubleLine.ts'
import { TroubleRow } from './TroubleRow.tsx'
import { type CameBack, spokenUndo } from './undo.ts'
import { useDistractionFree } from './useDistractionFree.ts'
import { useFading } from './useFading.ts'
import { useMessage } from './useMessage.ts'
import { useSaidHere } from './useSaidHere.ts'
import { useSidebarTags } from './useSidebarTags.ts'
import './Shell.css'
import './quiet.css'
import './bare.css'

interface PageContentProps {
  readonly page: ShownPage
  readonly slow: SlowLoading
  /** Settings shows only its title for now (settingsWait). */
  readonly settingsWaits: boolean
  /** The page's line about trouble, or null. Today works out its own, with what else is around the card (aroundCard.ts). */
  readonly trouble: TroubleLine | null
  /** Whether the notes are open under Today's card. Kept here, so they stay open while you visit another page (D-178). */
  readonly notes: { readonly open: boolean; readonly set: (open: boolean) => void }
  /** D on Today, whose card hears the keys there. */
  readonly onDistractionFree: () => void
  /** What was put on the card on another page: Today shows it once it opens. */
  readonly arriving: RefObject<Arriving | null>
  readonly onAgain: () => void
  readonly onNaming: (isNaming: boolean) => void
  readonly onStart: () => void
  readonly onDelete: () => void
}

/** The page itself. While a tag's address waits for the tags, at most the line that says so; nothing while an old address moves on. */
function PageContent({ page, slow, settingsWaits, trouble, notes, onDistractionFree, arriving, onAgain, onNaming, onStart, onDelete }: PageContentProps): ReactNode {
  switch (page.kind) {
    case 'today':
      return <TimerPage slow={slow} notes={notes} arriving={arriving} onDistractionFree={onDistractionFree} />
    case 'history':
      return <HistoryPage trouble={trouble} onAgain={onAgain} />
    case 'tag':
      return <TagPage page={page} trouble={trouble} onNaming={onNaming} onStart={onStart} onDelete={onDelete} onAgain={onAgain} />
    case 'settings':
      return <SettingsPage trouble={trouble} waits={settingsWaits} />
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

/** You type in a finished session's row, or its tag list is open. */
function useRowInUse(): boolean {
  const { subscribe, getSnapshot } = useRowEditsSource()
  const isInUse = (): boolean => getSnapshot().held !== null
  return useSyncExternalStore(subscribe, isInUse, isInUse)
}

/**
 * The page of the address, but for a tag's page with a row in use, which stays
 * when its tag is deleted in another tab (pageWithRow). It remembers what that
 * page last was for as long as you're there.
 */
function usePageWithRow(now: ShownPage, pathname: string): ShownPage {
  const isRowInUse = useRowInUse()
  const [last, setLast] = useState<{ readonly path: string; readonly page: ShownTagPage } | null>(null)
  const lastHere = last?.path === pathname ? last.page : null
  if (now.kind === 'tag' && (lastHere === null || !isSameTagPage(lastHere, now))) {
    setLast({ path: pathname, page: now })
  }
  return pageWithRow(now, lastHere, isRowInUse)
}

/** On screen, so focus can stay on it. The sidebar and the buttons at the top left each go in one of the two layouts. */
function isShown(element: Element): boolean {
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
}

/** The sidebar's link to the page you're on, or its first link: also while that page's tag is out of sight, under "Show 8 more". */
function currentLink(sidebar: HTMLElement | null): HTMLElement | null {
  const current = sidebar?.querySelector<HTMLElement>('a[aria-current="page"]') ?? null
  return current !== null && isShown(current) ? current : (sidebar?.querySelector<HTMLElement>('a') ?? null)
}

/**
 * Where focus goes once a step with tags shows (D-186), whether it was lost or
 * not: the title of a tag's page, or a tag's row in the sidebar, on the page
 * given or on any. Without such a row, or in a narrow window, where the
 * sidebar is tucked away, the title of the page takes it.
 */
type TagFocus = { readonly to: 'title'; readonly path: string } | { readonly to: 'row'; readonly path: string | null; readonly tagId: string | null }

/**
 * The frame around every page (handoff 4.1, 4.11, 4.14, 4.17): the sidebar,
 * the buttons at the top, the page in its column, and the message at the
 * bottom. Which page an address shows comes from pages.ts, what the sidebar
 * shows from sidebarView.ts, the panel's rules from panel.ts and the
 * message's from message.ts (D-69); this component renders them, names the
 * browser tab, and moves keyboard focus. It also reads out what the timer says
 * (timerSays.ts), the message on the card (cardMessage.ts) and the line about
 * trouble (troubleLine.ts), whose words the pages show: its status regions are
 * there before any page is, and on every one.
 *
 * In a narrow window the sidebar is a panel over the page. While it is open,
 * the page is inert: nothing in it can be clicked, focused or read. The
 * message isn't part of the page, so its Undo still can.
 *
 * In distraction-free (D-188) the page stays where it is, out of sight and out
 * of reach (bare.css), and the timer takes its place: the same one as on the
 * card, in its other layout. useDistractionFree.ts takes focus, the scroll
 * position and the movement across.
 */
export function Shell() {
  const { pathname, key: visit } = useLocation()
  const navigate = useNavigate()
  const log = useSessionLog()
  const { snapshot, store } = useTimer()
  const popOut = usePopOut()
  useFollowDeviceTheme()

  // A tag's page that stays while its name is typed, or while it is being deleted (pageShown).
  const [held, setHeld] = useState<{ readonly path: string; readonly page: ShownPage } | null>(null)
  if (held !== null && held.path !== pathname) {
    setHeld(null)
  }
  const pageNow = usePageWithRow(pageAt(addressOf(pathname), log), pathname)
  const page = pageShown(pageNow, held?.path === pathname ? held.page : null)
  const phase = timerPagePhase(log, snapshot.loaded)
  const clock = runningClock(phase, snapshot.view)
  const slow = useSlowLoading(log, phase)
  // Counted from when the app starts, whichever page opens, until the settings have been read once: a read that failed counts on (D-185).
  const settingsAreLate = useShownAfter(log.lastReadSettings === null, LOADING_LINE_AFTER_MS)
  const trouble = page.kind === 'settings' ? settingsLine(log, phase, settingsAreLate) : troubleLine(log, page.kind, phase, slow)
  const onCard = page.kind === 'today' ? cardMessage(phase, log.tab) : null
  // In distraction-free over Today the line is out of sight, but it is read out.
  const { text: timerWords, say } = useSaidHere(isPauseEndLine(log, trouble))
  useAskBeforeClosing(asksBeforeClosing(log, phase))

  const { away, moreOpen, onMore } = useSidebarTags(log, snapshot.view.today, phase === 'ready' ? snapshot.state.tagId : null, page)
  const sidebarNow = sidebarView(page, clock, log, away)
  const pageTag = page.kind === 'tag' ? page.tagId : null
  const tagsHere = useMemo<TagsHere>(() => ({ away, pageTag }), [away, pageTag])

  const [notesOpen, setNotesOpen] = useState(false)
  const notes = { open: notesOpen, set: setNotesOpen }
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
  const icon = useRef<HTMLButtonElement>(null)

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

  // The message's Undo, or Ctrl+Z on any page, which stays (D-190). A session that was stopped and a preset come back on
  // Today: on another page focus only moves off Undo, as when nothing came back.
  // A finished session comes back on every page (D-179): it answers once it is saved. So does a tag, whose own page
  // opens again from Today, where deleting it led (D-186).
  // The pop-out shows an early stop too, and its Undo leaves this window on its page (D-189).
  const { message, onEvent: onMessageEvent, canUndo, undo } = useMessage()
  // In distraction-free nothing goes anywhere, and only focus on Undo itself moves: to the main button.
  const undone = useRef<'came_back' | 'closed' | { readonly session: string } | null>(null)
  // The page that shows by the time an Undo has been saved.
  const latestPage = useRef(page.kind)
  const latestOn = useRef(false)
  const [, renderForFocus] = useReducer((count: number) => count + 1, 0)
  const tagFocus = useRef<TagFocus | null>(null)
  function onUndone(cameBack: CameBack): void {
    const words = spokenUndo(cameBack)
    if (words !== null) {
      say(words)
    }
    if (latestOn.current) {
      if (document.activeElement?.closest('.message') !== null) {
        main.current?.querySelector<HTMLElement>('.bare [data-timer-primary]')?.focus({ preventScroll: true })
      }
      return
    }
    if (cameBack !== null && typeof cameBack === 'object' && 'tag' in cameBack) {
      const { tag } = cameBack
      if (pageAfterUndo(cameBack, latestPage.current, latestOn.current) === 'tag') {
        tagFocus.current = { to: 'title', path: PATHS.tag(tag) }
        dispatch({ type: 'undone' })
        void navigate(PATHS.tag(tag))
      } else {
        tagFocus.current = { to: 'row', path: null, tagId: tag }
        renderForFocus()
      }
      return
    }
    if (cameBack !== null && typeof cameBack === 'object') {
      undone.current = cameBack
      if (latestPage.current === 'today' || latestPage.current === 'history' || latestPage.current === 'tag') {
        dispatch({ type: 'undone' }) // Its row is back there, and takes the focus.
      }
      renderForFocus()
      return
    }
    if (cameBack === null || latestPage.current !== 'today') {
      undone.current = 'closed'
      return
    }
    if (cameBack === 'preset' && document.activeElement?.closest('.presets') != null) {
      return // Ctrl+Z in the open list of presets: it stays open, with focus where it is (D-195).
    }
    undone.current = 'came_back'
    dispatch({ type: 'undone' })
  }
  const onUndo = (): void => undo(onUndone)

  // Work on this again in History or on a tag's page (D-179): Today opens, and its card shows the task as after a press there.
  const arriving = useRef<Arriving | null>(null)
  const onAgain = useCallback(() => {
    arriving.current = { what: 'task' }
    void navigate('/')
  }, [navigate])

  // --- Distraction-free (D-188) ---

  const distractionFree = useDistractionFree({ page: page.kind, phase, main, icon, say })
  const { on } = distractionFree
  useLayoutEffect(() => {
    latestPage.current = page.kind
    latestOn.current = on
  })
  const faded = useFading(on, snapshot.view.status === 'running')

  /** New preset (null) and the pencils in its menu: Today opens with that preset under the card, and so distraction-free ends. */
  function onPresets(change: string | null): void {
    arriving.current = { what: 'presets', change }
    void navigate(PATHS.today, { replace: page.kind === 'today' })
  }

  // --- The keys on the other pages (D-158, D-190) ---

  // Stands for them in acting.ts: they move no focus, here or in the pop-out.
  const keysHere = useRef(null)
  // On Today, and in distraction-free, the timer hears them itself.
  const onKeyElsewhere = useEffectEvent((event: KeyboardEvent) => {
    if (on || page.kind === 'today' || event.defaultPrevented) {
      return
    }
    const result = keyElsewhere(event, {
      hasTimer: phase === 'ready',
      target: keyTargetOf(event.target instanceof HTMLElement ? event.target : null),
      shortcutsOn: settingsInEffect(log).keyboardShortcuts,
      view: store.getSnapshot().view,
    })
    if (result.preventDefault) {
      event.preventDefault()
    }
    if (result.event?.type === 'act') {
      actElsewhere(store, keysHere, result.event)
    } else if (result.event?.type === 'toggle_distraction_free') {
      distractionFree.onSwitch('key')
    } else if (result.event?.type === 'open_today') {
      arriving.current = { what: 'key', opens: result.event.opens }
      void navigate(PATHS.today)
    }
  })
  useEffect(() => {
    window.addEventListener('keydown', onKeyElsewhere)
    return () => window.removeEventListener('keydown', onKeyElsewhere)
  }, [])

  // --- Tags (D-186) ---

  const tagEdits = useTagEdits()

  /** The cursor came into the title of a tag's page, or left it: until then the page stays. */
  function onNaming(isNaming: boolean): void {
    setHeld(isNaming ? { path: pathname, page } : null)
  }

  /** Start a session: Today opens, with this tag on the card and the cursor in the task's name. */
  function onStart(): void {
    if (page.kind === 'tag' && store.startWithTag(page.tagId)) {
      arriving.current = { what: 'name' }
      void navigate('/')
    }
  }

  /**
   * Delete tag: at once, and Today takes the place of its page, so Back doesn't
   * lead there. Focus goes to the next tag as the sidebar listed them. The page
   * stays until the delete is saved, and if it can't be, it just stays.
   */
  async function onDelete(): Promise<void> {
    if (page.kind !== 'tag') {
      return
    }
    const { tagId } = page
    const listed = [...sidebarNow.tags, ...(moreOpen ? sidebarNow.tucked : [])].map((tag) => tag.tagId)
    const next = rowForFocus(listed, tagId, listed.filter((id) => id !== tagId))
    setHeld({ path: pathname, page })
    if (!(await tagEdits.remove(tagId))) {
      setHeld(null)
    } else if (latestPath.current === pathname) {
      tagFocus.current = { to: 'row', path: PATHS.today, tagId: next }
      void navigate(PATHS.today, { replace: true })
    }
  }
  // Where you are by the time a delete is saved.
  const latestPath = useRef(pathname)
  useLayoutEffect(() => {
    latestPath.current = pathname
  })

  /** Enter in the New tag field: the tag's page opens, with focus on its title, or, from the panel, on the button that opens it. */
  function onOpenTag(tagId: string): void {
    tagFocus.current = panel.open ? null : { to: 'title', path: PATHS.tag(tagId) }
    dispatch({ type: 'close' })
    void navigate(PATHS.tag(tagId))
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

  // Undo in the pop-out took the message away while focus was on the one here: as when an Undo here only closed it.
  const lastMessage = useRef(message)
  useLayoutEffect(() => {
    if (lastMessage.current.held.includes('focus') && !message.shown && undone.current === null) {
      undone.current = 'closed'
    }
    lastMessage.current = message
  }, [message])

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

  // Where focus goes after a step with tags, once the page it leads to shows. Before the rule below, too.
  useLayoutEffect(() => {
    const target = tagFocus.current
    if (target === null || (target.path !== null && target.path !== pathname)) {
      return
    }
    tagFocus.current = null
    const row = target.to === 'row' && target.tagId !== null ? sidebarPlace(sidebar.current, target.tagId) : null
    if (row !== null && isShown(row)) {
      row.focus()
    } else {
      focusPageTitle()
    }
  })

  // The clock beside the sidebar's button went with focus on it: S stopped the session, say. The page's title takes it.
  const clockHadFocus = useRef(false)
  const onClockGone = useCallback((hadFocus: boolean): void => {
    clockHadFocus.current = hadFocus
  }, [])
  useLayoutEffect(() => {
    const hadFocus = clockHadFocus.current
    clockHadFocus.current = false
    if (hadFocus && focusIsLost()) {
      focusPageTitle()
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
      const meaning = panelKey(event, event.target instanceof HTMLInputElement && sidebar.current?.contains(event.target) === true)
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
    <div className="app" data-quiet={isQuiet(page, phase, snapshot.view)} data-distraction-free={on || undefined} data-faded={faded || undefined}>
      {/* First, and outside the page, which is inert behind the open panel. Each message is read out when it appears and when it changes. */}
      <p className="visually-hidden" role="status">
        {onCard === null ? '' : spokenCardMessage(onCard)}
      </p>
      <p className="visually-hidden" role="status">
        {trouble?.text ?? ''}
      </p>
      <PickSaid />
      {/* What the timer says, on every page: a session started or ended, a preset or a tag picked, the notes closed with a key (spec 6.8). "Undone", and distraction-free on or off, too. */}
      <p className="visually-hidden" role="status">
        {timerWords}
      </p>
      {/* The dimmed page behind the panel: a click on it closes the panel and does nothing else. Not a Tab stop; Esc is the keyboard's way. */}
      <button type="button" tabIndex={-1} className="sidebar-veil" aria-label={SHELL_WORDS.closeSidebar} data-open={panel.open} onClick={() => dispatch({ type: 'close' })} />
      <Sidebar view={sidebarNow} stopwatch={stopwatchOf(phase, snapshot.view)} open={panel.open} away={on} root={sidebar} moreOpen={moreOpen} onMore={onMore} onPick={() => dispatch({ type: 'close' })} onOpenTag={onOpenTag} />
      <div className="app-main" inert={panel.open}>
        <TopBar
          panelOpen={panel.open}
          onOpenSidebar={() => dispatch({ type: 'open' })}
          clock={page.kind === 'today' ? null : clock}
          onClockGone={onClockGone}
          popOut={popOut}
          distractionFree={
            hasDistractionFree(phase)
              ? { on, shortcutsOn: settingsInEffect(log).keyboardShortcuts, button: icon, onPressStart: distractionFree.onPressStart, onSwitch: distractionFree.onSwitch }
              : null
          }
          menu={menu}
          sidebarButton={sidebarButton}
        />
        <main ref={main} className="app-page-area">
          <TagsHereContext value={tagsHere}>
            {/* Keyed by its address, so each page is new: it starts at rest and fades in. In distraction-free it stays, behind that. */}
            <div key={pathname} className="app-page" data-behind={on || undefined} inert={on}>
              <BehindContext value={on}>
                <PageContent
                  page={page}
                  slow={slow}
                  settingsWaits={settingsWait(log, settingsAreLate)}
                  trouble={trouble}
                  notes={notes}
                  onDistractionFree={() => distractionFree.onSwitch('key')}
                  arriving={arriving}
                  onAgain={onAgain}
                  onNaming={onNaming}
                  onStart={onStart}
                  onDelete={() => void onDelete()}
                />
              </BehindContext>
            </div>
            {on && <TimerScreen layout="bare" notes={notes} onDistractionFree={() => distractionFree.onSwitch('key')} onPresets={onPresets} />}
          </TagsHereContext>
        </main>
      </div>
      <MessageBar message={message} onEvent={onMessageEvent} onUndo={onUndo} />
    </div>
  )
}
