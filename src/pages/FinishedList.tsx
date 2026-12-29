import { type Ref, useCallback, useMemo, useState } from 'react'
import { FINISHED_WORDS, type FinishedFrom, type FinishedList as FinishedListView, finishedList, type FinishedRow, rowDropped } from '../stats/finished.ts'
import { useRowEdits } from '../storage/useRowEdits.ts'
import { FinishedRows } from './FinishedRows.tsx'
import type { CardForRows } from './openRow.ts'
import { type FinishedHandle, useOpenRow } from './useOpenRow.ts'
import './FinishedList.css'

export interface FinishedListProps {
  readonly ref: Ref<FinishedHandle>
  /** What the rows are made from, with no sessions while they can't be read. */
  readonly from: Omit<FinishedFrom, 'held'>
  /** The card shows, or the notice in its place: the list waits for it (aroundCard.ts). */
  readonly shown: boolean
  readonly card: CardForRows
  /** Work on this again put a task on the card. */
  readonly onAgain: () => void
}

const NO_ROWS: readonly FinishedRow[] = []

/** The heading's id, which names the section: its words are there once (D-193). */
const HEADING_ID = 'finished-heading'

/**
 * The Finished list for what it is made from now (null: nothing), which also
 * knows what the list was before, so a row that joins can drop in. It follows
 * the sessions from the moment the page opens, before the list shows, and
 * starts over with the page: none drops in when you come back to it.
 */
function useFinishedList(from: FinishedFrom | null): { readonly list: FinishedListView | null; readonly onDropped: (id: string) => void } {
  const [last, setLast] = useState<FinishedListView | null>(null)
  // Worked out during the render, as React advises for state that follows props. The same list unless something changed.
  const list = finishedList(last, from)
  if (list !== last) {
    setLast(list)
  }
  const onDropped = useCallback((id: string) => setLast((now) => (now === null ? now : rowDropped(now, id))), [])
  return { list, onDropped }
}

/**
 * Today's finished sessions, under the card (handoff 4.5; D-179). Display only
 * (D-69): the rows, their words and which of them drop in come from
 * finished.ts, and what History's list does with its rows too from
 * useOpenRow.ts.
 *
 * It is always in the page, and shows nothing while there are no rows.
 */
export function FinishedList({ ref, from, shown, card, onAgain }: FinishedListProps) {
  const { snapshot, rows: edits } = useRowEdits()
  const { typed, held } = snapshot
  const { list, onDropped } = useFinishedList(from.sessions === null && held === null ? null : { ...from, held })
  const rows = list?.rows ?? NO_ROWS
  // A row you are typing in stays, also while the timer arrives in this tab.
  const listed = shown || held !== null ? rows : NO_ROWS
  const { open, actions, root, look } = useOpenRow({
    ref,
    edits,
    listed: useMemo(() => listed.map(({ id }) => id), [listed]),
    known: useMemo(() => (from.sessions === null ? null : rows.map(({ id }) => id)), [from.sessions, rows]),
    onAgain,
  })

  if (list === null || listed.length === 0) {
    return null
  }
  return (
    <section ref={root} className="finished" aria-labelledby={HEADING_ID} onFocus={look} onBlur={look}>
      <h2 id={HEADING_ID} className="finished-heading">{FINISHED_WORDS.heading}</h2>
      <FinishedRows rows={listed} hasHours={list.hasHours} typed={typed} open={open} joined={list.joined} card={card} actions={actions} onDropped={onDropped} />
    </section>
  )
}
