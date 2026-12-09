import { type ComponentType, useEffect } from 'react'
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

/**
 * The timer screen (spec 6.2, 6.3). Display only (D-69): every rule and every
 * word shown comes from src/timer, and the buttons call the timer logic.
 *
 * Not here yet: inline time edit and shortcuts (slice 6), the Today total
 * (slice 7), preset chips (slice 8), the tag picker (slice 9; its place below
 * the time is kept empty), chime and notification (slice 10).
 */
export function TimerPage() {
  const { snapshot, act } = useTimer()
  const { state, view, announcement } = snapshot
  const { primary, secondary } = timerControls(view)
  const next = nextLine(view, state.preset)
  const paused = pausedLabel(view)
  const title = tabTitle(view)

  useEffect(() => {
    document.title = title
  }, [title])

  return (
    <section className="timer" data-mode={view.mode} aria-labelledby="timer-heading">
      <h1 id="timer-heading" className="visually-hidden">
        Timer
      </h1>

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

      {/* role="timer" is not a live region: screen readers aren't told every second. */}
      <p className="timer-time tabular-nums" role="timer">
        {formatClock(view.remainingSeconds)}
      </p>

      <div className="timer-below">{next !== null && <p>{next}</p>}</div>

      <div className="timer-buttons">
        <button type="button" className="timer-button timer-primary" onClick={() => act(primary.action)}>
          <ButtonFaces faces={BUTTON_FACES.primary} current={primary} />
        </button>
        <button
          type="button"
          className="timer-button timer-secondary"
          disabled={!secondary.enabled}
          onClick={() => act(secondary.action)}
        >
          <ButtonFaces faces={BUTTON_FACES.secondary} current={secondary} />
        </button>
      </div>

      {/* Changes of state only: session ended, break started, paused (spec 6.3). */}
      <p className="visually-hidden" role="status">
        {announcement}
      </p>
    </section>
  )
}
