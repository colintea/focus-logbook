import { type RefObject, useCallback, useLayoutEffect } from 'react'
import { focusIsLost, focusPageTitle } from '../components/focus.ts'
import type { CardMessage } from '../shell/cardMessage.ts'
import './MessageCard.css'

export interface MessageCardProps {
  readonly message: CardMessage
  /** Asks the other tab for the timer. */
  readonly onUseHere: () => void
  /**
   * Focus goes to the timer's main button when it arrives. Set here when the
   * button leaves the page with focus on it.
   */
  readonly focusOnShowRef: RefObject<boolean>
}

/**
 * The message in the card's place, in a tab that doesn't run the timer
 * (handoff 4.15; D-81, D-88, D-95, D-163). Display only (D-69): the words and
 * the button come from cardMessage.ts. The shell reads the whole message out
 * (Shell.tsx).
 *
 * "Use here" and "Moving it here" are one button, so it keeps focus while the
 * other tab is asked. With no answer it goes, and focus moves to the page's
 * title (D-176).
 */
export function MessageCard({ message, onUseHere, focusOnShowRef }: MessageCardProps) {
  const { title, detail, button } = message

  // Runs while the button is still in the page, so it still has the focus it is about to lose.
  const holdButton = useCallback(
    (element: HTMLButtonElement) => () => {
      if (document.activeElement === element) {
        focusOnShowRef.current = true
      }
    },
    [focusOnShowRef],
  )

  const hasButton = button !== null
  useLayoutEffect(() => {
    if (!hasButton && focusOnShowRef.current && focusIsLost()) {
      focusPageTitle()
    }
  }, [hasButton, focusOnShowRef])

  function onPress(): void {
    if (button?.action === 'use_here') {
      onUseHere()
    } else if (button?.action === 'reload') {
      // Only when asked (D-95).
      window.location.reload()
    }
  }

  return (
    <div className="card message-card">
      <div className="message-card-words">
        <h2 className="message-card-title">{title}</h2>
        <p className="message-card-detail">{detail}</p>
      </div>
      {button !== null && (
        <button ref={holdButton} type="button" className="message-card-button" onClick={onPress}>
          {button.word}
        </button>
      )}
    </div>
  )
}
