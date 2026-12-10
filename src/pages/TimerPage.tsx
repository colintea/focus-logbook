import { type ComponentType, type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'
import { PauseIcon, PlayIcon, SkipIcon, StopIcon } from '../components/icons.tsx'
import {
  BUTTON_FACES,
  dotStates,
  formatClock,
  modeLabel,
  nextLine,
  pausedLabel,
  progressLabel,
  tabTitle,
  type TimerAction,
  type TimerButtonFace,
  timerControls,
} from '../timer/display.ts'
import { keyTargetOf, shortcutFor, shortcutHints } from '../timer/shortcuts.ts'
import { EDIT_WORDS, lengthButtonPrefix, lengthFieldName } from '../timer/timeEdit.ts'
import {
  currentScreen,
  DISCARD_PROMPT,
  type FocusTarget,
  SCREEN_AT_REST,
  runScreenCommand,
  type ScreenEvent,
  type ScreenState,
  screenStep,
} from '../timer/timerScreen.ts'
import { useTimer } from '../timer/useTimer.ts'
import './TimerPage.css'

/** The icon beside each button label. */
const ACTION_ICONS: { readonly [A in TimerAction]: ComponentType } = {
  start: PlayIcon,
  resume: PlayIcon,
  pause: PauseIcon,
  stop: StopIcon,
  skip: SkipIcon,
}

/**
 * A button's content at a fixed width: every face the button can show sits in
 * the same grid cell, and only the current one is visible (and read by screen
 * readers). The button is as wide as its longest face in any mode and font,
 * so it never changes width when its label changes.
 */
function ButtonFaces({ faces, current }: { faces: readonly TimerButtonFace[]; current: TimerButtonFace }) {
  return (
    <span className="timer-button-faces">
      {faces.map((face) => {
        const isCurrent = face.label === current.label
        const Icon = ACTION_ICONS[face.action]
        return (
          <span
            key={face.label}
            className="timer-button-face"
            data-current={isCurrent}
            aria-hidden={isCurrent ? undefined : true}
          >
            <Icon />
            {face.label}
          </span>
        )
      })}
    </span>
  )
}

/** Focus has fallen to the page: the focused element was removed. */
function isFocusLost(): boolean {
  return document.activeElement === null || document.activeElement === document.body
}

/**
 * The timer screen (spec 6.2, 6.3). Display only (D-69): every rule and every
 * word shown comes from src/timer. The inline time edit and the discard prompt
 * follow timerScreen.ts, and the shortcuts shortcuts.ts; this component renders
 * their state, runs the timer commands they return and moves keyboard focus.
 *
 * Not here yet: the Today total (slice 7), preset chips (slice 8), the tag
 * picker and T (slice 9; its place below the time is kept empty), chime,
 * notification and the shortcuts setting (slice 10).
 */
export function TimerPage() {
  const { snapshot, store } = useTimer()
  const { state, view, announcement } = snapshot
  const [storedScreen, setStoredScreen] = useState<ScreenState>(SCREEN_AT_REST)
  // The latest screen state, for an event that comes before React re-renders
  // (the field's blur as it closes on Enter or Esc).
  const latestScreen = useRef<ScreenState>(SCREEN_AT_REST)
  const screen = currentScreen(storedScreen, view)

  const editField = useRef<HTMLInputElement>(null)
  const timeButton = useRef<HTMLButtonElement>(null)
  const primaryButton = useRef<HTMLButtonElement>(null)
  const stopButton = useRef<HTMLButtonElement>(null)
  const keepGoingButton = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<FocusTarget | null>(null)
  const promptOpener = useRef<Element | null>(null)
  const promptWasOpen = useRef(false)

  const { primary, secondary } = timerControls(view)
  const next = nextLine(view, state.preset)
  const paused = pausedLabel(view)
  const title = tabTitle(view)

  useEffect(() => {
    document.title = title
  }, [title])

  /** Runs a user event: the next screen state, the timer command, and where focus goes after the render. */
  function dispatch(event: ScreenEvent): void {
    // Catch up with the clock first, so the event meets the timer as it is right now.
    store.tick()
    const result = screenStep(latestScreen.current, event, store.getSnapshot().view)
    if (result.focus === 'keep_going') {
      promptOpener.current = document.activeElement
    }
    latestScreen.current = result.screen
    setStoredScreen(result.screen)
    pendingFocus.current = result.focus ?? pendingFocus.current
    runScreenCommand(store, result.command)
  }

  // Keep the stored state in step with the timer whenever it changes: once the
  // run starts the edit is gone, and once 15:00 closes the prompt it stays
  // closed, so a later session doesn't find it open.
  useEffect(
    () =>
      store.subscribe(() => {
        const inStep = currentScreen(latestScreen.current, store.getSnapshot().view)
        if (inStep !== latestScreen.current) {
          latestScreen.current = inStep
          setStoredScreen(inStep)
        }
      }),
    [store],
  )

  function moveFocus(target: FocusTarget): void {
    if (target === 'edit_field') {
      editField.current?.focus()
      editField.current?.select()
    } else if (target === 'time') {
      timeButton.current?.focus()
    } else if (target === 'primary') {
      primaryButton.current?.focus()
    } else if (target === 'keep_going') {
      keepGoingButton.current?.focus()
    } else {
      // Back where the prompt was opened from. S pressed on the page leaves
      // focus on the page; the Stop button that opened it was replaced by the
      // prompt, so its new self takes focus (or the main button, if Stop is
      // no longer usable).
      const opener = promptOpener.current
      promptOpener.current = null
      if (opener === document.body) {
        return
      }
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus()
      } else if (stopButton.current !== null && !stopButton.current.disabled) {
        stopButton.current.focus()
      } else {
        primaryButton.current?.focus()
      }
    }
  }

  useEffect(() => {
    let target = pendingFocus.current
    pendingFocus.current = null
    // The prompt closed by itself (focused time reached 15:00, D-74). If one of its buttons had focus, put focus back.
    if (target === null && promptWasOpen.current && !screen.askingStop && isFocusLost()) {
      target = 'prompt_opener'
    }
    promptWasOpen.current = screen.askingStop
    if (target !== null) {
      moveFocus(target)
    }
  })

  // Shortcuts work while this page is open, and only here (D-75).
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const now = store.getSnapshot().view
    const result = shortcutFor(event, {
      target: keyTargetOf(event.target instanceof HTMLElement ? event.target : null),
      promptOpen: currentScreen(latestScreen.current, now).askingStop,
      view: now,
    })
    if (result.preventDefault) {
      event.preventDefault()
    }
    if (result.event !== null) {
      dispatch(result.event)
    }
  })
  useEffect(() => {
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  const { edit } = screen
  const editError = edit?.error ?? null
  const time = formatClock(view.remainingSeconds)

  let timeElement: ReactNode
  if (edit !== null) {
    timeElement = (
      <div className="timer-edit">
        <label htmlFor="timer-edit-field" className="visually-hidden">
          {lengthFieldName(view.mode)}
        </label>
        <input
          ref={editField}
          id="timer-edit-field"
          className="timer-time timer-edit-field tabular-nums"
          // Sized to what is typed, so the unit stays beside the number.
          style={{ width: `${Math.max(2, edit.text.length)}ch` }}
          type="text"
          inputMode="numeric"
          enterKeyHint="done"
          autoComplete="off"
          spellCheck={false}
          value={edit.text}
          aria-invalid={editError !== null}
          aria-describedby={editError !== null ? 'timer-edit-error' : undefined}
          onChange={(event) => dispatch({ type: 'edit_text', text: event.target.value })}
          onKeyDown={(event) => {
            // preventDefault: focus moves to the time while this key is still
            // down, and the browser would let Enter press that button too.
            if (event.key === 'Enter') {
              event.preventDefault()
              dispatch({ type: 'edit_enter' })
            } else if (event.key === 'Escape') {
              event.preventDefault()
              dispatch({ type: 'edit_escape' })
            }
          }}
          onBlur={() => dispatch({ type: 'edit_blur' })}
        />
        <span className="timer-edit-unit" aria-hidden="true">
          {EDIT_WORDS.unit}
        </span>
      </div>
    )
  } else if (view.status === 'idle') {
    // Before the run starts, the time is a button that opens the edit (D-29, D-35).
    timeElement = (
      <button
        ref={timeButton}
        type="button"
        className="timer-time timer-time-button tabular-nums has-tooltip"
        aria-describedby="timer-time-tooltip"
        onClick={() => dispatch({ type: 'open_edit' })}
      >
        <span className="visually-hidden">{`${lengthButtonPrefix(view.mode)} `}</span>
        {time}
        <span id="timer-time-tooltip" className="tooltip" aria-hidden="true">
          {EDIT_WORDS.tooltip}
        </span>
      </button>
    )
  } else {
    // role="timer" is not a live region: screen readers aren't told every second.
    timeElement = (
      <p className="timer-time tabular-nums" role="timer">
        {time}
      </p>
    )
  }

  return (
    <section className="timer" data-mode={view.mode} aria-labelledby="timer-heading">
      <h1 id="timer-heading" className="visually-hidden">
        Timer
      </h1>

      <div className="timer-main">
        <div className="timer-status">
          {paused !== null && <p className="timer-paused">{paused}</p>}
          <p className="timer-mode">{modeLabel(view)}</p>
          {/* The label says the same in words, so screen readers skip the dots. */}
          <div className="timer-dots" aria-hidden="true">
            {dotStates(view).map((dot, index) => (
              // The dots never reorder, so their position is their identity.
              <span key={index} className="timer-dot" data-state={dot} />
            ))}
          </div>
        </div>

        <div
          className="timer-progress"
          role="progressbar"
          aria-label={progressLabel(view.mode)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(view.progress * 100)}
        >
          <div className="timer-progress-fill" style={{ width: `${view.progress * 100}%` }} />
        </div>

        {timeElement}

        <div className="timer-below">
          {/* While the edit is open: the allowed range after Enter on a value that can't be used, read out at once. */}
          {edit !== null && (
            <p id="timer-edit-error" className="timer-edit-error" role="alert">
              {editError}
            </p>
          )}
          {editError === null && next !== null && <p>{next}</p>}
        </div>

        {/* Keyed, so React replaces the row: reusing it would turn the focused Keep going into Stop, focus and all. */}
        {screen.askingStop ? (
          // Inline, not a browser dialog (D-74). Keep going has focus, so a stray Enter or Space is safe.
          <div
            key="prompt"
            className="timer-buttons timer-prompt"
            role="group"
            aria-labelledby="timer-prompt-question"
          >
            <p id="timer-prompt-question" className="timer-prompt-question">
              {DISCARD_PROMPT.question}
            </p>
            <button
              ref={keepGoingButton}
              type="button"
              className="timer-button timer-primary"
              onClick={() => dispatch({ type: 'keep_going' })}
            >
              {DISCARD_PROMPT.keepGoing}
            </button>
            <button type="button" className="timer-button timer-secondary" onClick={() => dispatch({ type: 'discard' })}>
              {DISCARD_PROMPT.discard}
            </button>
          </div>
        ) : (
          <div key="buttons" className="timer-buttons">
            <button
              ref={primaryButton}
              type="button"
              className="timer-button timer-primary"
              onClick={() => dispatch({ type: 'act', action: primary.action })}
            >
              <ButtonFaces faces={BUTTON_FACES.primary} current={primary} />
            </button>
            <button
              ref={stopButton}
              type="button"
              className="timer-button timer-secondary"
              disabled={!secondary.enabled}
              onClick={() => dispatch({ type: 'act', action: secondary.action })}
            >
              <ButtonFaces faces={BUTTON_FACES.secondary} current={secondary} />
            </button>
          </div>
        )}
      </div>

      <footer className="timer-footer">
        <ul className="timer-shortcuts" aria-label="Keyboard shortcuts">
          {shortcutHints(view).map((hint) => (
            <li key={hint.key}>
              <kbd>{hint.key}</kbd> {hint.label}
            </li>
          ))}
        </ul>
      </footer>

      {/* Changes of state only: session ended, break started, paused (spec 6.3). */}
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
    </section>
  )
}
