import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useSessionLogSource } from '../storage/useSessionLog.ts'
import { useTimer } from '../timer/useTimer.ts'
import { type Message, type MessageEvent, messageFromTags, messageFromTimer, messageStep, NO_MESSAGE, timeLeft } from './message.ts'

export interface ShownMessage {
  readonly message: Message
  /** The pointer or keyboard focus came onto the message, or left it. */
  readonly onEvent: (event: MessageEvent) => void
  /** There is something for Ctrl+Z to undo: the message shows, or nothing has changed since it went. */
  readonly canUndo: () => boolean
  /** Undo, by the button or Ctrl+Z: closes the message, and returns whether anything came back. */
  readonly undo: () => boolean
}

/** Milliseconds from a clock that only goes forward, whatever happens to the device's own time. */
const clock = (): number => performance.now()

/**
 * The message at the bottom of the page, for the whole app (message.ts has
 * its rules). It listens to the timer and the tags, whichever page is open,
 * runs the countdown, and knows how to undo each kind of message.
 */
export function useMessage(): ShownMessage {
  const { store } = useTimer()
  const { getSnapshot, subscribe } = useSessionLogSource()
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
    canUndo: () => latest.current.kind !== null,
    undo: () => {
      // Stopping early is the only one so far: each kind that follows brings its own thing back here.
      const cameBack = latest.current.kind === 'stopped_early' && store.undoStop()
      onEvent({ type: 'used' })
      return cameBack
    },
  }
}
