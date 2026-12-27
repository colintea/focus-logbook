import { memo } from 'react'
import type { FinishedRow as FinishedRowView } from '../stats/finished.ts'
import type { TypedInRow } from '../storage/rowEdits.ts'
import { FinishedRow } from './FinishedRow.tsx'
import type { CardForRows } from './openRow.ts'
import type { RowActions } from './useOpenRow.ts'
import './FinishedList.css'

export interface FinishedRowsProps {
  readonly rows: readonly FinishedRowView[]
  /** The lengths need the wider column (D-175). */
  readonly hasHours: boolean
  /** What is typed in the rows and not saved yet. */
  readonly typed: ReadonlyMap<string, TypedInRow>
  /** The open one, or null if none of these is. */
  readonly open: string | null
  /** The ones that have just joined, and drop in: only on Today. */
  readonly joined: ReadonlySet<string>
  readonly card: CardForRows
  readonly actions: RowActions
  readonly onDropped: (id: string) => void
}

/** One day's finished sessions (handoff 4.5, 4.6): the list on Today, and each day's in History. */
export const FinishedRows = memo(function FinishedRows({ rows, hasHours, typed, open, joined, card, actions, onDropped }: FinishedRowsProps) {
  return (
    <ul className="finished-list" data-hours={hasHours}>
      {rows.map((row) => (
        <FinishedRow key={row.id} row={row} typed={typed.get(row.id)} open={row.id === open} joined={joined.has(row.id)} card={card} onDropped={onDropped} {...actions} />
      ))}
    </ul>
  )
})
