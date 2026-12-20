import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { popOutTabOf } from '../storage/sessionLog.ts'
import { useSessionLog } from '../storage/useSessionLog.ts'
import { POP_OUT_SIZE, popOutAllowed, popOutButtonShown } from '../timer/popOut.ts'
import { useTimer } from '../timer/useTimer.ts'
import { PopOutBar } from './PopOutBar.tsx'
import { pictureInPicture, popOutSupport, preparePopOutDocument } from './popOutWindow.ts'
import { type PopOutControls, PopOutContext } from './usePopOut.ts'

/** The open pop-out: its window, and what stops following the main page's theme. */
interface OpenPopOut {
  readonly window: Window
  readonly stopTheme: () => void
}

/**
 * The pop-out mini timer for the whole app (spec 6.5; D-117 to D-121).
 * It sits above the pages, so the pop-out keeps working while another page
 * is open. It holds the Picture-in-Picture window and draws the bar into the
 * window's document from this page, with a React portal: the pop-out reads
 * and acts on the same timer store as the main tab, so there are no messages
 * between windows and no second timer state (D-120).
 *
 * It closes the window when this tab no longer runs the timer (Use here in
 * another tab, D-81) or goes out of date (D-95); the browser closes it when
 * the main tab is closed or reloaded. Sits inside SessionLogProvider, and
 * around AlertsProvider, which asks it whether the pop-out is open (D-120).
 * A preset switch made in the pop-out is passed on to the Timer page, which
 * closes its edit popover and preset editor (D-121).
 */
export function PopOutProvider({ children }: { children: ReactNode }) {
  const { snapshot } = useTimer()
  const tab = popOutTabOf(useSessionLog(), snapshot.loaded)
  const allowed = popOutAllowed(tab)
  const [support] = useState(popOutSupport)
  const buttonShown = popOutButtonShown(tab, support)

  const [popOut, setPopOut] = useState<OpenPopOut | null>(null)
  // The latest values, for the open request's answer and the alerter, which come outside a render.
  const current = useRef<OpenPopOut | null>(null)
  const allowedNow = useRef(allowed)
  const requesting = useRef(false)
  useEffect(() => {
    allowedNow.current = allowed
  }, [allowed])

  const close = useCallback(() => {
    current.current?.window.close()
  }, [])

  const open = useCallback(() => {
    const api = pictureInPicture()
    if (api === undefined || requesting.current || current.current !== null) {
      return
    }
    requesting.current = true
    // Called inside the click or key press: the browser opens the window only from one.
    api
      .requestWindow({ width: POP_OUT_SIZE.width, height: POP_OUT_SIZE.height })
      .then((pip) => {
        const stopTheme = preparePopOutDocument(document, pip.document, { copyStyleText: import.meta.env.DEV })
        const opened: OpenPopOut = { window: pip, stopTheme }
        // Closed by its own close button, by the main tab closing or reloading, or by close() below.
        pip.addEventListener(
          'pagehide',
          () => {
            stopTheme()
            if (current.current === opened) {
              current.current = null
              setPopOut(null)
            }
          },
          { once: true },
        )
        current.current = opened
        setPopOut(opened)
        if (!allowedNow.current) {
          pip.close() // The timer moved to another tab while the window was opening.
        }
      })
      .catch((error: unknown) => {
        // No click or key press to open from, or the browser refused: the button stays as it was.
        console.warn('The pop-out timer could not be opened.', error)
      })
      .finally(() => {
        requesting.current = false
      })
  }, [])

  // Use here in another tab, or this tab going out of date: the pop-out closes (D-120).
  useEffect(() => {
    if (!allowed) {
      close()
    }
  }, [allowed, close])

  // The provider leaving the page (never, in the app) takes the window with it.
  useEffect(() => close, [close])

  const isOpen = useCallback(() => current.current !== null, [])

  // A switch from the pop-out's preset switcher closes the Timer page's edit popover and preset editor (D-121).
  const switchListeners = useRef(new Set<() => void>())
  const onPresetSwitch = useCallback((listener: () => void) => {
    const listeners = switchListeners.current
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }, [])
  const presetSwitched = useCallback(() => {
    for (const listener of switchListeners.current) {
      listener()
    }
  }, [])

  const controls = useMemo<PopOutControls>(
    () => ({
      buttonShown,
      open: popOut !== null,
      toggle: () => (current.current === null ? open() : close()),
      isOpen,
      onPresetSwitch,
    }),
    [buttonShown, popOut, open, close, isOpen, onPresetSwitch],
  )

  return (
    <PopOutContext value={controls}>
      {children}
      {popOut !== null && allowed && createPortal(<PopOutBar window={popOut.window} onPresetSwitched={presetSwitched} />, popOut.window.document.body)}
    </PopOutContext>
  )
}
