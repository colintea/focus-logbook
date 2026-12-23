import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { focusIsLost, focusPageTitle } from '../components/focus.ts'
import { STORAGE_WORDS } from '../storage/sessionLog.ts'
import { useSessionLog, useSessionLogActions } from '../storage/useSessionLog.ts'
import { TAB_WORDS } from '../tabs/tabCoordinator.ts'
import { ACTION_WORDS, type TroubleLine } from './troubleLine.ts'
import './TroubleRow.css'

export interface TroubleRowProps {
  /** Null for none. The page keeps this component either way, so it can put focus back when the line goes. */
  readonly line: TroubleLine | null
}

/**
 * The one quiet line about trouble, under the card or a page's title (handoff
 * 4.13; D-162, D-170, D-176), with its button after it, or under it where
 * there isn't room. Display only (D-69): what it says comes from
 * troubleLine.ts, and Try again is the session log's. The shell reads the
 * words out (Shell.tsx).
 *
 * Focus is never lost with the button (spec 6.8): while Try again runs, it
 * waits on the words. Then it goes back to Try again, or to the page's title
 * if the line, or its button, has gone.
 */
export function TroubleRow({ line }: TroubleRowProps) {
  const { trying } = useSessionLog()
  const { tryAgain } = useSessionLogActions()
  const [reloading, setReloading] = useState(false)
  const words = useRef<HTMLParagraphElement>(null)
  const button = useRef<HTMLButtonElement | null>(null)
  /** The button had focus when it left, and nothing else has taken it since. */
  const keepsFocus = useRef(false)

  // Runs while the button is still in the page, so it still has the focus it is about to lose.
  const holdButton = useCallback((element: HTMLButtonElement) => {
    button.current = element
    return () => {
      button.current = null
      if (document.activeElement === element) {
        keepsFocus.current = true
      }
    }
  }, [])

  const text = line?.text ?? null
  const action = line?.action ?? null
  const isTrying = trying !== null
  useLayoutEffect(() => {
    if (!keepsFocus.current || !(focusIsLost() || document.activeElement === words.current)) {
      keepsFocus.current = false
      return
    }
    if (action === null && text !== null && isTrying) {
      words.current?.focus({ preventScroll: true })
      return
    }
    keepsFocus.current = false
    if (button.current === null) {
      focusPageTitle()
    } else {
      button.current.focus({ preventScroll: true })
    }
  }, [text, action, isTrying])

  if (line === null) {
    return null
  }

  function onPress(): void {
    switch (line?.action) {
      case 'try_again':
        void tryAgain()
        break
      case 'new_tab':
        // With no link back to this tab: the new one can't reach into it.
        window.open('/', '_blank', 'noopener')
        break
      case 'reload':
        // The tab with the timer says so meanwhile: its next page takes a moment to carry on.
        setReloading(line.text === STORAGE_WORDS.carriesOn)
        window.location.reload()
        break
    }
  }

  return (
    <div className="trouble">
      {/* Not a Tab stop: focus only waits here. Moving it away yourself ends that. */}
      <p ref={words} className="trouble-words" tabIndex={-1} onBlur={() => (keepsFocus.current = false)}>
        {line.text}
      </p>
      {line.action !== null && (
        <button ref={holdButton} type="button" className="trouble-button" onClick={onPress}>
          {reloading && line.action === 'reload' ? TAB_WORDS.reloading : ACTION_WORDS[line.action]}
        </button>
      )}
    </div>
  )
}
