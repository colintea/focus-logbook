/**
 * For tests only (the app never imports it): saved session records that pass
 * checkSessionRecord, built from a local date and a few numbers, so stats
 * tests can say what matters (the date, the stretches, the outcome, the tag)
 * and nothing else.
 */

import type { FocusOutcome, SessionRecord } from '../timer/session.ts'
import { parseUtcSecond, toUtcSecond } from '../timer/validation.ts'

let sessionCount = 0

/** A fresh UUID each call: 00000000-0000-4000-9000-000000000001, …002, and so on. */
function nextSessionId(): string {
  sessionCount += 1
  return `00000000-0000-4000-9000-${String(sessionCount).padStart(12, '0')}`
}

export interface SessionOptions {
  /** When the first stretch starts, UTC, as stored (`2026-12-19T15:00:00.000Z`). Default: 15:00 UTC on the local date. */
  readonly start?: string
  /** Focused seconds, as one stretch from the start. Default 25 minutes. Ignored when `stretches` is given. */
  readonly focusedSeconds?: number
  /** Running stretches as [from, to] seconds after `start`, in order and not overlapping. */
  readonly stretches?: readonly (readonly [number, number])[]
  readonly outcome?: FocusOutcome
  readonly tagId?: string | null
  readonly taskName?: string
  readonly note?: string
  readonly deleted?: boolean
  readonly timeZone?: string
  readonly utcOffsetMinutes?: number
}

/**
 * A valid saved session on `localDate`. The planned length is the focused
 * time in whole minutes, rounded up, at least 15; the session ends with its
 * last stretch.
 */
export function sessionOn(localDate: string, options: SessionOptions = {}): SessionRecord {
  const start = options.start ?? `${localDate}T15:00:00.000Z`
  const startAt = parseUtcSecond(start)
  if (startAt === null) {
    throw new Error(`Not a stored UTC time: ${start}`)
  }
  const spans = options.stretches ?? [[0, options.focusedSeconds ?? 25 * 60]]
  const focusedSeconds = spans.reduce((sum, [from, to]) => sum + (to - from), 0)
  const at = (offsetSeconds: number): string => toUtcSecond(startAt + offsetSeconds * 1000)
  return {
    id: nextSessionId(),
    taskName: options.taskName ?? '',
    tagId: options.tagId ?? null,
    note: options.note ?? '',
    deleted: options.deleted ?? false,
    changedAt: null,
    startedAt: start,
    endedAt: at(spans[spans.length - 1][1]),
    localDate,
    timeZone: options.timeZone ?? 'America/Toronto',
    utcOffsetMinutes: options.utcOffsetMinutes ?? -300,
    plannedMinutes: Math.max(15, Math.ceil(focusedSeconds / 60)),
    focusedSeconds,
    stretches: spans.map(([from, to]) => ({ start: at(from), end: at(to) })),
    outcome: options.outcome ?? 'completed',
  }
}

/**
 * A session as databases before version 6 stored it: with no task name, note,
 * deleted flag or time of change (D-148).
 */
export function asVersion5Session(session: SessionRecord): unknown {
  const { taskName: _taskName, note: _note, deleted: _deleted, changedAt: _changedAt, ...older } = session
  return older
}

/** `minutes` minutes as seconds, plus `seconds`. */
export const minutes = (count: number, seconds = 0): number => count * 60 + seconds
