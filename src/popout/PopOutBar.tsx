import { type ComponentType, Fragment, useEffect, useEffectEvent, useRef, useState } from 'react'
import { PauseIcon, PlayIcon, SkipIcon, StopIcon } from '../components/icons.tsx'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { useSessionLogSource } from '../storage/useSessionLog.ts'
import { POP_OUT_WORDS, type PopOutIcon, popOutFocusOnTimerChange, popOutFocusToMove, popOutShortcutFor, popOutStep, popOutView } from '../timer/popOut.ts'
import { settingsInEffect } from '../timer/settings.ts'
import { type FocusedElement, keyTargetOf } from '../timer/shortcuts.ts'
import { currentScreen, DISCARD_PROMPT, type FocusTarget, runScreenCommand, SCREEN_AT_REST, type ScreenEvent, type ScreenState } from '../timer/timerScreen.ts'
import { useTimer } from '../timer/useTimer.ts'
import './PopOutBar.css'

const ICONS: { readonly [I in PopOutIcon]: ComponentType } = {
  play: PlayIcon,
  pause: PauseIcon,
  stop: StopIcon,
  skip: SkipIcon,
}

/** The events a press or key in the pop-out can send: the timer buttons and the discard question (D-74). */
type PopOutEvent = Extract<ScreenEvent, { type: 'act' | 'keep_going' | 'discard' }>

/**
 * The element a key press came from, read through the pop-out window's own
 * element type: an element made in another window fails the main page's
 * `instanceof HTMLElement`.
 */
function keyTargetIn(window: Window, target: EventTarget | null): FocusedElement | null {
  const { HTMLElement: PopOutElement } = window as Window & typeof globalThis
  return target instanceof PopOutElement ? target : null
}

/**
 * The pop-out's one slim bar (mockup option C; spec 6.5, D-117), drawn by
 * the main tab into the Picture-in-Picture window's document. Display only
 * (D-69): what it shows, what its keys do and where focus goes come from
 * popOut.ts and timerScreen.ts, and it acts on the main tab's timer store.
 *
 * It keeps its own discard question (one per window): Stop under 15 minutes
 * replaces the bar with "Discard this session?" (D-74), and a timer step
 * closes it in both windows. Space and S work while the pop-out has focus,
 * from a listener on the pop-out's window; the main tab's own listener never
 * hears them (D-120). Its status region reads out the same announcements as
 * the main tab's (D-107, D-109).
 */
export function PopOutBar({ window: popOut }: { readonly window: Window }) {
  const { snapshot, store } = useTimer()
  const { view, announcement, announcementCount } = snapshot
  const { getSnapshot: storageSnapshot } = useSessionLogSource()
  const [storedScreen, setStoredScreen] = useState<ScreenState>(SCREEN_AT_REST)
  // The latest screen state, for a key or a timer change that comes before React re-renders.
  const latestScreen = useRef<ScreenState>(SCREEN_AT_REST)
  const shown = popOutView(view, storedScreen)
  const spoken = useStatusRegion(announcement, announcementCount)

  const bar = useRef<HTMLDivElement>(null)
  const primaryButton = useRef<HTMLButtonElement>(null)
  const secondaryButton = useRef<HTMLButtonElement>(null)
  const keepGoingButton = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<FocusTarget | null>(null)
  const lastView = useRef(view)
  // A press in the pop-out is running its command: the press already said where focus goes.
  const runningCommand = useRef(false)

  /** Focus is in the pop-out: its window has focus, or one of its controls is its focused element. */
  function focusInPopOut(): boolean {
    const { document } = popOut
    const active = document.activeElement
    return document.hasFocus() || (active !== null && active !== document.body && bar.current?.contains(active) === true)
  }

  function queueFocus(target: FocusTarget | null): void {
    const move = popOutFocusToMove(target, focusInPopOut())
    if (move !== null) {
      pendingFocus.current = move
    }
  }

  function setScreen(next: ScreenState): void {
    if (next !== latestScreen.current) {
      latestScreen.current = next
      setStoredScreen(next)
    }
  }

  /** Runs a press in the pop-out: its next screen state, the timer command, and where focus goes after the render (D-120). */
  function dispatch(event: PopOutEvent): void {
    // Catch up with the clock first, so the press meets the timer as it is right now.
    store.tick()
    const result = popOutStep(latestScreen.current, event, store.getSnapshot().view)
    setScreen(result.screen)
    queueFocus(result.focus)
    runningCommand.current = true
    try {
      runScreenCommand(store, result.command)
    } finally {
      runningCommand.current = false
    }
  }

  // Whenever the timer changes, from here, the main tab or by itself: a step not pressed here (a
  // run reaching zero, Stop or Skip break in the main tab) moves focus to Start/Pause, if focus is
  // in the pop-out, and the question closes once the step has passed (currentScreen).
  const onTimerChange = useEffectEvent(() => {
    const after = store.getSnapshot().view
    if (!runningCommand.current) {
      queueFocus(popOutFocusOnTimerChange(latestScreen.current, lastView.current, after))
    }
    lastView.current = after
    setScreen(currentScreen(latestScreen.current, after))
  })
  useEffect(() => store.subscribe(() => onTimerChange()), [store])

  useEffect(() => {
    const target = pendingFocus.current
    pendingFocus.current = null
    if (target === 'keep_going') {
      keepGoingButton.current?.focus()
    } else if (target === 'stop' && secondaryButton.current !== null) {
      secondaryButton.current.focus()
    } else if (target !== null) {
      primaryButton.current?.focus()
    }
  })

  // Space and S while the pop-out has focus (D-120), with the main tab's guards and the
  // Keyboard shortcuts setting as the session log has it now (D-115).
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const now = store.getSnapshot().view
    const result = popOutShortcutFor(event, {
      target: keyTargetOf(keyTargetIn(popOut, event.target)),
      promptOpen: currentScreen(latestScreen.current, now).askingStop,
      shortcutsOn: settingsInEffect(storageSnapshot()).keyboardShortcuts,
      view: now,
    })
    if (result.preventDefault) {
      event.preventDefault()
    }
    const pressed = result.event
    if (pressed?.type === 'act' || pressed?.type === 'keep_going' || pressed?.type === 'discard') {
      dispatch(pressed)
    }
  })
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => onKeyDown(event)
    popOut.addEventListener('keydown', listener)
    return () => popOut.removeEventListener('keydown', listener)
  }, [popOut])

  const PrimaryIcon = ICONS[shown.primary.icon]
  const { secondary } = shown
  const SecondaryIcon = secondary === null ? null : ICONS[secondary.icon]

  return (
    <div ref={bar} className="popout" data-tone={shown.tone}>
      {/* Keyed, so React replaces the row: reusing it would turn the focused Keep going into another button. */}
      {shown.asking ? (
        // Inline, as in the main tab (D-74). Keep going has focus, so a stray Enter or Space is safe.
        <div key="prompt" className="popout-prompt" role="group" aria-labelledby="popout-prompt-question">
          <p id="popout-prompt-question" className="popout-prompt-question">
            {DISCARD_PROMPT.question}
          </p>
          <button ref={keepGoingButton} type="button" className="popout-text-button popout-keep-going" onClick={() => dispatch({ type: 'keep_going' })}>
            {DISCARD_PROMPT.keepGoing}
          </button>
          <button type="button" className="popout-text-button" onClick={() => dispatch({ type: 'discard' })}>
            {DISCARD_PROMPT.discard}
          </button>
        </div>
      ) : (
        <div key="bar" className="popout-bar" role="group" aria-label={POP_OUT_WORDS.barLabel}>
          {/* The ring fills around Start/Pause as running time passes; the time says it in words. */}
          <button
            ref={primaryButton}
            type="button"
            className="popout-primary"
            aria-label={shown.primary.label}
            title={shown.primary.label}
            onClick={() => dispatch({ type: 'act', action: shown.primary.action })}
          >
            <svg className="popout-ring" viewBox="0 0 100 100" aria-hidden="true">
              <circle className="popout-ring-track" cx="50" cy="50" r="45" />
              <circle
                className="popout-ring-fill"
                cx="50"
                cy="50"
                r="45"
                pathLength={100}
                strokeDasharray={`${shown.ring * 100} 100`}
                data-empty={shown.ring === 0}
              />
            </svg>
            <span className="popout-primary-disc">
              <PrimaryIcon />
            </span>
          </button>
          {/* role="timer" is not a live region: screen readers aren't told every second. */}
          <p className="popout-time tabular-nums" role="timer">
            {shown.time}
          </p>
          {/* Each run stays whole, so the label wraps only after a "·" (D-108). They never reorder: keyed by position. */}
          <p className="popout-mode">
            {shown.modeRuns.map((run, index) => (
              <Fragment key={index}>
                {index > 0 ? ' ' : null}
                <span className="popout-mode-run">{run}</span>
              </Fragment>
            ))}
          </p>
          <div className="popout-slot">
            {secondary !== null && SecondaryIcon !== null && (
              // Keyed by what it does: Stop and Skip break are different buttons, so focus never carries from one to the other.
              <button
                key={secondary.action}
                ref={secondaryButton}
                type="button"
                className="popout-icon-button"
                aria-label={secondary.label}
                title={secondary.label}
                onClick={() => dispatch({ type: 'act', action: secondary.action })}
              >
                <span className="popout-icon-button-face">
                  <SecondaryIcon />
                </span>
              </button>
            )}
          </div>
          {/* Show more goes here in slice 11b (D-118): its place is kept, so nothing moves when it arrives. */}
          <div className="popout-slot" />
        </div>
      )}
      {/* Always in the window, so each change of state is read out when it happens (D-107, D-120). */}
      <p className="popout-status visually-hidden" role="status">
        {spoken}
      </p>
    </div>
  )
}
