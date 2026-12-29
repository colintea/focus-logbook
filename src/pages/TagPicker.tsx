import { type ChangeEvent, type KeyboardEvent, type PointerEvent, type Ref, type RefObject, useEffect, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import { EmptyTagIcon, NewTagIcon, TagPageIcon, TickIcon } from '../components/icons.tsx'
import { useTopLayerPopover } from '../components/useTopLayerPopover.ts'
import { HIGHLIGHT_MOVED } from '../shell/followTooltips.ts'
import type { PickerListEvent } from '../timer/pickerList.ts'
import { currentRowName, TAG_PICKER_WORDS, type TagPickerFocus, type TagPickerView, tagPickerKey, type TagPillView } from '../timer/tagPicker.ts'
import { takeTagName } from '../timer/typedText.ts'
import { keepToLimit } from './fieldTyping.ts'
import { tallestList } from './listPlace.ts'
import { useListPlace } from './useListPlace.ts'
import './TagPicker.css'

/** On the card, or in a finished session's open row: each has its own look for the tag, and its own IDs. */
export type TagPlace = 'card' | 'row'

const PANEL_IDS = { card: 'tag-picker', row: 'row-tag-picker' } as const

/** What the page asks of the tag and its list: to move keyboard focus to one of them (D-101, D-107). */
export interface TagPickerHandle {
  readonly focus: (target: Exclude<TagPickerFocus, 'primary'>) => void
}

interface TagListProps {
  readonly place: TagPlace
  readonly view: TagPickerView
  /** How many rows it can have at most (mostRows). */
  readonly most: number
  readonly tag: RefObject<HTMLButtonElement | null>
  readonly root: RefObject<HTMLDivElement | null>
  readonly field: RefObject<HTMLInputElement | null>
  readonly onEvent: (event: PickerListEvent) => void
  /** Any other key. */
  readonly onOtherKey?: (event: KeyboardEvent<HTMLElement>) => void
}

/**
 * The open list (handoff 4.7; D-101, D-107, D-186), in the browser's top layer:
 * a field over the rows, or only the D-106 message. It follows the WAI-ARIA
 * combobox pattern: the field is a combobox that controls the listbox, and the
 * highlighted row is its active descendant, so focus never leaves the field.
 * The current choice says so in its name ("AZ-104 study, current") as well as
 * with the check. Not a modal dialog: a screen reader has to hear the message
 * at the bottom too.
 */
function TagList({ place, view, most, tag, root, field, onEvent, onOtherKey }: TagListProps) {
  const panelId = PANEL_IDS[place]
  const listId = `${panelId}-list`
  const messageId = `${panelId}-message`
  const optionId = (key: string): string => `${panelId}-option-${key}`
  const { unreadable, text, rows, highlight, status } = view
  const hasRows = rows.length > 0

  useTopLayerPopover(root, () => onEvent({ type: 'close', how: 'outside' }))
  useListPlace(tag, root, {
    heightsOf: (list) => {
      const height = list.offsetHeight
      // The field is as high as a row.
      return { opened: height, tallest: tallestList({ height, rowHeight: list.querySelector('input')?.offsetHeight ?? 0, now: rows.length, most }) }
    },
    again: unreadable,
  })

  // A full name takes no more, and keeps its end (D-178): asked before the browser changes the field.
  useLayoutEffect(() => (field.current === null ? undefined : keepToLimit(field.current, takeTagName)), [field, unreadable])

  // The highlighted row stays in sight, and its tooltip follows it if its name is cut short (followTooltips.ts).
  const rowKeys = rows.map(({ key }) => key).join(' ')
  const highlightedId = highlight === null ? undefined : optionId(highlight)
  useEffect(() => {
    const row = highlightedId === undefined ? null : document.getElementById(highlightedId)
    row?.scrollIntoView({ block: 'nearest' })
    ;(row ?? field.current)?.dispatchEvent(new Event(HIGHLIGHT_MOVED, { bubbles: true }))
  }, [field, highlightedId, rowKeys])

  function onChange({ target }: ChangeEvent<HTMLInputElement>): void {
    const { text: kept, caret } = takeTagName(text, target.value, target.selectionStart ?? undefined)
    if (kept !== target.value) {
      // Where the field couldn't ask before, a word that was composed, say: cut to its length here, with the cursor where it was.
      target.value = kept
      target.setSelectionRange(caret, caret)
    }
    onEvent({ type: 'text', text: kept })
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const meant = tagPickerKey({ key: event.key, isComposing: event.nativeEvent.isComposing, repeat: event.repeat })
    if (meant === null) {
      onOtherKey?.(event)
      return
    }
    // Nothing else acts on these keys: no shortcut, no scrolling, no Tab out of the
    // list, and an Enter that moved focus can't press the newly focused button.
    event.preventDefault()
    event.stopPropagation()
    onEvent(meant)
  }

  // A press inside the list never takes focus out of the field: the rows are picked by click.
  function keepFocus(event: PointerEvent<HTMLDivElement>): void {
    if (!(event.target instanceof HTMLInputElement)) {
      event.preventDefault()
    }
  }

  return (
    <div
      ref={root}
      id={panelId}
      // While the tags can't be read, one line (D-176).
      className={unreadable ? 'tag-picker tag-picker-one-line' : 'tag-picker'}
      popover="manual"
      role="dialog"
      aria-label={TAG_PICKER_WORDS.dialog}
      aria-describedby={unreadable ? messageId : undefined}
      // With only the message, focus rests on the list itself.
      tabIndex={-1}
      // Focus in the card's list counts as on the timer's controls (D-77, D-101). In a row it isn't one of them (D-186).
      data-timer-control={place === 'card' ? '' : undefined}
      onKeyDown={onKeyDown}
      onPointerDown={keepFocus}
    >
      {unreadable ? (
        <p id={messageId} className="tag-picker-message">
          {TAG_PICKER_WORDS.unreadable}
        </p>
      ) : (
        <>
          <input
            ref={field}
            className="tag-picker-field"
            type="text"
            role="combobox"
            aria-label={TAG_PICKER_WORDS.field}
            // Without rows there is no list to announce.
            aria-expanded={hasRows}
            aria-controls={hasRows ? listId : undefined}
            aria-autocomplete="list"
            aria-activedescendant={highlightedId}
            placeholder={TAG_PICKER_WORDS.field}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            value={text}
            onChange={onChange}
          />
          <div className="tag-picker-rows">
            {hasRows && (
              // With a highlighted row, the one under the mouse has no color: never two (D-186).
              <ul id={listId} className="tag-picker-list" role="listbox" aria-label={TAG_PICKER_WORDS.list} data-highlighted={highlight !== null}>
                {rows.map((row) => (
                  <li
                    key={row.key}
                    id={optionId(row.key)}
                    className="tag-picker-option has-tooltip"
                    role="option"
                    // The current choice says so in its name, which the eye gets from the check. A name
                    // rather than hidden text, which Chrome would join with a space: "AZ-104 study , current".
                    aria-label={row.current ? currentRowName(row.label) : undefined}
                    aria-selected={row.highlighted ? true : undefined}
                    data-kind={row.kind}
                    onClick={() => onEvent({ type: 'pick', key: row.key })}
                  >
                    {row.kind === 'create' ? <NewTagIcon /> : <TagPageIcon />}
                    <span className="tag-picker-label" data-may-be-cut="">
                      {row.label}
                    </span>
                    {row.current && <TickIcon className="tag-picker-check" />}
                    <span className="tooltip tag-picker-tooltip" aria-hidden="true">
                      {row.label}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {status !== '' && (
              // In place of the rows, and not one: Enter and a press do nothing. Read out from the region below.
              <p className="tag-picker-limit" aria-hidden="true">
                {status}
              </p>
            )}
          </div>
          <p className="visually-hidden" role="status">
            {status}
          </p>
        </>
      )}
    </div>
  )
}

export interface TagPickerProps extends Pick<TagListProps, 'place' | 'most' | 'onEvent' | 'onOtherKey'> {
  readonly ref: Ref<TagPickerHandle>
  readonly pill: TagPillView
  /** Without a tag it is only a symbol, and this is its tooltip (D-194). */
  readonly tooltip: string
  /** What the open list shows, or null while it is closed. */
  readonly picker: TagPickerView | null
  /** A press on the tag. */
  readonly onOpen: () => void
}

/**
 * A tag that can be changed, and the list it opens (spec 6.2; handoff 4.2, 4.5,
 * 4.7; D-101, D-107, D-186), on the card and in a finished session's open row.
 * Display only (D-69): what the tag says, the rows, the highlight and where
 * focus goes all come from tagPicker.ts; this component renders them and
 * reports each press and key.
 *
 * On the card, both carry data-timer-control: focus on either counts as on
 * the timer's controls, so after a timer step it moves to Start/Pause (D-77).
 */
export function TagPicker({ ref, place, pill, tooltip, picker, most, onOpen, onEvent, onOtherKey }: TagPickerProps) {
  const tag = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)

  useImperativeHandle(ref, () => ({
    focus: (target) => {
      const element = { pill: tag, field, picker: list }[target]
      // The list lies over the page, so nothing scrolls to it.
      element.current?.focus({ preventScroll: target !== 'pill' })
    },
  }))

  const { chosen } = pill
  const button = {
    ref: tag,
    'data-chosen': chosen,
    'aria-label': pill.name,
    'aria-haspopup': 'dialog',
    'aria-expanded': picker !== null,
    'aria-controls': picker !== null ? PANEL_IDS[place] : undefined,
    'data-timer-control': place === 'card' ? '' : undefined,
    onClick: onOpen,
  } as const
  return (
    <>
      {/* A name is in its own element, so one wider than the card can break inside (D-109). */}
      {place === 'card' ? (
        <button type="button" className={chosen ? 'card-tag' : 'card-tag has-tooltip'} {...button}>
          {chosen ? (
            <span className="card-tag-text">{pill.text}</span>
          ) : (
            <>
              <EmptyTagIcon />
              <span className="tooltip card-tag-tooltip" aria-hidden="true">
                {tooltip}
              </span>
            </>
          )}
        </button>
      ) : (
        <button type="button" className={chosen ? 'row-tag' : 'row-tag has-tooltip'} {...button}>
          {chosen ? (
            <span className="row-tag-text">{pill.text}</span>
          ) : (
            <>
              <EmptyTagIcon />
              {/* Under it: above, it would lie over the task's name. */}
              <span className="tooltip tooltip-below" aria-hidden="true">
                {tooltip}
              </span>
            </>
          )}
        </button>
      )}
      {picker !== null && <TagList place={place} view={picker} most={most} tag={tag} root={list} field={field} onEvent={onEvent} onOtherKey={onOtherKey} />}
    </>
  )
}
