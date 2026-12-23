import { FINISHED_WORDS, type FinishedList as FinishedListView } from '../stats/finished.ts'
import './FinishedList.css'

/** The check before a finished session: filled, with the card's color for the tick (handoff 3.5). */
function DoneIcon() {
  return (
    <svg className="finished-check" width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <circle cx="9" cy="9" r="8.4" />
      <path d="M5.6 9.3l2.3 2.3 4.5-4.9" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export interface FinishedListProps {
  /** With at least one row: without any, there is no heading either. */
  readonly list: FinishedListView
  /** A row that joined has dropped in, to its end. */
  readonly onDropped: (id: string) => void
}

/**
 * Today's finished sessions, under the card (handoff 4.5). Display only
 * (D-69): the rows, their words and which of them drop in come from
 * finished.ts.
 *
 * A row is plain text until slice R6, which opens it. Screen readers hear it
 * as one sentence, and nothing when it joins: the end of the session is
 * already announced.
 */
export function FinishedList({ list, onDropped }: FinishedListProps) {
  return (
    <section className="finished" aria-label={FINISHED_WORDS.section}>
      <h2 className="finished-heading">{FINISHED_WORDS.heading}</h2>
      <ul className="finished-list" data-hours={list.hasHours}>
        {list.rows.map((row) => (
          // The drop is the row's only animation. Once it has run, the row is like any other, so nothing can start it again.
          <li key={row.id} className="finished-row" data-joined={list.joined.has(row.id)} onAnimationEnd={() => onDropped(row.id)}>
            <DoneIcon />
            <span className="finished-words" aria-hidden="true">
              <span className="finished-name">{row.name}</span>
              {row.tag !== null && <span className="finished-tag">{row.tag}</span>}
            </span>
            <span className="finished-start tabular-nums" aria-hidden="true">
              {row.start}
            </span>
            <span className="finished-length tabular-nums" aria-hidden="true">
              {row.length}
            </span>
            <span className="visually-hidden">{row.spoken}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}
