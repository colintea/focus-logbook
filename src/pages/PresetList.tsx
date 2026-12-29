import { type ChangeEvent, type CSSProperties, type FocusEvent, type KeyboardEvent, type MouseEvent, type Ref, type RefObject, useEffect, useEffectEvent, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import { BackIcon, PresetChevronIcon, StepIcon, TrashIcon } from '../components/icons.tsx'
import { NEW_PRESET_NAME } from '../timer/presets.ts'
import { ASIDE_MS } from '../timer/namePlaces.ts'
import { type ListView, moveKey, nextRow, type OnePresetView, PRESET_LIST_WORDS, type PresetButtonView, type PresetNumber, type PresetsEvent } from '../timer/presetList.ts'
import { nameKey } from '../timer/taskName.ts'
import { takeTagName } from '../timer/typedText.ts'
import { dragNames, type NameDragging, slideRow } from './dragNames.ts'
import { keepToLimit } from './fieldTyping.ts'
import { PRESETS_GAP } from './listPlace.ts'
import { NumberField } from './NumberField.tsx'
import { PresetRow } from './PresetRow.tsx'
import { useListPlace } from './useListPlace.ts'
import './PresetList.css'

/** The list's id, for the aria-controls of the preset's name on the card. */
const LIST_ID = 'presets'
/** The one line there is while the presets can't be read, which describes the list. */
const UNREAD_ID = 'presets-unread'
/** The line under the strip: a number's limits while you are in its field, which it so describes. */
const LINE_ID = 'presets-line'
const DESCRIPTION_ID = 'card-preset-description'

/** How long the name fades, in ms (PresetList.css). */
const FADE_MS = 300

export interface PresetButtonProps {
  readonly ref: RefObject<HTMLButtonElement | null>
  readonly view: PresetButtonView
  /** The list is open. */
  readonly open: boolean
  /** Before a session. Once one starts it fades out, takes no room and can't be reached (handoff 4.2). */
  readonly shown: boolean
  readonly onPress: () => void
}

/**
 * The preset's name on the card, after the sessions it sets (handoff 4.2, 4.3;
 * D-150, D-195). It is 28 px tall and takes a press 44 px tall. A name that is
 * cut short has a tooltip.
 *
 * Like the list and the clock it carries data-preset-control: all of them can
 * go while they have keyboard focus, when a session starts in the pop-out
 * (TimerPage).
 */
export function PresetButton({ ref, view, open, shown, onPress }: PresetButtonProps) {
  // It fades where it was. It takes no room by then, so what is around it is no longer what keeps it there.
  useLayoutEffect(() => {
    const button = ref.current
    if (shown || button === null) {
      return undefined
    }
    const { style } = button
    style.position = 'relative'
    const { offsetLeft, offsetTop } = button
    style.position = ''
    style.left = `${offsetLeft - Number.parseFloat(window.getComputedStyle(button).marginLeft)}px`
    style.top = `${offsetTop}px`
    const forget = (): void => {
      style.left = ''
      style.top = ''
    }
    // Gone, it must not reach out of a window that gets narrower.
    const timeout = window.setTimeout(forget, FADE_MS)
    return () => {
      window.clearTimeout(timeout)
      forget()
    }
  }, [ref, shown])

  return (
    <button
      ref={ref}
      type="button"
      className="card-preset has-tooltip"
      data-shown={shown}
      inert={!shown}
      aria-label={view.name}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-controls={open ? LIST_ID : undefined}
      aria-describedby={open ? undefined : DESCRIPTION_ID}
      data-timer-control=""
      data-preset-control=""
      onMouseDown={(event) => {
        // The press that closes the list mustn't close it by taking focus first: the click would open it again.
        if (open) {
          event.preventDefault()
        }
      }}
      onClick={onPress}
    >
      <span className="card-preset-text" data-may-be-cut="">
        {view.text}
      </span>
      <PresetChevronIcon className="card-preset-chevron" />
      <span className="tooltip card-preset-tooltip" aria-hidden="true">
        {view.text}
      </span>
      {/* Only for screen readers: the card and the list say it to the eye. */}
      {!open && (
        <span id={DESCRIPTION_ID} hidden>
          {view.description}
        </span>
      )}
    </button>
  )
}

/** What the page asks of the list: to move keyboard focus to something in it (D-195). */
export interface PresetListHandle {
  /** `row`: the row of that preset, or the list itself while there is only its one line. */
  readonly focus: (target: 'back' | 'name' | { readonly row: string }) => void
}

export interface PresetListProps {
  readonly ref: Ref<PresetListHandle>
  /** The rows, or null while the presets can't be read: then it is one line (D-177). */
  readonly list: ListView | null
  /** The preset being changed, which shows in their place. */
  readonly one: OnePresetView | null
  /** The preset's name on the card, which it opens under. A press on it isn't one beside the list: it closes it by itself. */
  readonly button: RefObject<HTMLButtonElement | null>
  readonly onEvent: (event: PresetsEvent) => void
  readonly onPressBeside: (event: PointerEvent) => void
}

/** Puts focus on a row, or New preset, and that in sight among the rows. The page doesn't scroll for it. */
function focusOnRow(button: HTMLElement): void {
  button.focus({ preventScroll: true })
  keepInSight(button)
}

/** Scrolls the rows, and nothing else, as little as it takes for all of this one to show. By its place, for it can still be sliding there. */
function keepInSight(button: Element): void {
  const row = button.closest<HTMLElement>('.preset-row')
  const rows = button.closest('.presets-rows')
  if (row !== null && rows !== null) {
    const { offsetTop, offsetHeight } = row
    rows.scrollTop = Math.max(offsetTop + offsetHeight - rows.clientHeight, Math.min(rows.scrollTop, offsetTop))
  }
}

/**
 * Lets the rows be dragged (dragNames.ts), and moved with Alt and Up or Down.
 * Returns the ref for what holds them. A held row goes back by itself when the
 * rows change: after a pick in the pop-out, say.
 */
function useMovingRows(list: ListView | null, showsRows: boolean, onEvent: (event: PresetsEvent) => void): { readonly rows: RefObject<HTMLDivElement | null>; readonly onMove: (event: PresetsEvent) => void } {
  const rows = useRef<HTMLDivElement>(null)
  const dragging = useRef<NameDragging | null>(null)
  const interrupted = useRef<string | null>(null)
  // Where the rows were before a move with the keyboard.
  const places = useRef<ReadonlyMap<Element, number> | null>(null)
  const onDrop = useEffectEvent((presetId: string, toIndex: number) => onEvent({ type: 'drop', presetId, toIndex }))
  const onPutBack = useEffectEvent((presetId: string) => onEvent({ type: 'put_back', presetId }))

  // They are in the page only while no preset shows in their place, and the presets can be read.
  useEffect(() => {
    if (!showsRows || rows.current === null) {
      return undefined
    }
    const names = dragNames(rows.current, { onDrop: (presetId, toIndex) => onDrop(presetId, toIndex), onPutBack: (presetId) => onPutBack(presetId) })
    dragging.current = names
    return () => {
      dragging.current = null
      names.stop()
    }
  }, [showsRows])

  // Which rows there are, in which order, and which one has the tick.
  const order = (list?.rows ?? []).map(({ id, ticked }) => (ticked ? `${id} ticked` : id)).join()
  useLayoutEffect(() => {
    const presetId = interrupted.current
    interrupted.current = null
    if (presetId !== null) {
      onPutBack(presetId)
    }
    const before = places.current
    places.current = null
    if (before !== null && document.activeElement !== null && rows.current?.contains(document.activeElement) === true) {
      keepInSight(document.activeElement)
    }
    before?.forEach((top, row) => row instanceof HTMLElement && row.isConnected && slideRow(row, top - row.getBoundingClientRect().top, ASIDE_MS))
    return () => {
      interrupted.current = dragging.current?.interrupt() ?? null
    }
  }, [order])

  return {
    rows,
    onMove: (event) => {
      places.current = new Map([...(rows.current?.children ?? [])].map((row) => [row, row.getBoundingClientRect().top]))
      onEvent(event)
    },
  }
}

/**
 * The list of presets under the preset's name (handoff 4.3; D-150, D-177,
 * D-195), and one of them in the same box, to be changed. Display only (D-69):
 * what it shows, what each press and key does and where focus goes all come
 * from presetList.ts, and where it opens from listPlace.ts.
 *
 * It is in the browser's top layer, so nothing on the page moves for it. A
 * press beside it closes it and does what it is on, as with "Just this once"
 * (JustOnce.tsx) and unlike the tag list.
 */
export function PresetList({ ref, list, one, button, onEvent, onPressBeside }: PresetListProps) {
  const root = useRef<HTMLDivElement>(null)
  const back = useRef<HTMLButtonElement>(null)
  const nameField = useRef<HTMLInputElement>(null)
  const isUnread = list === null
  const { rows, onMove } = useMovingRows(list, !isUnread && one === null, onEvent)

  // Before the first paint, so it never shows in the page's flow. Strict mode runs this twice.
  useLayoutEffect(() => {
    if (root.current !== null && !root.current.matches(':popover-open')) {
      root.current.showPopover()
    }
  }, [])

  // On one side for the rows and for one preset, whichever is higher, so it doesn't change sides at the pencil.
  useListPlace(button, root, {
    heightsOf: (element) => {
      element.style.height = isUnread ? '' : 'var(--presets-highest)'
      const height = element.offsetHeight
      element.style.height = ''
      return { opened: height, tallest: height }
    },
    gap: PRESETS_GAP,
    again: isUnread,
  })

  useImperativeHandle(ref, () => ({
    focus: (target) => {
      if (target === 'back') {
        back.current?.focus({ preventScroll: true })
      } else if (target === 'name') {
        // A new preset: its name is selected, so what you type takes its place.
        nameField.current?.focus({ preventScroll: true })
        nameField.current?.select()
      } else {
        const row = root.current?.querySelector<HTMLElement>(`[data-preset="${CSS.escape(target.row)}"] > .preset-pick`)
        if (row === null || row === undefined) {
          root.current?.focus({ preventScroll: true })
        } else {
          focusOnRow(row)
        }
      }
    },
  }))

  // Not only when focus leaves it: on an iPhone a tap beside a field leaves the cursor in it.
  const onPress = useEffectEvent((event: PointerEvent) => {
    const { target } = event
    if (target instanceof Node && root.current?.contains(target) !== true && button.current?.contains(target) !== true) {
      onPressBeside(event)
    }
  })
  useEffect(() => {
    const listener = (event: PointerEvent): void => onPress(event)
    window.addEventListener('pointerdown', listener, true)
    return () => window.removeEventListener('pointerdown', listener, true)
  }, [])

  /** An Enter that is held down presses one thing and no more: not the row that Back leads to, or Back after a name. */
  function onKeyDownFirst(event: KeyboardEvent<HTMLDivElement>): void {
    // Minus and plus go on, as with any button.
    const isStep = event.target instanceof Element && event.target.closest('.presets-step-button') !== null
    if (event.key === 'Enter' && event.repeat && !isStep) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const { target } = event
    const row = target instanceof Element ? target.closest<HTMLElement>('.preset-row') : null
    const by = moveKey(event)
    if (by !== null && row !== null) {
      // At the ends too, where nothing moves.
      event.preventDefault()
      onMove({ type: 'move', presetId: row.dataset.preset ?? '', by })
      return
    }
    const all = [...(root.current?.querySelectorAll<HTMLElement>('.preset-pick, .presets-add') ?? [])]
    // From a pencil it goes to the next row, not to the next pencil.
    const at = all.findIndex((item) => target instanceof Node && (item.closest('.preset-row') ?? item).contains(target))
    const to = at === -1 ? null : nextRow(event, at, all.length)
    if (to !== null) {
      event.preventDefault()
      focusOnRow(all[to])
    }
  }

  function onBlur({ target, relatedTarget }: FocusEvent<HTMLDivElement>): void {
    // Tab went past its ends. Not when another window comes to the front, with focus still on its own.
    if (document.activeElement !== target && relatedTarget instanceof Node && root.current?.contains(relatedTarget) !== true) {
      onEvent({ type: 'left' })
    }
  }

  // A press beside its buttons and fields takes focus nowhere.
  function keepFocus(event: MouseEvent<HTMLDivElement>): void {
    if (!(event.target instanceof Element && event.target.closest('button, input') !== null)) {
      event.preventDefault()
    }
  }

  let inside = null
  if (list === null) {
    inside = (
      <p id={UNREAD_ID} className="presets-unread">
        {PRESET_LIST_WORDS.unread}
      </p>
    )
  } else if (one !== null) {
    inside = <OnePreset key={one.id} view={one} back={back} nameField={nameField} onEvent={onEvent} />
  } else {
    inside = (
      <div className="presets-list" role="group" aria-label={PRESET_LIST_WORDS.names}>
        <div ref={rows} className="presets-rows">
          {list.rows.map((row) => (
            <PresetRow key={row.id} row={row} onPick={() => onEvent({ type: 'pick', presetId: row.id })} onChange={() => onEvent({ type: 'change', presetId: row.id })} />
          ))}
        </div>
        {list.canAdd && (
          <div className="presets-last">
            <button type="button" className="presets-add" onClick={() => onEvent({ type: 'add' })}>
              <StepIcon sign="plus" />
              {PRESET_LIST_WORDS.add}
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      ref={root}
      id={LIST_ID}
      className="presets"
      popover="manual"
      role="dialog"
      aria-label={PRESET_LIST_WORDS.list}
      aria-describedby={isUnread ? UNREAD_ID : undefined}
      // With only the one line, focus rests on the list itself.
      tabIndex={-1}
      style={list === null ? undefined : ({ '--presets-count': list.rows.length, '--presets-can-add': list.canAdd ? 1 : 0 } as CSSProperties)}
      data-timer-control=""
      data-preset-control=""
      onKeyDownCapture={onKeyDownFirst}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      onMouseDown={keepFocus}
    >
      {inside}
    </div>
  )
}

interface OnePresetProps {
  readonly view: OnePresetView
  readonly back: Ref<HTMLButtonElement>
  readonly nameField: RefObject<HTMLInputElement | null>
  readonly onEvent: (event: PresetsEvent) => void
}

/** One preset (handoff 4.3; D-195): the way back, its name, the four numbers, one round to scale, how long that takes, and Delete. */
function OnePreset({ view, back, nameField, onEvent }: OnePresetProps) {
  return (
    <div className="presets-one">
      <div className="presets-head">
        <button ref={back} type="button" className="presets-back has-tooltip" aria-label={PRESET_LIST_WORDS.backName} onClick={() => onEvent({ type: 'back' })}>
          <BackIcon />
          <span className="tooltip tooltip-below" aria-hidden="true">
            {PRESET_LIST_WORDS.back}
          </span>
        </button>
        <PresetName field={nameField} text={view.nameText} onEvent={onEvent} />
      </div>
      <div className="presets-body">
        {view.numbers.map((number) => (
          <NumberRow key={number.field} number={number} onEvent={onEvent} />
        ))}
        {/* The line under it says the same in words. */}
        <div className="presets-strip" aria-hidden="true">
          {view.round.map(({ kind, minutes }, index) => (
            // The blocks never reorder, so their position is their identity.
            <i key={index} data-kind={kind} style={{ flexGrow: minutes }} />
          ))}
        </div>
        <div className="presets-foot">
          <p id={LINE_ID} className="presets-line">
            <span aria-hidden="true">{view.line.text}</span>
            <span className="visually-hidden">{view.line.spoken}</span>
          </p>
          {view.canDelete && (
            <button type="button" className="presets-delete has-tooltip" aria-label={PRESET_LIST_WORDS.delete} onClick={() => onEvent({ type: 'delete' })}>
              <TrashIcon />
              <span className="tooltip presets-delete-tooltip" aria-hidden="true">
                {PRESET_LIST_WORDS.delete}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

interface PresetNameProps {
  readonly field: RefObject<HTMLInputElement | null>
  readonly text: string
  readonly onEvent: (event: PresetsEvent) => void
}

/**
 * The name is a field, as wide as its text: it lies over a hidden copy of that
 * (data-text, PresetList.css). It keeps to 24 characters as a tag's does
 * (D-190).
 */
function PresetName({ field, text, onEvent }: PresetNameProps) {
  // A full name takes no more, and keeps its end: asked before the browser changes the field.
  useLayoutEffect(() => (field.current === null ? undefined : keepToLimit(field.current, takeTagName)), [field])

  function onChange({ target }: ChangeEvent<HTMLInputElement>): void {
    const { text: kept, caret } = takeTagName(text, target.value, target.selectionStart ?? undefined)
    if (kept !== target.value) {
      // Where the field couldn't ask before, a word that was composed, say: cut to its length here, with the cursor where it was.
      target.value = kept
      target.setSelectionRange(caret, caret)
    }
    onEvent({ type: 'type', field: 'name', text: kept })
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const meant = nameKey({ key: event.key, isComposing: event.nativeEvent.isComposing })
    if (meant !== null) {
      // Focus moves to the arrow back: without this the browser would let the same Enter press it.
      event.preventDefault()
      event.stopPropagation()
      onEvent({ type: meant })
    }
  }

  return (
    <span className="presets-name-field" data-text={text === '' ? NEW_PRESET_NAME : text}>
      <input
        ref={field}
        type="text"
        size={1}
        aria-label={PRESET_LIST_WORDS.nameField}
        placeholder={NEW_PRESET_NAME}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
        value={text}
        onFocus={() => onEvent({ type: 'focus', field: 'name' })}
        onChange={onChange}
        onKeyDown={onKeyDown}
        // Also when another window comes to the front: it finishes, as the task's name does (D-174).
        onBlur={() => onEvent({ type: 'finish' })}
      />
    </span>
  )
}

/** One of the four numbers, between its minus and its plus. */
function NumberRow({ number, onEvent }: { readonly number: PresetNumber; readonly onEvent: (event: PresetsEvent) => void }) {
  const { field, label, text, unit, less, more } = number
  return (
    <div className="presets-number">
      <span>{label}</span>
      <div className="presets-step">
        <StepButton sign="minus" name={less.name} atLimit={less.atLimit} onPress={() => onEvent({ type: 'step', field, by: -1 })} />
        {/* The label is as wide as the space between the two buttons, so a press beside the number, or on "min", goes to the field. */}
        <label className="presets-value tabular-nums">
          <NumberField
            className="presets-field"
            name={label}
            describedBy={LINE_ID}
            text={text}
            style={{ width: `calc(${Math.max(1, text.length)}ch + 10px)` }}
            onFocus={() => onEvent({ type: 'focus', field })}
            onText={(typed) => onEvent({ type: 'type', field, text: typed })}
            onStep={(by) => onEvent({ type: 'step', field, by })}
            onDone={(how) => onEvent({ type: how })}
            onLeave={() => onEvent({ type: 'finish' })}
          />
          <span aria-hidden="true">{unit}</span>
        </label>
        <StepButton sign="plus" name={more.name} atLimit={more.atLimit} onPress={() => onEvent({ type: 'step', field, by: 1 })} />
      </div>
    </div>
  )
}

interface StepButtonProps {
  readonly sign: 'minus' | 'plus'
  readonly name: string
  readonly atLimit: boolean
  readonly onPress: () => void
}

/**
 * Greyed at its limit, but still focusable, so focus isn't lost on the way
 * there. It keeps Space then (data-keeps-space): one press too many must not
 * start the session (D-177; shortcuts.ts).
 */
function StepButton({ sign, name, atLimit, onPress }: StepButtonProps) {
  return (
    <button type="button" className="presets-step-button" aria-label={name} aria-disabled={atLimit ? true : undefined} data-keeps-space="" onClick={onPress}>
      <StepIcon sign={sign} />
    </button>
  )
}
