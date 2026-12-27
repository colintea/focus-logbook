import { memo } from 'react'
import { HISTORY_WORDS, type HistoryBar, type LinePart } from '../stats/history.ts'
import './HistoryPage.css'

// What History and a tag's page draw the same way (handoff 4.6, 4.7): a line with its numbers, and the last 7 days.

/** A line's words, its numbers semibold. A time is heard in words: "3h 10m" as "3 hours 10 minutes". */
export function Line({ parts }: { readonly parts: readonly LinePart[] }) {
  return parts.map((part, index) => {
    if (!part.strong) {
      return part.text
    }
    // A line's parts keep their places: the place is the key.
    return (
      <strong key={index}>
        {part.spoken === part.text ? (
          part.text
        ) : (
          <>
            <span aria-hidden="true">{part.text}</span>
            <span className="visually-hidden">{part.spoken}</span>
          </>
        )}
      </strong>
    )
  })
}

/** The last 7 days (D-34, D-153, D-182): to a screen reader a list of seven days, "Friday, 1 hour 40 minutes". */
export const Bars = memo(function Bars({ bars }: { readonly bars: readonly HistoryBar[] }) {
  return (
    <ol className="history-bars" aria-label={HISTORY_WORDS.lastSevenDays}>
      {bars.map((bar) => (
        <li key={bar.date} className="history-bar-day" data-today={bar.isToday}>
          <span className="visually-hidden">{bar.spoken}</span>
          {/* Two parts take a line each in a narrow window (HistoryPage.css). */}
          <span className="history-bar-time" data-parts={bar.time.length} aria-hidden="true">
            {bar.time.map((part, index) => (
              <span key={part}>{index === 0 ? part : ` ${part}`}</span>
            ))}
          </span>
          <span className="history-bar" data-empty={bar.isEmpty} style={{ height: `${bar.height}px` }} />
          <span aria-hidden="true">{bar.label}</span>
        </li>
      ))}
    </ol>
  )
})
