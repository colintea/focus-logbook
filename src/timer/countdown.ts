/**
 * One run of a countdown, for a focus session or a break:
 * idle → running ⇄ paused → ended (spec 3.2).
 *
 * Pure functions: the caller passes the current time. Time is never counted
 * in ticks. Elapsed time is the sum of the running stretches, so it stays
 * exact after a background tab, sleep or a pause (spec 3.3, D-63).
 *
 * Times are handled in whole seconds, because records store whole seconds
 * (spec 10.1): every time passed in is rounded down to the second. A time
 * earlier than the countdown's latest event (the device clock was set back)
 * is treated as that event's time, so no duration is ever negative.
 */

/** Milliseconds since the Unix epoch, as `Date.now()` returns. */
export type Instant = number

/** A period when the countdown was running, from start to end. */
export interface Stretch {
  readonly start: Instant
  readonly end: Instant
}

/** How a countdown ended: it reached zero, it was stopped, or it stayed paused too long. */
export type EndReason = 'completed' | 'stopped' | 'auto_ended'

/** A countdown paused this long ends (D-13, D-64). */
export const PAUSE_LIMIT_MS = 60 * 60 * 1000

interface Planned {
  readonly plannedMinutes: number
}

interface Started extends Planned {
  readonly startedAt: Instant
  /** Finished running stretches, in order. While running, the current one is not included yet. */
  readonly stretches: readonly Stretch[]
}

export interface IdleCountdown extends Planned {
  readonly status: 'idle'
}

export interface RunningCountdown extends Started {
  readonly status: 'running'
  readonly runningSince: Instant
}

export interface PausedCountdown extends Started {
  readonly status: 'paused'
  readonly pausedAt: Instant
}

export interface EndedCountdown extends Started {
  readonly status: 'ended'
  readonly endedAt: Instant
  readonly endReason: EndReason
}

export type Countdown = IdleCountdown | RunningCountdown | PausedCountdown | EndedCountdown

/** A countdown that hasn't ended. */
export type OpenCountdown = Exclude<Countdown, EndedCountdown>

function toWholeSecond(now: Instant): Instant {
  return Math.floor(now / 1000) * 1000
}

/** The time for a step: `now` in whole seconds, but never before `latest`, the countdown's latest event. */
function stepTime(now: Instant, latest: Instant): Instant {
  return Math.max(toWholeSecond(now), latest)
}

function plannedMs(countdown: Countdown): number {
  return countdown.plannedMinutes * 60_000
}

function finishedMs(stretches: readonly Stretch[]): number {
  return stretches.reduce((sum, stretch) => sum + (stretch.end - stretch.start), 0)
}

/** Running time so far, in milliseconds (whole seconds), never more than the planned length. */
export function elapsedMs(countdown: Countdown, now: Instant): number {
  if (countdown.status === 'idle') {
    return 0
  }
  const finished = finishedMs(countdown.stretches)
  if (countdown.status !== 'running') {
    return finished
  }
  const current = stepTime(now, countdown.runningSince) - countdown.runningSince
  return Math.min(plannedMs(countdown), finished + current)
}

/**
 * When a running countdown reaches zero, if nothing pauses or stops it: the
 * time it is resumed (or started) plus what was left of its planned length
 * then. Pauses add nothing, since only running time counts (D-63).
 */
export function zeroAt(countdown: RunningCountdown): Instant {
  return countdown.runningSince + plannedMs(countdown) - finishedMs(countdown.stretches)
}

/**
 * Brings a countdown up to `now`. A running countdown that has reached zero is
 * completed at the moment it reached zero; a countdown paused for 60 minutes
 * is auto-ended when the 60 minutes ran out. Both hold however late the call
 * comes (D-64). Otherwise the countdown is returned unchanged.
 */
export function settle(countdown: Countdown, now: Instant): Countdown {
  if (countdown.status === 'running') {
    const endsAt = zeroAt(countdown)
    if (stepTime(now, countdown.runningSince) >= endsAt) {
      return {
        status: 'ended',
        plannedMinutes: countdown.plannedMinutes,
        startedAt: countdown.startedAt,
        stretches: [...countdown.stretches, { start: countdown.runningSince, end: endsAt }],
        endedAt: endsAt,
        endReason: 'completed',
      }
    }
  }
  if (countdown.status === 'paused') {
    const pauseRunsOutAt = countdown.pausedAt + PAUSE_LIMIT_MS
    if (stepTime(now, countdown.pausedAt) >= pauseRunsOutAt) {
      return {
        status: 'ended',
        plannedMinutes: countdown.plannedMinutes,
        startedAt: countdown.startedAt,
        stretches: countdown.stretches,
        endedAt: pauseRunsOutAt,
        endReason: 'auto_ended',
      }
    }
  }
  return countdown
}

// The transitions below expect a countdown already settled at `now`;
// timer.ts always settles first.

export function startCountdown(countdown: IdleCountdown, now: Instant): RunningCountdown {
  const at = toWholeSecond(now)
  return { status: 'running', plannedMinutes: countdown.plannedMinutes, startedAt: at, stretches: [], runningSince: at }
}

export function pauseCountdown(countdown: RunningCountdown, now: Instant): PausedCountdown {
  const at = stepTime(now, countdown.runningSince)
  return {
    status: 'paused',
    plannedMinutes: countdown.plannedMinutes,
    startedAt: countdown.startedAt,
    stretches: [...countdown.stretches, { start: countdown.runningSince, end: at }],
    pausedAt: at,
  }
}

export function resumeCountdown(countdown: PausedCountdown, now: Instant): RunningCountdown {
  return {
    status: 'running',
    plannedMinutes: countdown.plannedMinutes,
    startedAt: countdown.startedAt,
    stretches: countdown.stretches,
    runningSince: stepTime(now, countdown.pausedAt),
  }
}

/** Ends a running or paused countdown at `now`: the moment Stop or Skip break was pressed. */
export function stopCountdown(countdown: RunningCountdown | PausedCountdown, now: Instant): EndedCountdown {
  if (countdown.status === 'running') {
    const at = stepTime(now, countdown.runningSince)
    return {
      status: 'ended',
      plannedMinutes: countdown.plannedMinutes,
      startedAt: countdown.startedAt,
      stretches: [...countdown.stretches, { start: countdown.runningSince, end: at }],
      endedAt: at,
      endReason: 'stopped',
    }
  }
  return {
    status: 'ended',
    plannedMinutes: countdown.plannedMinutes,
    startedAt: countdown.startedAt,
    stretches: countdown.stretches,
    endedAt: stepTime(now, countdown.pausedAt),
    endReason: 'stopped',
  }
}
