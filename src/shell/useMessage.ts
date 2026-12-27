import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useRowEditsSource } from '../storage/useRowEdits.ts'
import { useSessionLogSource } from '../storage/useSessionLog.ts'
import { useSettingEdits } from '../storage/useSettingEdits.ts'
import { useTagEdits } from '../storage/useTagEdits.ts'
import { useTimer } from '../timer/useTimer.ts'
import { type BroughtBack, type Message, type MessageEvent, messageFromRows, messageFromSettings, messageFromTagEdits, messageFromTags, messageFromTimer, messageStep, NO_MESSAGE, offersUndo, timeLeft, undoesDelete, undoesTagDelete, undoMessage } from './message.ts'

/** What Undo brought back, or null for nothing: a finished session by its ID, since it has a row of its own (D-179), and a tag by its own, since it has a page (D-186). */
export type CameBack = BroughtBack | { readonly session: string } | { readonly tag: string } | null

export interface ShownMessage {
  readonly message: Message
  /** The pointer or keyboard focus came onto the message, or left it. */
  readonly onEvent: (event: MessageEvent) => void
  /** There is something for Ctrl+Z to undo: a message with an Undo shows, or nothing has changed since it went. */
  readonly canUndo: () => boolean
  /**
   * Undo, by the button or Ctrl+Z: closes the message, and says what came
   * back. At once, but for a finished session and a tag, which have to be
   * saved first: until then the message stays, and pressing again does nothing.
   * If it can't be saved, the next message says so, and nothing came back.
   */
  readonly undo: (onDone: (cameBack: CameBack) => void) => void
}

/** Milliseconds from a clock that only goes forward, whatever happens to the device's own time. */
const clock = (): number => performance.now()

/**
 * The message at the bottom of the page, for the whole app (message.ts has
 * its rules). It listens to the timer, the finished rows, the tags and the
 * settings, whichever page is open, runs the countdown, and undoes what the
 * message is about.
 */
export function useMessage(): ShownMessage {
  const { store } = useTimer()
  const { getSnapshot, subscribe } = useSessionLogSource()
  const rows = useRowEditsSource()
  const tags = useTagEdits()
  const settings = useSettingEdits()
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
  useEffect(() => {
    let before = tags.getSnapshot()
    return tags.subscribe(() => {
      const after = tags.getSnapshot()
      const event = messageFromTagEdits(before, after, clock())
      before = after
      onStoreEvent(event)
    })
  }, [tags])
  useEffect(() => {
    let before = settings.getSnapshot()
    return settings.subscribe(() => {
      const after = settings.getSnapshot()
      const event = messageFromSettings(before, after, clock())
      before = after
      onStoreEvent(event)
    })
  }, [settings])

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
      const isTag = undoesTagDelete(latest.current)
      if (!isTag && !undoesDelete(latest.current)) {
        const cameBack = undoMessage(latest.current, store)
        onEvent({ type: 'used' })
        onDone(cameBack)
        return
      }
      const onSaved = (cameBack: CameBack): void => {
        if (cameBack === null) {
          return
        }
        onDone(cameBack)
        if (latest.current.count === count) {
          onEvent({ type: 'used' }) // Not one that came meanwhile.
        }
      }
      if (isTag) {
        void tags.undoDelete().then((tag) => onSaved(tag === null ? null : { tag }))
      } else {
        void rows.undoDelete().then((session) => onSaved(session === null ? null : { session }))
      }
    },
  }
}
