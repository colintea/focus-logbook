import { type Ref, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { focusIsLost, focusPageTitle } from '../components/focus.ts'
import { FINISHED_WORDS, type FinishedFrom, type FinishedList as FinishedListView, finishedList, rowDropped } from '../stats/finished.ts'
import { useRowEdits } from '../storage/useRowEdits.ts'
import { useSessionLogSource } from '../storage/useSessionLog.ts'
import { useTimer } from '../timer/useTimer.ts'
import { FinishedRow } from './FinishedRow.tsx'
import { type CardForRows, heightOpenAdds, rowForFocus, scrollToShow } from './openRow.ts'
import { reducedMotion, scrollDown } from './scrolling.ts'
import './FinishedList.css'

/** What the page's Esc needs to know of the list. */
export interface FinishedHandle {
  readonly isOpen: () => boolean
  /** Closes the open row, with focus on it. */
  readonly close: () => void
}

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
  return { list, onDropped: (id) => setLast((now) => (now === null ? now : rowDropped(now, id))) }
}

/** What was where when a row was pressed, for the scroll once it is open. */
interface Opening {
  readonly id: string
  readonly top: number
  /** The open row above it, which closes. */
  readonly above: { readonly id: string; readonly topPart: number; readonly paper: number } | null
}

/** The row that has keyboard focus, on it or in it. */
function rowWithFocus(): string | null {
  return document.activeElement?.closest('.finished-row')?.querySelector<HTMLElement>('.finished-hit')?.dataset.session ?? null
}

/**
 * Today's finished sessions, under the card (handoff 4.5; D-179), and which
 * one is open. Display only (D-69): the rows, their words and which of them
 * drop in come from finished.ts, an open row's rules from openRow.ts, and what
 * is typed or pressed in one goes to storage/rowEdits.ts. This moves keyboard
 * focus, and scrolls a row that opens into view.
 *
 * It is always in the page, and shows nothing while there are no rows: so it
 * knows where focus was when the last one goes.
 */
export function FinishedList({ ref, from, shown, card, onAgain }: FinishedListProps) {
  const { snapshot, rows: edits } = useRowEdits()
  const { store } = useTimer()
  const { subscribe: subscribeLog } = useSessionLogSource()
  const { typed, held } = snapshot
  const { list, onDropped } = useFinishedList(from.sessions === null && held === null ? null : { ...from, held })
  const section = useRef<HTMLElement>(null)
  // A row you are typing in stays, also while the timer arrives in this tab.
  const listed = list !== null && (shown || held !== null) ? list.rows : []

  const [openId, setOpenId] = useState<string | null>(null)
  const open = listed.some(({ id }) => id === openId) ? openId : null
  if (openId !== null && from.sessions !== null && list?.rows.some(({ id }) => id === openId) !== true) {
    setOpenId(null) // It left the list, so it is closed if it ever comes back.
  }
  // The open row, for a key that comes before React re-renders.
  const latestOpen = useRef<string | null>(null)
  const opening = useRef<Opening | null>(null)
  const stopScroll = useRef<() => void>(() => undefined)

  const rowElement = (id: string): HTMLElement | null => section.current?.querySelector<HTMLElement>(`[data-session="${CSS.escape(id)}"]`)?.closest('li') ?? null
  const part = (row: HTMLElement | null, name: 'top' | 'roll' | 'content'): HTMLElement | null => row?.querySelector<HTMLElement>(`.finished-${name}`) ?? null
  const focusRow = (id: string): void => rowElement(id)?.querySelector<HTMLElement>('.finished-hit')?.focus()

  function setOpen(id: string | null): void {
    const was = latestOpen.current
    if (was !== null && was !== id) {
      edits.finishName(was) // Its field goes, and that fires no blur.
    }
    latestOpen.current = id
    setOpenId(id)
  }

  function toggle(id: string): void {
    const was = latestOpen.current
    if (was === id) {
      setOpen(null)
      return
    }
    const row = rowElement(id)
    const wasRow = was === null ? null : rowElement(was)
    const isAbove = row !== null && wasRow !== null && (wasRow.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    opening.current = {
      id,
      top: row?.getBoundingClientRect().top ?? 0,
      above: was !== null && isAbove ? { id: was, topPart: part(wasRow, 'top')?.offsetHeight ?? 0, paper: part(wasRow, 'roll')?.offsetHeight ?? 0 } : null,
    }
    setOpen(id)
  }

  useImperativeHandle(ref, () => ({
    isOpen: () => latestOpen.current !== null,
    close: () => {
      const id = latestOpen.current
      setOpen(null)
      if (id !== null) {
        focusRow(id)
      }
    },
  }))

  // --- Where focus goes when a row, or a button in it, leaves the page (spec 6.8) ---

  // The row that has focus, while it is still in the page: whenever something changes, before React re-renders, and as
  // focus moves, since leaving a field for its row can be what makes that row go (F4).
  const hadFocus = useRef<string | null>(null)
  const look = (): void => {
    hadFocus.current = rowWithFocus()
  }
  const deleting = useRef<string | null>(null)
  const lastListed = useRef<readonly string[]>([])
  useEffect(() => {
    const ends = [edits.subscribe(look), subscribeLog(look), store.subscribe(look)]
    return () => ends.forEach((end) => end())
  }, [edits, subscribeLog, store])

  useLayoutEffect(() => {
    latestOpen.current = open
    const before = lastListed.current
    const now = listed.map(({ id }) => id)
    lastListed.current = now
    const isDeleted = deleting.current !== null && !now.includes(deleting.current)
    // The one you deleted, also where a press doesn't give its button focus (Safari).
    const from = hadFocus.current ?? (isDeleted ? deleting.current : null)
    hadFocus.current = null
    if (isDeleted) {
      deleting.current = null
    }
    if (from !== null && focusIsLost()) {
      const to = rowForFocus(before, from, now)
      if (to === null) {
        focusPageTitle()
      } else {
        focusRow(to)
      }
    }
  })

  async function onDelete(id: string): Promise<void> {
    edits.finishName(id)
    deleting.current = id
    if (!(await edits.remove(id))) {
      deleting.current = null
    }
  }

  async function onWorkOnAgain(id: string): Promise<void> {
    if (await edits.workOnAgain(id)) {
      setOpen(null)
      onAgain()
    }
  }

  // --- The page scrolls until all of a row that opens shows, in step with it (handoff 4.5) ---

  const show = useEffectEvent(({ id, top, above }: Opening): void => {
    const row = rowElement(id)
    const by = scrollToShow({
      top,
      topPart: part(row, 'top')?.offsetHeight ?? 0,
      paper: part(row, 'content')?.scrollHeight ?? 0,
      closesAbove: above === null ? 0 : heightOpenAdds({ ...above, topPartClosed: part(rowElement(above.id), 'top')?.offsetHeight ?? above.topPart }),
      windowHeight: window.innerHeight,
    })
    if (by > 0) {
      stopScroll.current = scrollDown(by, reducedMotion())
    }
  })
  useLayoutEffect(() => {
    const now = opening.current
    opening.current = null
    if (now !== null) {
      stopScroll.current()
      show(now)
    }
  }, [open])
  useEffect(() => () => stopScroll.current(), [])

  if (list === null || listed.length === 0) {
    return null
  }
  return (
    <section ref={section} className="finished" aria-label={FINISHED_WORDS.section} onFocus={look} onBlur={look}>
      <h2 className="finished-heading">{FINISHED_WORDS.heading}</h2>
      <ul className="finished-list" data-hours={list.hasHours}>
        {listed.map((row) => (
          <FinishedRow
            key={row.id}
            row={row}
            typed={typed.get(row.id)}
            open={row.id === open}
            joined={list.joined.has(row.id)}
            card={card}
            onToggle={toggle}
            onBackToRow={focusRow}
            onDelete={(id) => void onDelete(id)}
            onAgain={(id) => void onWorkOnAgain(id)}
            onDropped={onDropped}
          />
        ))}
      </ul>
    </section>
  )
}
