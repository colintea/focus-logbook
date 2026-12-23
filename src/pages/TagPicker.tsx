import { type KeyboardEvent, type PointerEvent, type Ref, type RefObject, useEffect, useImperativeHandle, useRef } from 'react'
import { CheckIcon, PlusIcon, SearchIcon, SmallChevronIcon, TagIcon } from '../components/icons.tsx'
import { useStatusRegion } from '../components/useStatusRegion.ts'
import { useTopLayerPopover } from '../components/useTopLayerPopover.ts'
import type { PickerListEvent } from '../timer/pickerList.ts'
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

// --- What the timer's tag picker and the Stats tag filter share (D-101, D-130) ---

/** The ids of one picker's parts. */
export interface PickerIds {
  /** The picker, for the pill's aria-controls. */
  readonly panel: string
  readonly list: string
  /** The D-106 message, which describes the picker while it shows alone. */
  readonly message: string
  /** A row's id, for the field's aria-activedescendant. */
  readonly option: (key: string) => string
}

/** The words of one picker. */
export interface PickerWords {
  /** The picker's accessible name. */
  readonly dialog: string
  /** The field's placeholder and accessible name. */
  readonly field: string
  /** The list's accessible name. */
  readonly list: string
  /** All the picker shows while the tags can't be read (D-106). */
  readonly unreadable: string
  /** The current choice's accessible name: "AZ-104 study, current" (the eye gets it from the check). */
  readonly currentRowName: (label: string) => string
}

/** One row as the picker draws it. */
export interface PickerPanelRow {
  readonly key: string
  /** Its data-kind, for its color: 'none' (No tag), 'tag', 'create', 'all'. */
  readonly kind: string
  readonly label: string
  readonly current: boolean
  readonly highlighted: boolean
  /** The timer's Create row shows a message instead of Create tag “…”. */
  readonly message?: boolean
  /** Enter or a press does nothing. */
  readonly inert?: boolean
}

/** What the open picker shows. */
export interface PickerPanelView {
  /** The tags can't be read: only the D-106 message, no field and no list. */
  readonly unreadable: boolean
  readonly text: string
  readonly rows: readonly PickerPanelRow[]
  /** The highlighted row's key, or null with no rows. */
  readonly highlight: string | null
  /** A line in place of the list ("No tags match", D-130), or null (the list shows). */
  readonly noMatch?: string | null
  /** What the picker's polite status region reads out, and how many times it has said it (D-109). */
  readonly status: string
  readonly statusCount: number
}

interface PickerPanelProps {
  readonly ids: PickerIds
  readonly words: PickerWords
  /** A class besides tag-picker, for where it opens: the Stats filter's opens right-aligned under its own pill. */
  readonly className?: string
  /** Focus in the timer's picker counts as on the timer's controls (data-timer-control, D-77, D-101). */
  readonly timerControl: boolean
  readonly view: PickerPanelView
  readonly onEvent: (event: PickerListEvent) => void
  readonly root: RefObject<HTMLDivElement | null>
  readonly field: Ref<HTMLInputElement>
}

/**
 * The open picker (D-101, D-107, D-130), in the browser's top layer, just
 * below its pill: a field without a box over a list of rows, or only the
 * D-106 message. It follows the WAI-ARIA combobox pattern: the field is a
 * combobox that controls the listbox, and the highlighted row is its active
 * descendant, so focus never leaves the field. The current choice says so in
 * its name ("AZ-104 study, current") as well as with the check. Keys mean
 * what tagPickerKey says, in both pickers.
 */
export function PickerPanel({ ids, words, className, timerControl, view, onEvent, root, field }: PickerPanelProps) {
  useTopLayerPopover(root, () => onEvent({ type: 'close', how: 'outside' }))
  // What the status region reads out, each time, even in the same words as the last (D-109).
  const spoken = useStatusRegion(view.status, view.statusCount)
  const noMatch = view.noMatch ?? null

  // The highlighted row stays in sight when Up and Down move it through a list that scrolls.
  useEffect(() => {
    if (view.highlight !== null) {
      document.getElementById(ids.option(view.highlight))?.scrollIntoView({ block: 'nearest' })
    }
  }, [ids, view.highlight])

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
      id={ids.panel}
      className={className === undefined ? 'tag-picker' : `tag-picker ${className}`}
      popover="manual"
      role="dialog"
      aria-modal="true"
      aria-label={words.dialog}
      aria-describedby={view.unreadable ? ids.message : undefined}
      // With only the message, focus rests on the picker itself.
      tabIndex={-1}
      data-timer-control={timerControl ? '' : undefined}
      onKeyDown={onKeyDown}
      onPointerDown={keepFocus}
    >
      {view.unreadable ? (
        <p id={ids.message} className="tag-picker-message">
          {words.unreadable}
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
              aria-label={words.field}
              // With no tag matching, there is no list to show: the line below says so.
              aria-expanded={noMatch === null ? 'true' : 'false'}
              aria-controls={noMatch === null ? ids.list : undefined}
              aria-autocomplete="list"
              aria-activedescendant={view.highlight === null ? undefined : ids.option(view.highlight)}
              placeholder={words.field}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
              value={view.text}
              onChange={(event) => onEvent({ type: 'text', text: event.target.value })}
            />
          </label>
          {noMatch === null ? (
            <ul id={ids.list} className="tag-picker-list" role="listbox" aria-label={words.list}>
              {view.rows.map((row) => (
                <li
                  key={row.key}
                  id={ids.option(row.key)}
                  className="tag-picker-option"
                  role="option"
                  // The current choice says so in its name, which the eye gets from the check. A name
                  // rather than hidden text, which Chrome would join with a space: "AZ-104 study , current".
                  aria-label={row.current ? words.currentRowName(row.label) : undefined}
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
          ) : (
            // Not an option, so Enter does nothing (D-130). Read out from the status region below.
            <p className="tag-picker-no-match" aria-hidden="true">
              {noMatch}
            </p>
          )}
          {/* Read out politely each time: why a create didn't happen (D-105, D-109), or that no tag matches (D-130). */}
          <p className="visually-hidden" role="status">
            {spoken}
          </p>
        </>
      )}
    </div>
  )
}

interface PickerPillProps {
  readonly ref: Ref<HTMLButtonElement>
  /** A class besides tag-pill: the Stats filter's pill has its own anchor name. */
  readonly className?: string
  /** A choice is made: the soft filled pill. Otherwise quiet text with no fill ("All tags"). */
  readonly chosen: boolean
  readonly text: string
  /** Its accessible name, which contains `text` (D-108). */
  readonly name: string
  /** Its picker is open. */
  readonly open: boolean
  /** The picker's id. */
  readonly controls: string
  /** Focus on the timer's pill counts as on the timer's controls (data-timer-control, D-77, D-101). */
  readonly timerControl: boolean
  /** A 12 px chevron after the name: the Stats filter's (D-130). */
  readonly chevron: boolean
  readonly onOpen: () => void
}

/**
 * The History page's filter pill (D-101, D-107, D-130), as the timer's pill
 * looked before the card: the tag icon and the name, a 44 px press area, the
 * hand cursor; a darker fill on hover and while its picker is open.
 */
export function PickerPill({ ref, className, chosen, text, name, open, controls, timerControl, chevron, onOpen }: PickerPillProps) {
  return (
    <button
      ref={ref}
      type="button"
      className={className === undefined ? 'tag-pill' : `tag-pill ${className}`}
      data-chosen={chosen}
      aria-label={name}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? controls : undefined}
      data-timer-control={timerControl ? '' : undefined}
      onClick={onOpen}
    >
      <TagIcon size={chosen ? 12 : 14} />
      {/* Its own element, so a name wider than the line can break inside (D-109). */}
      <span className="tag-pill-text">{text}</span>
      {chevron && <SmallChevronIcon className="tag-pill-chevron" />}
    </button>
  )
}

// --- The timer's tag pill and picker ---------------------------------------------

/** The picker's id, for the pill's aria-controls. */
export const TAG_PICKER_ID = 'tag-picker'

const TIMER_PICKER_IDS: PickerIds = {
  panel: TAG_PICKER_ID,
  list: 'tag-picker-list',
  message: 'tag-picker-message',
  option: (key) => `tag-picker-option-${key}`,
}

const TIMER_PICKER_WORDS: PickerWords = {
  dialog: TAG_PICKER_WORDS.dialog,
  field: TAG_PICKER_WORDS.field,
  list: TAG_PICKER_WORDS.list,
  unreadable: TAG_PICKER_WORDS.unreadable,
  currentRowName,
}

/** What the Timer page asks of the pill and the picker: to move keyboard focus to one of them (D-101, D-107). */
export interface TagPickerHandle {
  readonly focus: (target: Exclude<TagPickerFocus, 'primary'>) => void
}

export interface TagPickerProps {
  readonly ref: Ref<TagPickerHandle>
  readonly pill: TagPillView
  /** "Pick a tag (T)", or without the key while the shortcuts are off. */
  readonly tooltip: string
  /** What the open picker shows, or null while it is closed. */
  readonly picker: TagPickerView | null
  /** A press on the pill. */
  readonly onOpen: () => void
  /** Everything else, as the picker's events. */
  readonly onEvent: (event: TagPickerEvent) => void
}

/**
 * The tag pill on the card and the picker it opens (spec 6.2; D-101, D-106,
 * D-107). Display only (D-69): what the pill says, the rows, the highlight
 * and where focus goes all come from tagPicker.ts; this component renders
 * them and reports each press and key. The pill has the card's look, words on
 * a fill (handoff 4.2), not the look of the filter on History (PickerPill).
 *
 * The pill and the picker carry data-timer-control: focus on either counts
 * as on the timer's controls, so after a timer step it moves to Start/Pause
 * (D-77, D-101).
 */
export function TagPicker({ ref, pill, tooltip, picker, onOpen, onEvent }: TagPickerProps) {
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

  return (
    <>
      <button
        ref={pillButton}
        type="button"
        className="card-tag has-tooltip"
        data-chosen={pill.chosen}
        aria-label={pill.name}
        aria-haspopup="dialog"
        aria-expanded={picker !== null}
        aria-controls={picker !== null ? TAG_PICKER_ID : undefined}
        data-timer-control=""
        onClick={onOpen}
      >
        {/* Its own element, so a name wider than the card can break inside (D-109). */}
        <span className="card-tag-text">{pill.text}</span>
        {picker === null && (
          <span className="tooltip tooltip-below" aria-hidden="true">
            {tooltip}
          </span>
        )}
      </button>
      {picker !== null && (
        <PickerPanel
          ids={TIMER_PICKER_IDS}
          words={TIMER_PICKER_WORDS}
          // While the tags can't be read, one line in the prototype's list (D-176). The list itself keeps its old look until slice R8.
          className={picker.unreadable ? 'tag-picker-one-line' : undefined}
          timerControl
          view={picker}
          onEvent={onEvent}
          root={panel}
          field={field}
        />
      )}
    </>
  )
}
