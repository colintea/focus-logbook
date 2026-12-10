import { type ComponentType, type ReactNode, useEffect, useEffectEvent, useRef, useState } from 'react'
import { PauseIcon, PlayIcon, SkipIcon, StopIcon } from '../components/icons.tsx'
import { PopoverDialog } from '../components/PopoverDialog.tsx'
import { formatTotal, spokenTotal } from '../stats/today.ts'
import { unsavedMessage } from '../storage/sessionLog.ts'
import { useSessionLog } from '../storage/useSessionLog.ts'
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
import { EDIT_WORDS, lengthFieldName, lengthName, lengthRangeText } from '../timer/timeEdit.ts'
import {
  currentScreen,
  DISCARD_PROMPT,
  type FocusTarget,
  focusOnTimerChange,
  focusToMove,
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

/** The time edit popover's id, for the time button's aria-controls. */
const EDIT_POPOVER_ID = 'timer-edit'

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

/**
 * Is keyboard focus on the timer's own controls: the time, the edit popover,
 * the timer buttons or the discard prompt (D-77)? They carry
 * data-timer-control; the popover is found by its id.
 */
function isFocusOnTimer(): boolean {
  return document.activeElement?.closest(`[data-timer-control], #${EDIT_POPOVER_ID}`) != null
}

/**
 * The timer screen (spec 6.2, 6.3). Display only (D-69): every rule and every
 * word shown comes from src/timer. The time edit popover, the discard prompt
 * and where focus goes follow timerScreen.ts, and the shortcuts shortcuts.ts;
 * this component renders their state, runs the timer commands they return and
 * moves keyboard focus. Today's total and the unsaved-session message come
 * from the session log (src/storage, D-82, D-85).
 *
 * Not here yet: Streak (phase 2), preset chips (slice 8), the tag picker and T
 * (slice 9; its place below the time is kept empty), chime, notification and
 * the shortcuts setting (slice 10).
 */
export function TimerPage() {
  const { snapshot, store } = useTimer()
  const { state, view, announcement } = snapshot
  const { todaySeconds, unsaved } = useSessionLog()
  const saveMessage = unsavedMessage(unsaved)
  const [storedScreen, setStoredScreen] = useState<ScreenState>(SCREEN_AT_REST)
  // The latest screen state, for a key or a timer change that comes before React re-renders.
  const latestScreen = useRef<ScreenState>(SCREEN_AT_REST)
  const screen = currentScreen(storedScreen, view)

  const editField = useRef<HTMLInputElement>(null)
  const timeButton = useRef<HTMLButtonElement>(null)
  const primaryButton = useRef<HTMLButtonElement>(null)
  const stopButton = useRef<HTMLButtonElement>(null)
  const keepGoingButton = useRef<HTMLButtonElement>(null)
  const pendingFocus = useRef<FocusTarget | null>(null)
  const lastView = useRef(view)
  // A user event's own command is running: the event already said where focus goes.
  const runningCommand = useRef(false)

  const { primary, secondary } = timerControls(view)
  const next = nextLine(view, state.preset)
  const paused = pausedLabel(view)
  const title = tabTitle(view)

  useEffect(() => {
    document.title = title
  }, [title])

  /**
   * Queues a focus move for after the next render, if it applies: decided
   * now, while focus is still where the user left it (D-77).
   */
  function queueFocus(target: FocusTarget | null): void {
    const move = focusToMove(target, isFocusOnTimer())
    if (move !== null) {
      pendingFocus.current = move
    }
  }

  /** Runs a user event: the next screen state, the timer command, and where focus goes after the render. */
  function dispatch(event: ScreenEvent): void {
    // Catch up with the clock first, so the event meets the timer as it is right now.
    store.tick()
    const result = screenStep(latestScreen.current, event, store.getSnapshot().view)
    latestScreen.current = result.screen
    setStoredScreen(result.screen)
    queueFocus(result.focus)
    runningCommand.current = true
    try {
      runScreenCommand(store, result.command)
    } finally {
      runningCommand.current = false
    }
  }

  // Whenever the timer changes: a change by itself (a run that ended, the
  // prompt closing at 15:00) moves focus as timerScreen.ts says, and the
  // stored state keeps in step (once the run starts the edit is gone, and
  // once 15:00 closes the prompt it stays closed, so a later session doesn't
  // find it open).
  const onTimerChange = useEffectEvent(() => {
    const after = store.getSnapshot().view
    if (!runningCommand.current) {
      queueFocus(focusOnTimerChange(latestScreen.current, lastView.current, after))
    }
    lastView.current = after
    const inStep = currentScreen(latestScreen.current, after)
    if (inStep !== latestScreen.current) {
      latestScreen.current = inStep
      setStoredScreen(inStep)
    }
  })
  useEffect(() => store.subscribe(() => onTimerChange()), [store])

  function moveFocus(target: FocusTarget): void {
    if (target === 'edit_field') {
      editField.current?.focus()
      editField.current?.select()
    } else if (target === 'time') {
      timeButton.current?.focus()
    } else if (target === 'keep_going') {
      keepGoingButton.current?.focus()
    } else if (target === 'stop' && stopButton.current !== null && !stopButton.current.disabled) {
      stopButton.current.focus()
    } else {
      primaryButton.current?.focus()
    }
  }

  useEffect(() => {
    const target = pendingFocus.current
    pendingFocus.current = null
    if (target !== null) {
      moveFocus(target)
    }
  })

  // Shortcuts work while this page is open, and only here (D-75).
  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const now = store.getSnapshot().view
    const open = currentScreen(latestScreen.current, now)
    const result = shortcutFor(event, {
      target: keyTargetOf(event.target instanceof HTMLElement ? event.target : null),
      editOpen: open.edit !== null,
      promptOpen: open.askingStop,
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
  const time = formatClock(view.remainingSeconds)

  let timeElement: ReactNode
  if (view.status === 'idle') {
    // Before the run starts, the time is a button that opens the edit popover
    // (D-29, D-78). The digits stay as they are until a new length is saved.
    timeElement = (
      <button
        ref={timeButton}
        type="button"
        className="timer-time timer-time-button tabular-nums has-tooltip"
        aria-describedby="timer-time-tooltip"
        aria-haspopup="dialog"
        aria-expanded={edit !== null}
        aria-controls={edit !== null ? EDIT_POPOVER_ID : undefined}
        data-timer-control=""
        onClick={() => dispatch({ type: 'open_edit' })}
      >
        <span className="visually-hidden">{`${lengthName(view.mode)} `}</span>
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

        {edit !== null && (
          <PopoverDialog
            id={EDIT_POPOVER_ID}
            label={lengthName(view.mode)}
            className="timer-edit-popover"
            okLabel={EDIT_WORDS.ok}
            cancelLabel={EDIT_WORDS.cancel}
            onOk={() => dispatch({ type: 'edit_ok' })}
            onCancel={() => dispatch({ type: 'edit_cancel' })}
            onDismiss={() => dispatch({ type: 'edit_dismiss' })}
          >
            {/* The whole row is the label, so a press beside the field or on "min" goes to the field (PopoverDialog.css). */}
            <label htmlFor="timer-edit-field" className="popover-field-row">
              <span className="visually-hidden">{lengthFieldName(view.mode)}</span>
              <input
                ref={editField}
                id="timer-edit-field"
                className="popover-field tabular-nums"
                type="text"
                inputMode="numeric"
                enterKeyHint="done"
                autoComplete="off"
                spellCheck={false}
                value={edit.text}
                aria-invalid={edit.error !== null}
                aria-describedby="timer-edit-range"
                onChange={(event) => dispatch({ type: 'edit_text', text: event.target.value })}
              />
              <span className="popover-unit" aria-hidden="true">
                {EDIT_WORDS.unit}
              </span>
            </label>
            <p id="timer-edit-range" className="popover-hint" data-error={edit.error !== null}>
              {edit.error ?? lengthRangeText(view.mode)}
            </p>
            {/* What's wrong after OK or Enter, read out at once. Empty otherwise, so typing again isn't announced. */}
            <p className="visually-hidden" role="alert">
              {edit.error}
            </p>
          </PopoverDialog>
        )}

        <div className="timer-below">{next !== null && <p>{next}</p>}</div>

        {/* Keyed, so React replaces the row: reusing it would turn the focused Keep going into Stop, focus and all. */}
        {screen.askingStop ? (
          // Inline, not a browser dialog (D-74). Keep going has focus, so a stray Enter or Space is safe.
          <div
            key="prompt"
            className="timer-buttons timer-prompt"
            role="group"
            aria-labelledby="timer-prompt-question"
            data-timer-control=""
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
          <div key="buttons" className="timer-buttons" data-timer-control="">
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
        {/* A counted session that isn't saved (D-85). Screen readers get it from the status region below, once. */}
        {saveMessage !== null && (
          <p className="timer-save-message" aria-hidden="true">
            {saveMessage}
          </p>
        )}
        <ul className="timer-shortcuts" aria-label="Keyboard shortcuts">
          {shortcutHints(view).map((hint) => (
            <li key={hint.key}>
              <kbd>{hint.key}</kbd> {hint.label}
            </li>
          ))}
        </ul>
        {/*
          Shown only while the saved sessions can be read, so a wrong total
          never shows (D-82). Screen readers get the total in words, not "1h 15m".
        */}
        {todaySeconds !== null && (
          <p className="timer-today">
            Today <strong className="timer-today-value">
              <span aria-hidden="true">{formatTotal(todaySeconds)}</span>
              <span className="visually-hidden">{spokenTotal(todaySeconds)}</span>
            </strong>
          </p>
        )}
      </footer>

      {/* Changes of state only: session ended, break started, paused (spec 6.3). */}
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
      {/* Always in the page, so the message is read out when it appears. */}
      <p className="visually-hidden" role="status">
        {saveMessage ?? ''}
      </p>
    </section>
  )
}
