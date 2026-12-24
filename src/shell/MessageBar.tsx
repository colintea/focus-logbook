import type { FocusEvent } from 'react'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { type Message, type MessageEvent, messageText, namesTask, offersUndo, UNDO_WORD } from './message.ts'
import './MessageBar.css'

interface MessageBarProps {
  readonly message: Message
  readonly onEvent: (event: MessageEvent) => void
  readonly onUndo: () => void
}

/**
 * The message at the bottom of the page with its Undo (handoff 4.11). Display
 * only (D-69): when it shows, how long, and what Undo does come from
 * message.ts and useMessage.ts; this component reports the pointer and
 * keyboard focus, which hold it.
 *
 * The shell renders it outside the page, so it can still be pressed while the
 * sidebar's panel is open.
 */
export function MessageBar({ message, onEvent, onUndo }: MessageBarProps) {
  const text = messageText(message)
  // Read out each time, the same words again included (D-109).
  const spoken = useStatusRegion(text, message.count)

  function onBlur({ target }: FocusEvent): void {
    // Another window in front takes focus off Undo only for now: it is still where focus comes back to.
    if (document.activeElement !== target) {
      onEvent({ type: 'let_go', by: 'focus', at: performance.now() })
    }
  }

  return (
    <>
      {/* Always in the page, so the message is read out when it appears, and just before Undo when reading on. */}
      <p className="message-status visually-hidden" role="status">
        {spoken}
      </p>
      {text !== '' && (
        <div
          className="message"
          onPointerEnter={() => onEvent({ type: 'hold', by: 'pointer', at: performance.now() })}
          onPointerLeave={() => onEvent({ type: 'let_go', by: 'pointer', at: performance.now() })}
          onFocus={() => onEvent({ type: 'hold', by: 'focus', at: performance.now() })}
          onBlur={onBlur}
        >
          <span className={namesTask(message) ? 'message-text message-text-task' : 'message-text'} aria-hidden="true">
            {text}
          </span>
          {offersUndo(message) && (
            <button type="button" className="message-undo" onClick={onUndo}>
              {UNDO_WORD}
            </button>
          )}
        </div>
      )}
    </>
  )
}
