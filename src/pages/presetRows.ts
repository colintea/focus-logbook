import type { KeyboardEvent } from 'react'
import { nextRow } from '../timer/presetList.ts'

/**
 * Keyboard focus among the presets' rows (PresetRow.tsx): in the list on the
 * card, in distraction-free's menu and in the pop-out (D-195).
 */

/** Scrolls the rows, and nothing else, as little as it takes for all of this one to show. By its place, for it can still be sliding there. */
export function keepInSight(button: Element): void {
  const row = button.closest('.preset-row') as HTMLElement | null
  const rows = button.closest('.presets-rows')
  if (row !== null && rows !== null) {
    const { offsetTop, offsetHeight } = row
    rows.scrollTop = Math.max(offsetTop + offsetHeight - rows.clientHeight, Math.min(rows.scrollTop, offsetTop))
  }
}

/** Puts focus on a row, or on New preset under them. The page doesn't scroll for it; the menu does, whose rows don't scroll by themselves. */
export function focusOnRow(button: HTMLElement): void {
  button.focus({ preventScroll: button.closest('.bare-menu') === null })
  keepInSight(button)
}

/** Puts focus on the row of a preset, or on what holds them if there is no such row: while they can't be read, that is one line. */
export function focusOnPreset(root: HTMLElement | null, presetId: string): void {
  const row = [...(root?.querySelectorAll<HTMLElement>('.preset-row') ?? [])].find(({ dataset }) => dataset.preset === presetId)
  const pick = row?.querySelector<HTMLElement>('.preset-pick') ?? null
  if (pick === null) {
    root?.focus({ preventScroll: true })
  } else {
    focusOnRow(pick)
  }
}

/** Up, Down, Home and End over the rows in `root`, and `more` after them. From a pencil they go to the next row, not to the next pencil. */
export function moveOverRows(root: HTMLElement | null, event: KeyboardEvent<HTMLElement>, more = ''): void {
  const { target } = event
  const all = [...(root?.querySelectorAll<HTMLElement>(`.preset-pick${more}`) ?? [])]
  // By the page's own elements: in the pop-out they belong to another window, where `instanceof` says no.
  const at = all.findIndex((item) => (item.closest('.preset-row') ?? item).contains(target as Node))
  const to = at === -1 ? null : nextRow(event, at, all.length)
  if (to !== null) {
    event.preventDefault()
    focusOnRow(all[to])
  }
}
