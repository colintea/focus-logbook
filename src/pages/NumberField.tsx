import type { ChangeEvent, CSSProperties, FocusEvent, KeyboardEvent, Ref } from 'react'
import { numberKey, typedDigits } from '../timer/presetPanel.ts'

export interface NumberFieldProps {
  readonly ref?: Ref<HTMLInputElement>
  readonly className: string
  /** Its accessible name. */
  readonly name: string
  /** The id of the text with its limits. */
  readonly describedBy: string
  readonly text: string
  readonly style?: CSSProperties
  readonly onFocus: (event: FocusEvent<HTMLInputElement>) => void
  /** The digits typed so far. */
  readonly onText: (digits: string) => void
  /** Up or Down. */
  readonly onStep: (by: 1 | -1) => void
  readonly onDone: (how: 'enter' | 'escape') => void
  readonly onLeave: (event: FocusEvent<HTMLInputElement>) => void
}

/** A field for a whole number (handoff 4.2, 4.3): one of a preset's four, or the minutes of "Just this once". Only digits get in. */
export function NumberField({ ref, className, name, describedBy, text, style, onFocus, onText, onStep, onDone, onLeave }: NumberFieldProps) {
  function onChange({ target }: ChangeEvent<HTMLInputElement>): void {
    const digits = typedDigits(target.value)
    if (digits !== target.value) {
      // Put in the field here, so the cursor keeps its place.
      const caret = typedDigits(target.value.slice(0, target.selectionStart ?? target.value.length)).length
      target.value = digits
      target.setSelectionRange(caret, caret)
    }
    onText(digits)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const meant = numberKey({ key: event.key, isComposing: event.nativeEvent.isComposing })
    if (meant === null) {
      return
    }
    // The arrows don't move the cursor, and the Enter that moves focus doesn't press the button it moves to.
    event.preventDefault()
    event.stopPropagation()
    if (meant === 'more' || meant === 'less') {
      onStep(meant === 'more' ? 1 : -1)
    } else {
      onDone(meant)
    }
  }

  return (
    <input
      ref={ref}
      className={className}
      style={style}
      type="text"
      inputMode="numeric"
      enterKeyHint="done"
      autoComplete="off"
      spellCheck={false}
      aria-label={name}
      aria-describedby={describedBy}
      value={text}
      onFocus={onFocus}
      onChange={onChange}
      onKeyDown={onKeyDown}
      onBlur={onLeave}
    />
  )
}
