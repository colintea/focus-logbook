import { type FocusEvent, type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { MoreIcon } from '../components/icons.tsx'
import type { HoldFocus } from '../components/useFocusHeld.ts'
import { TAG_PAGE_WORDS } from '../stats/tagPage.ts'
import { staysInMenu } from '../timer/shortcuts.ts'

export interface TagOptionsProps {
  readonly holdFocus: HoldFocus
  readonly onRename: () => void
  readonly onDelete: () => void
}

/**
 * The options button of a tag's page and its menu, Rename and Delete tag
 * (handoff 4.7; D-186): an ARIA menu button. Opening it puts focus on the
 * first item; Up, Down, Home and End move it, Esc goes back to the button, and
 * leaving it any other way, with Tab or a press beside it, closes it. While it
 * is open no key reaches the timer (D-190).
 */
export function TagOptions({ holdFocus, onRename, onDelete }: TagOptionsProps) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()

  const items = (): readonly HTMLElement[] => [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]

  useLayoutEffect(() => {
    if (open) {
      items()[0]?.focus({ preventScroll: true })
    }
  }, [open])

  /** Closes the menu with focus on the button, which never goes with it. */
  function close(): void {
    button.current?.focus({ preventScroll: true })
    setOpen(false)
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (staysInMenu(event)) {
      event.stopPropagation() // Esc leaves the open row open, too.
    }
    const all = items()
    const at = all.indexOf(document.activeElement as HTMLElement)
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[event.key]
    if (to !== undefined) {
      event.preventDefault()
      all.at(to % all.length)?.focus({ preventScroll: true })
    } else if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'Tab') {
      close() // And from the button on, Tab goes where it always does.
    }
  }

  function onBlur({ target, relatedTarget }: FocusEvent<HTMLDivElement>): void {
    // Not when another window comes to the front, with focus still on its item.
    if (document.activeElement !== target && !(relatedTarget instanceof Node && menu.current?.contains(relatedTarget))) {
      setOpen(false)
    }
  }

  function pick(run: () => void): () => void {
    return () => {
      close()
      run()
    }
  }

  return (
    <div ref={holdFocus} className="tag-options">
      <button
        ref={button}
        type="button"
        className="tag-options-button has-tooltip"
        aria-label={TAG_PAGE_WORDS.options}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onMouseDown={(event) => {
          // The press that closes the menu mustn't close it by taking focus first: the click would open it again.
          if (open) {
            event.preventDefault()
          }
        }}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <MoreIcon />
        <span className="tooltip tooltip-end" aria-hidden="true">
          {TAG_PAGE_WORDS.options}
        </span>
      </button>
      {open && (
        <div ref={menu} id={menuId} className="tag-menu" role="menu" aria-label={TAG_PAGE_WORDS.options} onKeyDown={onKeyDown} onBlur={onBlur}>
          <button type="button" role="menuitem" tabIndex={-1} className="tag-menu-item" onClick={pick(onRename)}>
            {TAG_PAGE_WORDS.rename}
          </button>
          <button type="button" role="menuitem" tabIndex={-1} className="tag-menu-item" onClick={pick(onDelete)}>
            {TAG_PAGE_WORDS.delete}
          </button>
        </div>
      )}
    </div>
  )
}
