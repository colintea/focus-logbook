/**
 * A finished session's open row (spec 3.5, 6.8; handoff 4.5; D-172, D-179):
 * what it shows while something is typed in it, when it can be worked on
 * again, when its trash can takes a press, where keyboard focus goes when a row
 * leaves the list, and how far the page scrolls when one opens.
 *
 * Pure functions, so these rules are tested here and the list only renders
 * the result and moves focus (D-69). What typing in a row does and when it is
 * saved is in storage/rowEdits.ts.
 */

import { type FinishedRow, spokenRow } from '../stats/finished.ts'
import type { TypedInRow } from '../storage/rowEdits.ts'
import { sameName } from '../timer/names.ts'
import type { TimerView } from '../timer/timer.ts'
import { keptTaskName } from '../timer/validation.ts'

export const ROW_WORDS = {
  /** The name's field, for screen readers. */
  name: 'Task name',
  /** The note's field while it is empty. */
  noteHint: 'Add a note',
  /** The note's field, for screen readers. */
  noteOf: (name: string): string => `Note for ${name}`,
  /** The trash can's name and tooltip (D-194). */
  delete: 'Delete this session',
  again: 'Work on this again',
} as const

/** A row with what is typed in it and not saved yet. */
export interface RowShown extends FinishedRow {
  /** What the name's field says, letter by letter. The row's `name` only follows a name there is. */
  readonly nameTyped: string
}

export function rowShown(row: FinishedRow, typed: TypedInRow | undefined): RowShown {
  const nameTyped = typed?.name ?? row.name
  const name = keptTaskName(nameTyped) || row.name
  const shown = { ...row, name, hasName: row.hasName || name !== row.name, note: typed?.note ?? row.note }
  return { ...shown, nameTyped, spoken: typed === undefined ? row.spoken : spokenRow(shown) }
}

/** The card, as far as "Work on this again" cares. */
export interface CardForRows {
  /** This tab runs the timer. */
  readonly hasTimer: boolean
  /** The name on the card. */
  readonly taskName: string
  readonly view: Pick<TimerView, 'mode' | 'status'>
}

/**
 * "Work on this again" can put another task on the card. Not the one that is
 * on it, nor a session without a name, which has no task; not while a session
 * runs or is paused, and not in a tab without the timer (D-172). On a break it
 * can.
 */
export function canWorkOnAgain({ name, hasName }: Pick<FinishedRow, 'name' | 'hasName'>, { hasTimer, taskName, view }: CardForRows): boolean {
  const isUnderWay = view.mode === 'focus' && view.status !== 'idle'
  return hasTimer && !isUnderWay && hasName && !sameName(name, taskName)
}

/** How long after its row opens the trash can ignores the mouse and touch (D-201). */
const NO_DELETE_MS = 500

/**
 * A press on the trash can counts. It comes where the row was pressed to open
 * it, so the second press of a double-click lands on it: that one does nothing
 * (D-201). The keyboard always works, and its click has `detail` 0.
 */
export function trashTakesPress({ detail, msOpen }: { readonly detail: number; readonly msOpen: number }): boolean {
  return detail === 0 || msOpen >= NO_DELETE_MS
}

/**
 * Where keyboard focus goes from the row `id`, which was in the list
 * `before`: to that row if it is still there, else the next one, else the one
 * before it. Null when none is left: then the page's title takes it.
 */
export function rowForFocus(before: readonly string[], id: string, now: readonly string[]): string | null {
  const stillThere = new Set(now)
  const at = before.indexOf(id)
  const after = before.slice(at === -1 ? before.length : at).find((other) => stillThere.has(other))
  return after ?? before.slice(0, Math.max(at, 0)).findLast((other) => stillThere.has(other)) ?? null
}

/** The room an open row has above and below, in pixels (handoff 4.5, FinishedList.css). */
const ROOM_ABOVE = 8
const ROOM_BELOW = 16
/** What stays free under the opened row's paper and the room below it, as in the prototype. */
const TO_THE_EDGE = 14

/** The sizes scrollToShow works with, in pixels. */
export interface RowSizes {
  /** Where the row's top is in the window, as it is pressed. */
  readonly top: number
  /** How high its top part is once it is open. */
  readonly topPart: number
  /** How high what slides out from under it is. */
  readonly paper: number
  /** How much shorter the list above it gets, because the row that was open there closes. */
  readonly closesAbove: number
  readonly windowHeight: number
}

/** How far down the page scrolls so that all of a row that opens shows: 0 if it does already. */
export function scrollToShow({ top, topPart, paper, closesAbove, windowHeight }: RowSizes): number {
  return Math.max(0, top - closesAbove + ROOM_ABOVE + topPart + paper + ROOM_BELOW + TO_THE_EDGE - windowHeight)
}

/** How much shorter an open row gets when it closes: its paper, the room around it, and what its top part loses. */
export function heightOpenAdds({ paper, topPart, topPartClosed }: { readonly paper: number; readonly topPart: number; readonly topPartClosed: number }): number {
  return paper + ROOM_ABOVE + ROOM_BELOW + topPart - topPartClosed
}
