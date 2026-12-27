import { type Ref, type RefCallback, type RefObject, useCallback, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react'
import { focusIsLost, focusPageTitle } from '../components/focus.ts'
import type { RowEdits } from '../storage/rowEdits.ts'
import { useSessionLogSource } from '../storage/useSessionLog.ts'
import { closesRow, keyTargetOf } from '../timer/shortcuts.ts'
import type { TaskTaken } from '../timer/timerStore.ts'
import { useTimerSource } from '../timer/useTimer.ts'
import { heightOpenAdds, rowForFocus, scrollToShow } from './openRow.ts'
import { keepsItsPlace, reducedMotion, scrollDown } from './scrolling.ts'

/** What the page's Esc needs to know of the list. */
export interface FinishedHandle {
  readonly isOpen: () => boolean
  /** Closes the open row, with focus on it. */
  readonly close: () => void
}

/** What the rows ask of their list. The same functions for as long as the list is there, so a row draws again only when it says something else. */
export interface RowActions {
  /** A press on the row: opens it, or closes it. */
  readonly onToggle: (id: string) => void
  /** Esc in a field, or Enter in the name: focus goes back to the row. */
  readonly onBackToRow: (id: string) => void
  readonly onDelete: (id: string) => void
  readonly onAgain: (id: string) => void
}

export interface RowsInList {
  readonly ref: Ref<FinishedHandle>
  readonly edits: RowEdits
  /** The rows in the page, in their order, over all of the list's days. */
  readonly listed: readonly string[]
  /** The rows there are, also while the page doesn't show them yet, or null while the sessions can't be read: the open one is open again after that. */
  readonly known: readonly string[] | null
  /** Work on this again put a task on the card, and the list is still in the page. */
  readonly onAgain: (taken: TaskTaken) => void
}

export interface OpenRow {
  readonly open: string | null
  readonly actions: RowActions
  /** For the element around all the rows. */
  readonly root: RefCallback<HTMLElement>
  /** The same, whenever focus moves in it. */
  readonly look: () => void
}

/** What was where when a row was pressed, for the scroll once it is open. */
interface Opening {
  readonly id: string
  readonly top: number
  /** The open row above it, which closes. */
  readonly above: { readonly id: string; readonly topPart: number; readonly paper: number; readonly isOutOfSight: boolean } | null
}

/** The row that has keyboard focus, on it or in it. */
export function rowWithFocus(): string | null {
  return document.activeElement?.closest('.finished-row')?.querySelector<HTMLElement>('.finished-hit')?.dataset.session ?? null
}

/**
 * What a list of finished sessions does with its rows (handoff 4.5; D-179), on
 * Today and in History, whichever days it has: which one row is open, where
 * keyboard focus goes when a row leaves the page, and how the page scrolls when
 * one opens. The rules are in openRow.ts, and what is typed or pressed in a row
 * goes to storage/rowEdits.ts.
 *
 * It belongs to a component that is always in the page, also while there are
 * no rows: so it knows where focus was when the last one goes.
 */
export function useOpenRow({ ref, edits, listed, known, onAgain }: RowsInList): OpenRow {
  const { subscribe: subscribeTimer } = useTimerSource()
  const { subscribe: subscribeLog } = useSessionLogSource()
  const around = useRef<HTMLElement | null>(null)
  const root = useCallback((element: HTMLElement | null) => {
    around.current = element
  }, [])

  const [openId, setOpenId] = useState<string | null>(null)
  const open = openId !== null && listed.includes(openId) ? openId : null
  if (openId !== null && known !== null && !known.includes(openId)) {
    setOpenId(null) // It left the list, so it is closed if it ever comes back.
  }
  // The open row, for a key that comes before React re-renders.
  const latestOpen = useRef<string | null>(null)
  const opening = useRef<Opening | null>(null)
  const stopScroll = useRef<() => void>(() => undefined)

  const rowElement = (id: string): HTMLElement | null => around.current?.querySelector<HTMLElement>(`[data-session="${CSS.escape(id)}"]`)?.closest('li') ?? null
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
      above:
        was !== null && isAbove
          ? { id: was, topPart: part(wasRow, 'top')?.offsetHeight ?? 0, paper: part(wasRow, 'roll')?.offsetHeight ?? 0, isOutOfSight: wasRow.getBoundingClientRect().bottom <= 0 }
          : null,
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
    const ends = [edits.subscribe(look), subscribeLog(look), subscribeTimer(look)]
    return () => ends.forEach((end) => end())
  }, [edits, subscribeLog, subscribeTimer])

  useLayoutEffect(() => {
    latestOpen.current = open
    const before = lastListed.current
    lastListed.current = listed
    const isDeleted = deleting.current !== null && !listed.includes(deleting.current)
    // The one you deleted, also where a press doesn't give its button focus (Safari).
    const from = hadFocus.current ?? (isDeleted ? deleting.current : null)
    hadFocus.current = null
    if (isDeleted) {
      deleting.current = null
    }
    if (from !== null && focusIsLost()) {
      const to = rowForFocus(before, from, listed)
      if (to === null) {
        focusPageTitle()
      } else {
        focusRow(to)
      }
    }
  })

  // --- Delete and Work on this again ---

  // Work on this again waits until the last letters are saved. By then you may have gone to another page.
  const isHere = useRef(true)
  useEffect(() => {
    isHere.current = true
    return () => {
      isHere.current = false
    }
  }, [])

  async function remove(id: string): Promise<void> {
    edits.finishName(id)
    deleting.current = id
    if (!(await edits.remove(id))) {
      deleting.current = null
    }
  }

  async function workOnAgain(id: string): Promise<void> {
    const taken = await edits.workOnAgain(id)
    if (taken !== null && isHere.current) {
      setOpen(null)
      onAgain(taken)
    }
  }

  // The ones above as they are after the latest render, behind functions that never change.
  const latest = useRef<RowActions | null>(null)
  useLayoutEffect(() => {
    latest.current = { onToggle: toggle, onBackToRow: focusRow, onDelete: (id) => void remove(id), onAgain: (id) => void workOnAgain(id) }
  })
  const [actions] = useState<RowActions>(() => ({
    onToggle: (id) => latest.current?.onToggle(id),
    onBackToRow: (id) => latest.current?.onBackToRow(id),
    onDelete: (id) => latest.current?.onDelete(id),
    onAgain: (id) => latest.current?.onAgain(id),
  }))

  // --- The page scrolls until all of a row that opens shows, in step with it (handoff 4.5) ---

  const show = useEffectEvent(({ id, top, above }: Opening): void => {
    const row = rowElement(id)
    const by = scrollToShow({
      top,
      topPart: part(row, 'top')?.offsetHeight ?? 0,
      paper: part(row, 'content')?.scrollHeight ?? 0,
      // In a long list the one that closes can be far above the window: then the row you pressed stays where it is.
      closesAbove: above === null || (above.isOutOfSight && keepsItsPlace()) ? 0 : heightOpenAdds({ ...above, topPartClosed: part(rowElement(above.id), 'top')?.offsetHeight ?? above.topPart }),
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

  return { open, actions, root, look }
}

/**
 * Esc closes the open row where nothing else on the page listens for keys: in
 * History, and on Today in a tab without the timer (D-179). With the timer the
 * card on Today does it, among its own keys. Behind distraction-free it is
 * off: Esc goes back there, and the row stays open (D-188).
 */
export function useEscClosesRow(list: RefObject<FinishedHandle | null>, isOn = true): void {
  useEffect(() => {
    if (!isOn) {
      return undefined
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = keyTargetOf(event.target instanceof HTMLElement ? event.target : null)
      if (closesRow(event, { target, rowOpen: list.current?.isOpen() })) {
        event.preventDefault()
        list.current?.close()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [list, isOn])
}
