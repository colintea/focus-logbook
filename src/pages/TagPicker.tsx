import { type KeyboardEvent, type PointerEvent, type Ref, type RefObject, useEffect, useImperativeHandle, useRef } from 'react'
import { CheckIcon, PlusIcon, SearchIcon, TagIcon } from '../components/icons.tsx'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { useTopLayerPopover } from '../components/useTopLayerPopover.ts'
import {
  currentRowName,
  TAG_PICKER_WORDS,
  type TagPickerEvent,
  type TagPickerFocus,
  type TagPickerView,
  type TagPillView,
  tagPickerKey,
} from '../timer/tagPicker.ts'
import './TagPicker.css'

/** The picker's id, for the pill's aria-controls. */
export const TAG_PICKER_ID = 'tag-picker'
const LIST_ID = 'tag-picker-list'
const MESSAGE_ID = 'tag-picker-message'

/** A row's id, for the field's aria-activedescendant. */
const optionId = (key: string): string => `tag-picker-option-${key}`

/** What the Timer page asks of the pill and the picker: to move keyboard focus to one of them (D-101, D-107). */
export interface TagPickerHandle {
  readonly focus: (target: Exclude<TagPickerFocus, 'primary'>) => void
}

export interface TagPickerProps {
  readonly ref: Ref<TagPickerHandle>
  readonly pill: TagPillView
  /** What the open picker shows, or null while it is closed. */
  readonly picker: TagPickerView | null
  /** A press on the pill. */
  readonly onOpen: () => void
  /** Everything else, as the picker's events. */
  readonly onEvent: (event: TagPickerEvent) => void
}

interface PickerPanelProps {
  readonly picker: TagPickerView
  readonly onEvent: (event: TagPickerEvent) => void
  readonly root: RefObject<HTMLDivElement | null>
  readonly field: Ref<HTMLInputElement>
}

/**
 * The open picker (D-101, D-107), in the browser's top layer, just below the
 * pill: a field without a box over a list of rows, or only the D-106 message.
 * It follows the WAI-ARIA combobox pattern: the field is a combobox that
 * controls the listbox, and the highlighted row is its active descendant, so
 * focus never leaves the field. The current choice says so in its name
 * ("AZ-104 study, current") as well as with the check.
 */
function PickerPanel({ picker, onEvent, root, field }: PickerPanelProps) {
  useTopLayerPopover(root, () => onEvent({ type: 'close', how: 'outside' }))
  // Why a create didn't happen, read out each time, even in the same words as the last (D-109).
  const spoken = useStatusRegion(picker.status, picker.statusCount)

  // The highlighted row stays in sight when Up and Down move it through a list that scrolls.
  useEffect(() => {
    if (picker.highlight !== null) {
      document.getElementById(optionId(picker.highlight))?.scrollIntoView({ block: 'nearest' })
    }
  }, [picker.highlight])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const meant = tagPickerKey({ key: event.key, isComposing: event.nativeEvent.isComposing })
    if (meant !== null) {
      // Nothing else acts on these keys: no shortcut, no scrolling, no Tab out of the
      // picker, and an Enter that moved focus can't press the newly focused button.
      event.preventDefault()
      event.stopPropagation()
      onEvent(meant)
    }
  }

  // A press inside the picker never takes focus out of the field: the rows are picked by click.
  function keepFocus(event: PointerEvent<HTMLDivElement>): void {
    if (!(event.target instanceof HTMLInputElement)) {
      event.preventDefault()
    }
  }

  return (
    <div
      ref={root}
      id={TAG_PICKER_ID}
      className="tag-picker"
      popover="manual"
      role="dialog"
      aria-modal="true"
      aria-label={TAG_PICKER_WORDS.dialog}
      aria-describedby={picker.unreadable ? MESSAGE_ID : undefined}
      // With only the message, focus rests on the picker itself.
      tabIndex={-1}
      data-timer-control=""
      onKeyDown={onKeyDown}
      onPointerDown={keepFocus}
    >
      {picker.unreadable ? (
        <p id={MESSAGE_ID} className="tag-picker-message">
          {TAG_PICKER_WORDS.unreadable}
        </p>
      ) : (
        <>
          <label className="tag-picker-search">
            <SearchIcon />
            <input
              ref={field}
              className="tag-picker-field"
              type="text"
              role="combobox"
              aria-label={TAG_PICKER_WORDS.field}
              aria-expanded="true"
              aria-controls={LIST_ID}
              aria-autocomplete="list"
              aria-activedescendant={picker.highlight === null ? undefined : optionId(picker.highlight)}
              placeholder={TAG_PICKER_WORDS.field}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
              value={picker.text}
              onChange={(event) => onEvent({ type: 'text', text: event.target.value })}
            />
          </label>
          <ul id={LIST_ID} className="tag-picker-list" role="listbox" aria-label={TAG_PICKER_WORDS.list}>
            {picker.rows.map((row) => (
              <li
                key={row.key}
                id={optionId(row.key)}
                className="tag-picker-option"
                role="option"
                // The current choice says so in its name, which the eye gets from the check. A name
                // rather than hidden text, which Chrome would join with a space: "AZ-104 study , current".
                aria-label={row.current ? currentRowName(row.label) : undefined}
                aria-selected={row.highlighted ? true : undefined}
                aria-disabled={row.inert ? true : undefined}
                data-kind={row.kind}
                data-message={row.message}
                onClick={() => onEvent({ type: 'pick', key: row.key })}
              >
                {row.kind === 'create' && !row.message && <PlusIcon />}
                <span className="tag-picker-label">{row.label}</span>
                {row.current && <CheckIcon className="tag-picker-check" />}
              </li>
            ))}
          </ul>
          {/* Why a create didn't happen (D-105), read out politely each time, a retry that fails again included (D-109). */}
          <p className="visually-hidden" role="status">
            {spoken}
          </p>
        </>
      )}
    </div>
  )
}

/**
 * The tag pill below the time and the picker it opens (spec 6.2; D-101,
 * D-106, D-107). Display only (D-69): what the pill says, the rows, the
 * highlight and where focus goes all come from tagPicker.ts; this component
 * renders them and reports each press and key.
 *
 * The pill and the picker carry data-timer-control: focus on either counts
 * as on the timer's controls, so after a timer step it moves to Start/Pause
 * (D-77, D-101).
 */
export function TagPicker({ ref, pill, picker, onOpen, onEvent }: TagPickerProps) {
  const pillButton = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)

  useImperativeHandle(ref, () => ({
    focus: (target) => {
      if (target === 'pill') {
        pillButton.current?.focus()
      } else if (target === 'field') {
        field.current?.focus()
      } else {
        panel.current?.focus()
      }
    },
  }))

  const open = picker !== null
  return (
    <>
      <button
        ref={pillButton}
        type="button"
        className="tag-pill"
        data-chosen={pill.chosen}
        aria-label={pill.name}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? TAG_PICKER_ID : undefined}
        data-timer-control=""
        onClick={onOpen}
      >
        <TagIcon size={pill.chosen ? 12 : 14} />
        {/* Its own element, so a name wider than the line can break inside (D-109). */}
        <span className="tag-pill-text">{pill.text}</span>
      </button>
      {picker !== null && <PickerPanel picker={picker} onEvent={onEvent} root={panel} field={field} />}
    </>
  )
}
