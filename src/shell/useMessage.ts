import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useRowEditsSource } from '../storage/useRowEdits.ts'
import { useSessionLogSource } from '../storage/useSessionLog.ts'
import { useTimer } from '../timer/useTimer.ts'
import { type BroughtBack, type Message, type MessageEvent, messageFromRows, messageFromTags, messageFromTimer, messageStep, NO_MESSAGE, offersUndo, timeLeft, undoesDelete, undoMessage } from './message.ts'

/** What Undo brought back, or null for nothing: a finished session by its ID, since it has a row of its own on Today (D-179). */
export type CameBack = BroughtBack | { readonly session: string } | null

export interface ShownMessage {
  readonly message: Message
  /** The pointer or keyboard focus came onto the message, or left it. */
  readonly onEvent: (event: MessageEvent) => void
  /** There is something for Ctrl+Z to undo: a message with an Undo shows, or nothing has changed since it went. */
  readonly canUndo: () => boolean
  /**
   * Undo, by the button or Ctrl+Z: closes the message, and says what came
   * back. At once, but for a finished session, which has to be saved first:
   * until then the message stays, and pressing again does nothing. If it can't
   * be saved, the next message says so, and nothing came back.
   */
  readonly undo: (onDone: (cameBack: CameBack) => void) => void
}

/** Milliseconds from a clock that only goes forward, whatever happens to the device's own time. */
const clock = (): number => performance.now()

/**
 * The message at the bottom of the page, for the whole app (message.ts has
 * its rules). It listens to the timer and the tags, whichever page is open,
 * runs the countdown, and undoes what the message is about.
 */
export function useMessage(): ShownMessage {
  const { store } = useTimer()
  const { getSnapshot, subscribe } = useSessionLogSource()
  const rows = useRowEditsSource()
  const [message, setMessage] = useState<Message>(NO_MESSAGE)
  // The latest message, for a key or a change that comes before React re-renders.
  const latest = useRef<Message>(NO_MESSAGE)

  function onEvent(event: MessageEvent): void {
    const next = messageStep(latest.current, event)
    if (next !== latest.current) {
      latest.current = next
      setMessage(next)
    }
  }

  const onStoreEvent = useEffectEvent((event: MessageEvent | null) => {
    if (event !== null) {
      onEvent(event)
    }
  })
  useEffect(() => {
    let before = store.getSnapshot()
    return store.subscribe(() => {
      const after = store.getSnapshot()
      const event = messageFromTimer(before, after, clock())
      before = after
      onStoreEvent(event)
    })
  }, [store])
  useEffect(() => {
    let before = getSnapshot()
    return subscribe(() => {
      const after = getSnapshot()
      const event = messageFromTags(before, after)
      before = after
      onStoreEvent(event)
    })
  }, [getSnapshot, subscribe])
  useEffect(() => {
    let before = rows.getSnapshot()
    return rows.subscribe(() => {
      const after = rows.getSnapshot()
      const event = messageFromRows(before, after, clock())
      before = after
      onStoreEvent(event)
    })
  }, [rows])

  // The countdown, while nothing holds the message. The browser may wake up a moment early: then it waits out the rest.
  useEffect(() => {
    if (!message.shown || message.since === null) {
      return undefined
    }
    let timeout: number
    const wait = (): void => {
      timeout = window.setTimeout(() => {
        const at = clock()
        if (timeLeft(message, at) > 0) {
          wait()
        } else {
          onStoreEvent({ type: 'time_up', count: message.count, at })
        }
      }, timeLeft(message, clock()))
    }
    wait()
    return () => window.clearTimeout(timeout)
  }, [message])

  return {
    message,
    onEvent,
    canUndo: () => offersUndo(latest.current),
    undo: (onDone) => {
      const { count } = latest.current
      if (!undoesDelete(latest.current)) {
        const cameBack = undoMessage(latest.current, store)
        onEvent({ type: 'used' })
        onDone(cameBack)
        return
      }
      void rows.undoDelete().then((session) => {
        if (session === null) {
          return
        }
        onDone({ session })
        if (latest.current.count === count) {
          onEvent({ type: 'used' }) // Not one that came meanwhile.
        }
      })
    },
  }
}
