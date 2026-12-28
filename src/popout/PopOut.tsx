import { type FocusEvent, useEffect, useEffectEvent, useState } from 'react'
import { flushSync } from 'react-dom'
import { elementOf } from '../components/elementOf.ts'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { TimerScreen } from '../pages/TimerPage.tsx'
import { followTooltips } from '../shell/followTooltips.ts'
import { type MessageEvent, messageText, showsInPopOut, UNDO_WORD } from '../shell/message.ts'
import { spokenUndo } from '../shell/undo.ts'
import { countDownIn, useMessage } from '../shell/useMessage.ts'
import { POP_OUT_WORDS } from '../timer/popOut.ts'
import { isUndoElsewhere, isUndoKey } from '../timer/shortcuts.ts'
import { useTimer } from '../timer/useTimer.ts'
import { placeTooltip } from './tooltipPlace.ts'

interface StoppedProps {
  readonly own: Window
  readonly onEvent: (event: MessageEvent) => void
  readonly onUndo: () => void
}

/**
 * "Not saved" and Undo after an early stop, where the dots and the preset's
 * name were (handoff 4.12; D-149, D-189). It is the message at the bottom of
 * the main window, which shows there at the same time: the pointer or focus on
 * this holds that one too, until it leaves this or this leaves the page.
 */
function Stopped({ own, onEvent, onUndo }: StoppedProps) {
  const letGo = useEffectEvent((): void => {
    for (const by of ['popout_pointer', 'popout_focus'] as const) {
      onEvent({ type: 'let_go', by, at: performance.now() })
    }
  })
  useEffect(() => () => letGo(), [])

  function onBlur({ target }: FocusEvent): void {
    // Another window in front takes focus off Undo only for now: it is still where focus comes back to.
    if (own.document.activeElement !== target) {
      onEvent({ type: 'let_go', by: 'popout_focus', at: performance.now() })
    }
  }

  return (
    <div
      className="popout-stopped"
      onPointerEnter={() => onEvent({ type: 'hold', by: 'popout_pointer', at: performance.now() })}
      onPointerLeave={() => onEvent({ type: 'let_go', by: 'popout_pointer', at: performance.now() })}
      onFocus={() => onEvent({ type: 'hold', by: 'popout_focus', at: performance.now() })}
      onBlur={onBlur}
    >
      {/* Screen readers hear the whole sentence, from the status region. */}
      <span className="popout-not-saved" aria-hidden="true">
        {POP_OUT_WORDS.notSaved}
      </span>
      <button type="button" className="card-button popout-undo" onClick={onUndo}>
        {UNDO_WORD}
      </button>
    </div>
  )
}

/**
 * Everything in the pop-out's window (handoff 4.12, spec 6.5; D-157, D-189):
 * the timer, in its third layout, and what the shell has for the main window
 * and the pop-out needs of its own: the tooltips, Undo, and a status region.
 * PopOutProvider draws it there from the main window, so it reads and changes
 * the same stores, and there is no second timer.
 *
 * `own` is that window. Nothing here may ask `window` or `document`, which are
 * the main one's: about keys, focus, media queries, or how long to wait.
 */
export function PopOut({ own }: { readonly own: Window }) {
  const { snapshot } = useTimer()
  const { message, onEvent, canUndo, undo } = useMessage()
  // Whether the notes are open here. It isn't stored, and the main window has its own (D-120).
  const [notesOpen, setNotesOpen] = useState(false)

  useEffect(() => followTooltips(() => performance.now(), own, (button) => placeTooltip(own, button)), [own])

  // The main window's countdown may sleep while that is out of sight. This one is always in sight.
  const isStopped = showsInPopOut(message)
  useEffect(() => (isStopped ? countDownIn(own, message, onEvent) : undefined), [own, isStopped, message, onEvent])

  // "Undone", and how many times Undo here brought something back.
  const [undone, setUndone] = useState({ text: '', count: 0 })
  /** The main window stays on its page, with its focus where it was. */
  function onUndo(): void {
    undo((cameBack) => {
      const text = spokenUndo(cameBack)
      if (text !== null) {
        setUndone(({ count }) => ({ text, count: count + 1 }))
      }
    })
  }
  /** By its button, which goes now: focus is on the main button after that, also where a press gives a button no focus. */
  function onUndoPress(): void {
    own.document.querySelector<HTMLElement>('[data-timer-primary]')?.focus()
    onUndo()
  }

  // As the shell does it for the main window: outside a text field Ctrl+Z is only ever this Undo, and in one the
  // browser's own never goes on into another field (D-178). This page has an undo history of its own.
  const onUndoKey = useEffectEvent((event: KeyboardEvent) => {
    if (isUndoKey(event, elementOf(event.target))) {
      event.preventDefault()
      if (canUndo() && !event.repeat) {
        onUndo()
      }
    }
  })
  useEffect(() => {
    const { document: page } = own
    const onKeyDown = (event: KeyboardEvent): void => flushSync(() => onUndoKey(event))
    const onBeforeInput = (event: InputEvent): void => {
      if (isUndoElsewhere(event, page.activeElement)) {
        event.preventDefault()
      }
    }
    own.addEventListener('keydown', onKeyDown)
    page.addEventListener('beforeinput', onBeforeInput, true)
    return () => {
      own.removeEventListener('keydown', onKeyDown)
      page.removeEventListener('beforeinput', onBeforeInput, true)
    }
  }, [own])

  // What the timer said before this window opened isn't said again.
  const [saidBefore] = useState(snapshot.announcementCount)
  const timerSays = useStatusRegion(snapshot.announcementCount === saidBefore ? '' : snapshot.announcement, snapshot.announcementCount, own)
  const messageSays = useStatusRegion(isStopped ? messageText(message) : '', message.count, own)
  const undoSays = useStatusRegion(undone.text, undone.count, own)

  return (
    <>
      <TimerScreen
        layout="popout"
        own={own}
        notes={{ open: notesOpen, set: setNotesOpen }}
        stopped={isStopped ? <Stopped own={own} onEvent={onEvent} onUndo={onUndoPress} /> : null}
      />
      {/* What changes is read out, and not the others again. */}
      <p className="popout-status visually-hidden" role="status" aria-atomic="false">
        <span>{timerSays}</span>
        <span>{messageSays}</span>
        <span>{undoSays}</span>
      </p>
    </>
  )
}
