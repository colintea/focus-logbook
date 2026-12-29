import { type FocusEvent, type MouseEvent, type Ref, type RefObject, useEffect, useEffectEvent, useLayoutEffect, useRef } from 'react'
import { onceLimits, PRESET_LIST_WORDS, type PresetsEvent } from '../timer/presetList.ts'
import type { TimerMode } from '../timer/validation.ts'
import { NumberField } from './NumberField.tsx'
import './JustOnce.css'

/** The box's id, for the clock's aria-controls. */
export const JUST_ONCE_ID = 'just-once'
const LIMITS_ID = 'just-once-limits'

export interface OnceRowProps {
  readonly mode: TimerMode
  readonly text: string
  readonly field: Ref<HTMLInputElement>
  readonly onEvent: (event: PresetsEvent) => void
  readonly onLeave: (event: FocusEvent<HTMLInputElement>) => void
}

/** The words, the limits and the number: alone in the box, or among the presets in distraction-free's menu (BareMenu.tsx). */
export function OnceRow({ mode, text, field, onEvent, onLeave }: OnceRowProps) {
  return (
    <label className="just-once-row">
      <span className="just-once-words">
        {PRESET_LIST_WORDS.justOnce}
        <span id={LIMITS_ID} className="just-once-limits">
          {onceLimits(mode)}
        </span>
      </span>
      <NumberField
        ref={field}
        className="just-once-field tabular-nums"
        name={PRESET_LIST_WORDS.justOnceField}
        describedBy={LIMITS_ID}
        text={text}
        onFocus={({ target }) => target.select()}
        onText={(typed) => onEvent({ type: 'once_type', text: typed })}
        onStep={(by) => onEvent({ type: 'once_step', by })}
        onDone={(how) => onEvent({ type: how })}
        onLeave={onLeave}
      />
      <span className="just-once-unit" aria-hidden="true">
        {PRESET_LIST_WORDS.minutes}
      </span>
    </label>
  )
}

export interface JustOnceProps {
  readonly mode: TimerMode
  readonly text: string
  readonly field: Ref<HTMLInputElement>
  /** The clock it opens under. A press on it isn't one "anywhere else": it closes the box by itself. */
  readonly clock: RefObject<HTMLButtonElement | null>
  readonly onEvent: (event: PresetsEvent) => void
}

/**
 * "Just this once" under the clock (handoff 4.2; D-150, D-177): the length of
 * this one session or break. Display only (D-69): presetList.ts has its
 * rules.
 *
 * It is in the browser's top layer, so nothing covers it and it can be wider
 * than the card. A press anywhere else keeps the length and closes it, and
 * does what it is on: unlike the tag picker's, the press isn't swallowed.
 */
export function JustOnce({ mode, text, field, clock, onEvent }: JustOnceProps) {
  const root = useRef<HTMLDivElement>(null)

  // Before the first paint, so it never shows in the page's flow. Strict mode runs this twice.
  useLayoutEffect(() => {
    if (root.current !== null && !root.current.matches(':popover-open')) {
      root.current.showPopover()
    }
  }, [])

  // Not only when the field loses focus: on an iPhone a tap beside a field leaves the cursor in it.
  const onPress = useEffectEvent(({ target }: PointerEvent) => {
    if (target instanceof Node && root.current?.contains(target) !== true && clock.current?.contains(target) !== true) {
      onEvent({ type: 'once_leave' })
    }
  })
  useEffect(() => {
    const listener = (event: PointerEvent): void => onPress(event)
    window.addEventListener('pointerdown', listener, true)
    return () => window.removeEventListener('pointerdown', listener, true)
  }, [])

  // A press inside the box never takes focus out of the field, which would close it.
  function keepFocus(event: MouseEvent<HTMLDivElement>): void {
    if (!(event.target instanceof HTMLInputElement)) {
      event.preventDefault()
    }
  }

  return (
    <div
      ref={root}
      id={JUST_ONCE_ID}
      className="just-once"
      popover="manual"
      role="dialog"
      aria-label={PRESET_LIST_WORDS.justOnce}
      data-timer-control=""
      data-preset-control=""
      onMouseDown={keepFocus}
    >
      <OnceRow
        mode={mode}
        text={text}
        field={field}
        onEvent={onEvent}
        // Still the page's active element when another window comes to the front: the length counts, and the box stays.
        onLeave={({ currentTarget }) => onEvent({ type: document.activeElement === currentTarget ? 'finish' : 'once_leave' })}
      />
    </div>
  )
}
