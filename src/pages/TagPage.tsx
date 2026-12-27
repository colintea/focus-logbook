import { memo, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { TagPageIcon } from '../components/icons.tsx'
import { useFocusHeld } from '../components/useFocusHeld.ts'
import { shownSessions } from '../shell/aroundCard.ts'
import type { ShownPage } from '../shell/pages.ts'
import type { TroubleLine } from '../shell/troubleLine.ts'
import { TroubleRow } from '../shell/TroubleRow.tsx'
import { sessionsWithTag, startShown, TAG_PAGE_WORDS, type TagNumbers, tagNumbers, tagSentence } from '../stats/tagPage.ts'
import { useSessionLog } from '../storage/useSessionLog.ts'
import type { Tag } from '../timer/tags.ts'
import type { TaskTaken } from '../timer/timerStore.ts'
import { useTimer } from '../timer/useTimer.ts'
import { HistoryList } from './HistoryList.tsx'
import { Bars, Line } from './HistoryParts.tsx'
import { TagOptions } from './TagOptions.tsx'
import { TagTitle } from './TagTitle.tsx'
import { useCardForRows } from './useCardForRows.ts'
import { useSessionsToCount } from './useSessionsToCount.ts'
import './TagPage.css'

/** No row says its tag here: it is the page's (handoff 4.7). */
const NO_TAGS: readonly Tag[] = []

/** The line under the title, and the last 7 days unless its last session was before them. */
const Numbers = memo(function Numbers({ name, numbers, today }: { readonly name: string; readonly numbers: TagNumbers | null; readonly today: string }) {
  return (
    <>
      <p className="page-say">
        <Line parts={tagSentence(name, numbers, today)} />
      </p>
      {numbers?.isRecent === true && <Bars bars={numbers.bars} />}
    </>
  )
})

export interface TagPageProps {
  readonly page: Extract<ShownPage, { readonly kind: 'tag' }>
  readonly trouble: TroubleLine | null
  /** The cursor came into the title, or left it: until then the page stays (Shell.tsx). */
  readonly onNaming: (isNaming: boolean) => void
  /** Start a session: Today opens, with this tag on the card (Shell.tsx). */
  readonly onStart: () => void
  /** Delete tag. If that can't be saved the page stays, with focus on the options button. */
  readonly onDelete: () => void
  /** Work on this again put a task on the card: Today opens (Shell.tsx). */
  readonly onAgain: (taken: TaskTaken) => void
}

/**
 * A tag's page (handoff 4.7; spec 5, 6.6; D-154, D-184, D-186): its name, Start
 * a session and its options, its time in a sentence, the last 7 days, and its
 * sessions by day. Display only (D-69): the numbers and words come from
 * tagPage.ts, and the list is History's (HistoryList.tsx), with every rule it
 * has there.
 *
 * While the cursor is in the title the page stays as it is. The shell keeps
 * showing it, whatever becomes of the tag; this component keeps today's date,
 * so midnight changes nothing either.
 */
export function TagPage({ page, trouble, onNaming, onStart, onDelete, onAgain }: TagPageProps) {
  const { tagId, name, readable } = page
  const log = useSessionLog()
  const { snapshot } = useTimer()
  const card = useCardForRows()
  // Each visit starts the list over, a press on this tag in the sidebar while it shows too (D-183, D-186).
  const visit = useLocation().key

  const todayNow = snapshot.view.today
  const [heldToday, setHeldToday] = useState<string | null>(null)
  const today = heldToday ?? todayNow

  const allSessions = shownSessions(log)
  const sessions = useMemo(() => (allSessions === null ? null : sessionsWithTag(allSessions, tagId)), [allSessions, tagId])
  const counted = useSessionsToCount(sessions)
  const numbers = useMemo(() => (counted === null ? null : tagNumbers(counted, today)), [counted, today])
  const from = useMemo(
    () => ({ sessions, today, tags: NO_TAGS, lastReadTags: NO_TAGS, locale: undefined, totals: numbers?.totals ?? null, place: 0, newest: null }),
    [sessions, today, numbers],
  )

  const field = useRef<HTMLInputElement>(null)
  const holdFocus = useFocusHeld()

  function onNamingHere(isNaming: boolean): void {
    setHeldToday(isNaming ? todayNow : null)
    onNaming(isNaming)
  }

  function onRename(): void {
    field.current?.focus()
    field.current?.select()
  }

  return (
    <div className="tag-page">
      <header className="page-header tag-header">
        <TagPageIcon size={26} />
        <TagTitle tagId={tagId} name={name} readOnly={!readable} field={field} onNaming={onNamingHere} />
        {startShown(readable, card) && (
          <div className="tag-start">
            <button ref={holdFocus} type="button" className="tag-start-button" onClick={onStart}>
              {TAG_PAGE_WORDS.start}
            </button>
          </div>
        )}
        {readable && <TagOptions holdFocus={holdFocus} onRename={onRename} onDelete={onDelete} />}
      </header>
      <TroubleRow line={trouble} />
      {/* Only one line at a time (spec 6.10): "Nothing here yet" goes for one about trouble. */}
      {sessions !== null && (numbers !== null || trouble === null) && <Numbers name={name} numbers={numbers} today={today} />}
      <HistoryList key={visit} from={from} card={card} fades={false} onAgain={onAgain} />
    </div>
  )
}
