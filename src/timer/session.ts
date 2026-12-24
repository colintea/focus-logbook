import type { EndedCountdown, EndReason } from './countdown.ts'
import { localDateIn, utcOffsetMinutesIn } from './localTime.ts'

/** A session counts, and is saved, only with at least 15 minutes focused (D-07). */
export const MIN_COUNTED_SECONDS = 15 * 60

export type FocusOutcome = 'completed' | 'stopped_early' | 'auto_ended'

/**
 * A saved focus session, in the spec 10.1 shape. The user ID and the server's
 * received-at time are added by the API in phase 3.
 *
 * What happened never changes. What it is called can (D-148): the task name,
 * the tag, the note and the deleted flag, only through changedSession
 * (sessionChange.ts). A session saved before database version 6 has no
 * taskName, note, deleted or changedAt in storage; checkSessionRecord reads it
 * as no name, no note, not deleted and never changed.
 */
export interface SessionRecord {
  /** Made on the device, so uploading the same session twice never duplicates it (D-16). */
  readonly id: string
  /** What was worked on, at most 120 characters with no spaces at the ends; '' for no name (D-147). */
  readonly taskName: string
  readonly tagId: string | null
  /** Plain text, exactly as typed; '' for none (D-147). At most 100,000 characters: 5,000 can be typed, but two notes can be kept as one (D-178). */
  readonly note: string
  /** A deleted session is kept with this flag set and counts nowhere, so the deletion can be undone, and can sync in phase 3 (D-148). */
  readonly deleted: boolean
  /** When its name, tag, note or deletion last changed after it was saved, UTC, ISO 8601, whole seconds; null if never. */
  readonly changedAt: string | null
  /** UTC, ISO 8601. */
  readonly startedAt: string
  /** UTC, ISO 8601: when the countdown reached zero, Stop was pressed, or the 60-minute pause ran out (D-64). */
  readonly endedAt: string
  /** The device's local date when the session started, YYYY-MM-DD (D-10, D-11). */
  readonly localDate: string
  /** The device's IANA time zone when the session started. */
  readonly timeZone: string
  /** Local time minus UTC at the start, in minutes (-300 for Toronto in winter). */
  readonly utcOffsetMinutes: number
  readonly plannedMinutes: number
  readonly focusedSeconds: number
  /** The periods the timer was running, in order, in UTC; they add up to focusedSeconds (D-63). */
  readonly stretches: readonly { readonly start: string; readonly end: string }[]
  readonly outcome: FocusOutcome
}

/** How a focus session ended: saved with its record, or discarded with nothing stored. */
export type FocusEnd =
  | { readonly type: 'focus_saved'; readonly record: SessionRecord }
  | { readonly type: 'focus_discarded'; readonly outcome: FocusOutcome; readonly focusedSeconds: number }

const FOCUS_OUTCOME: { readonly [R in EndReason]: FocusOutcome } = {
  completed: 'completed',
  stopped: 'stopped_early',
  auto_ended: 'auto_ended',
}

const toIso = (instant: number): string => new Date(instant).toISOString()

/**
 * Turns an ended focus countdown into a saved record, or discards it when
 * under 15 minutes were focused. Running periods shorter than a second leave
 * no stretch (they add nothing to the focused time).
 */
export function endFocusSession(
  countdown: EndedCountdown,
  details: {
    readonly taskName: string
    readonly tagId: string | null
    /** Its copy of the note on the card, or nothing if it gets none (D-178). */
    readonly note?: string
    readonly timeZone: string
    readonly newSessionId: () => string
  },
): FocusEnd {
  const outcome = FOCUS_OUTCOME[countdown.endReason]
  const stretches = countdown.stretches.filter((stretch) => stretch.end > stretch.start)
  const focusedSeconds = stretches.reduce((sum, stretch) => sum + (stretch.end - stretch.start), 0) / 1000
  if (focusedSeconds < MIN_COUNTED_SECONDS) {
    return { type: 'focus_discarded', outcome, focusedSeconds }
  }
  return {
    type: 'focus_saved',
    record: {
      id: details.newSessionId(),
      taskName: details.taskName,
      tagId: details.tagId,
      note: details.note ?? '',
      deleted: false,
      changedAt: null,
      startedAt: toIso(countdown.startedAt),
      endedAt: toIso(countdown.endedAt),
      localDate: localDateIn(countdown.startedAt, details.timeZone),
      timeZone: details.timeZone,
      utcOffsetMinutes: utcOffsetMinutesIn(countdown.startedAt, details.timeZone),
      plannedMinutes: countdown.plannedMinutes,
      focusedSeconds,
      stretches: stretches.map((stretch) => ({ start: toIso(stretch.start), end: toIso(stretch.end) })),
      outcome,
    },
  }
}
