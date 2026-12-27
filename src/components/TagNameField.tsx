import { type ChangeEvent, type FocusEvent, type KeyboardEvent, type RefObject, useLayoutEffect } from 'react'
import { keepToLimit } from '../pages/fieldTyping.ts'
import { nameKey } from '../timer/taskName.ts'
import { takeTagName } from '../timer/typedText.ts'

export interface TagNameFieldProps {
  readonly field: RefObject<HTMLInputElement | null>
  readonly className: string
  /** The field's name, for screen readers. */
  readonly label: string
  readonly placeholder?: string
  readonly text: string
  /** The name ends in "…" where it doesn't fit, and then has a tooltip (followTooltips.ts). */
  readonly mayBeCut?: boolean
  readonly onEnter?: () => void
  readonly onType: (text: string) => void
  /** Enter or Esc. Neither goes on to the page: Esc closes nothing else. */
  readonly onKey: (key: 'enter' | 'escape') => void
  /** The cursor left the field. Another window coming to the front isn't that: it is still where the cursor is (D-186). */
  readonly onLeave: () => void
}

/**
 * The field a tag's name is typed in (D-154, D-186): New tag in the sidebar,
 * and the title of a tag's page. It keeps to 24 characters as the task name's
 * field keeps to its own (D-178), and says when the name is finished. What
 * happens then is the business of the two that have it.
 */
export function TagNameField({ field, className, label, placeholder, text, mayBeCut = false, onEnter, onType, onKey, onLeave }: TagNameFieldProps) {
  // A full name takes no more, and keeps its end: asked before the browser changes the field.
  useLayoutEffect(() => (field.current === null ? undefined : keepToLimit(field.current, takeTagName)), [field])

  function onChange({ target }: ChangeEvent<HTMLInputElement>): void {
    const { text: kept, caret } = takeTagName(text, target.value, target.selectionStart ?? undefined)
    if (kept !== target.value) {
      // Where the field couldn't ask before, a word that was composed, say: cut to its length here, with the cursor where it was.
      target.value = kept
      target.setSelectionRange(caret, caret)
    }
    onType(kept)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const key = nameKey({ key: event.key, isComposing: event.nativeEvent.isComposing })
    if (key !== null) {
      event.preventDefault()
      event.stopPropagation()
      onKey(key)
    }
  }

  function onBlur({ target }: FocusEvent<HTMLInputElement>): void {
    if (document.activeElement !== target) {
      onLeave()
    }
  }

  return (
    <input
      ref={field}
      className={className}
      type="text"
      aria-label={label}
      placeholder={placeholder}
      autoComplete="off"
      spellCheck={false}
      enterKeyHint="done"
      data-may-be-cut={mayBeCut ? '' : undefined}
      value={text}
      onFocus={onEnter}
      onChange={onChange}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
    />
  )
}
