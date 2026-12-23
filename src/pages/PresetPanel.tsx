import { type ChangeEvent, type KeyboardEvent, type Ref, useState } from 'react'
import { PresetChevronIcon, StepIcon } from '../components/icons.tsx'
import { cutName, NAME_MAX_CHARACTERS } from '../timer/names.ts'
import { NEW_PRESET_NAME } from '../timer/presets.ts'
import { PANEL_WORDS, type PanelEvent, type PanelNumber, type PanelView, type PresetButtonView } from '../timer/presetPanel.ts'
import { nameKey } from '../timer/taskName.ts'
import { NumberField } from './NumberField.tsx'
import './PresetPanel.css'

/** The panel's id, for the aria-controls of the preset's name on the card. */
const PANEL_ID = 'presets'
/** The line under the strip: a number's limits while you are in its field, which it so describes. */
const LINE_ID = 'presets-line'
const TOOLTIP_ID = 'card-preset-tooltip'

export interface PresetButtonProps {
  readonly ref: Ref<HTMLButtonElement>
  readonly view: PresetButtonView
  /** The presets are open under the card. */
  readonly open: boolean
  /** Before a session. Once one starts it fades out, keeps its room and can't be reached (handoff 4.2). */
  readonly shown: boolean
  readonly onPress: () => void
}

/**
 * The preset's name on the card, beside the tag (handoff 4.2, 4.3; D-150). It
 * looks 28 px tall and takes a press 44 px tall: the button is 44 px, and only
 * the face in it shows.
 *
 * Like the panel and the clock it carries data-preset-control: all of them
 * can go while they have keyboard focus, when a session starts in the pop-out
 * (TimerPage).
 */
export function PresetButton({ ref, view, open, shown, onPress }: PresetButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      className="card-preset has-tooltip"
      data-shown={shown}
      inert={!shown}
      aria-label={view.name}
      aria-expanded={open}
      aria-controls={PANEL_ID}
      aria-describedby={open ? undefined : TOOLTIP_ID}
      data-timer-control=""
      data-preset-control=""
      onClick={onPress}
    >
      <span className="card-preset-face">
        {/* Its own element, so a name wider than the card can break inside (D-109). */}
        <span className="card-preset-text">{view.text}</span>
        <PresetChevronIcon className="card-preset-chevron" />
      </span>
      {!open && (
        <span id={TOOLTIP_ID} className="tooltip tooltip-inside" aria-hidden="true">
          {view.tooltip}
        </span>
      )}
    </button>
  )
}

export interface PresetPanelProps {
  readonly open: boolean
  /** What it shows, or null while the presets can't be read: then it is one line (D-177). */
  readonly view: PanelView | null
  /** The cursor is in the name of the preset in use. */
  readonly naming: boolean
  /** The field that is that name. */
  readonly nameField: Ref<HTMLInputElement>
  readonly onEvent: (event: PanelEvent) => void
}

/**
 * The presets, on the paper that slides out from under the card (handoff 4.3;
 * D-150, D-177): their names, the four numbers of the one in use, one round
 * to scale, and Delete. Display only (D-69): what it shows, what each press
 * and key does and where focus goes all come from presetPanel.ts.
 *
 * It is in the page while it is closed too, so it can slide back in; closed,
 * nothing in it can be focused or read out (inert).
 */
export function PresetPanel({ open, view, naming, nameField, onEvent }: PresetPanelProps) {
  return (
    <div id={PANEL_ID} className="presets" data-open={open} data-timer-control="" data-preset-control="">
      <div className="presets-roll" inert={!open}>
        <div className="presets-content">
          {view === null ? (
            <p className="presets-unread">{PANEL_WORDS.unread}</p>
          ) : (
            <div className="presets-inside">
              <div className="presets-names" role="group" aria-label={PANEL_WORDS.names}>
                {view.names.map(({ id, name, inUse }) =>
                  inUse ? (
                    <NameField key={id} ref={nameField} text={view.nameText} naming={naming} onEvent={onEvent} />
                  ) : (
                    <NameButton key={id} name={name} onPick={() => onEvent({ type: 'pick', presetId: id })} />
                  ),
                )}
                {view.canAdd && (
                  <button type="button" className="presets-name presets-add has-tooltip" aria-label={PANEL_WORDS.add} onClick={() => onEvent({ type: 'add' })}>
                    <StepIcon sign="plus" />
                    <span className="tooltip tooltip-inside" aria-hidden="true">
                      {PANEL_WORDS.add}
                    </span>
                  </button>
                )}
              </div>
              <div className="presets-numbers">
                {view.numbers.map((number) => (
                  <NumberCell key={number.field} number={number} onEvent={onEvent} />
                ))}
              </div>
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
                  <button type="button" className="presets-delete" onClick={() => onEvent({ type: 'delete' })}>
                    {PANEL_WORDS.delete}
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** A preset that isn't in use: a press picks it. Its tooltip is the whole name, only when it is cut short in the row (D-177). */
function NameButton({ name, onPick }: { readonly name: string; readonly onPick: () => void }) {
  const [cut, setCut] = useState(false)
  // Looked at when the tooltip would show, and not before: the font may still be loading when the panel is drawn.
  function look({ currentTarget }: { readonly currentTarget: HTMLButtonElement }): void {
    const text = currentTarget.querySelector('.presets-cut')
    setCut(text !== null && text.scrollWidth > text.clientWidth)
  }
  return (
    <button type="button" className="presets-name has-tooltip" aria-pressed="false" onPointerEnter={look} onFocus={look} onClick={onPick}>
      <span className="presets-cut">{name}</span>
      {cut && (
        <span className="tooltip tooltip-inside" aria-hidden="true">
          {name}
        </span>
      )}
    </button>
  )
}

interface NameFieldProps {
  readonly ref: Ref<HTMLInputElement>
  readonly text: string
  readonly naming: boolean
  readonly onEvent: (event: PanelEvent) => void
}

/**
 * The preset in use: its name is a field, as wide as its text. The field lies
 * over a hidden copy of the text (data-text, PresetPanel.css), which gives the
 * name its width.
 */
function NameField({ ref, text, naming, onEvent }: NameFieldProps) {
  function onChange({ target }: ChangeEvent<HTMLInputElement>): void {
    const kept = cutName(target.value, NAME_MAX_CHARACTERS)
    if (kept !== target.value) {
      // Cut at the limit: put it in the field here, so the cursor keeps its place.
      const caret = Math.min(target.selectionStart ?? kept.length, kept.length)
      target.value = kept
      target.setSelectionRange(caret, caret)
    }
    onEvent({ type: 'type', field: 'name', text: kept })
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const meant = nameKey({ key: event.key, isComposing: event.nativeEvent.isComposing })
    if (meant !== null) {
      // Focus moves to the main button: without this the browser would let the same Enter press it.
      event.preventDefault()
      event.stopPropagation()
      onEvent({ type: meant })
    }
  }

  return (
    <span className="presets-name-in-use has-tooltip">
      <span className="presets-name presets-name-field" data-text={text === '' ? NEW_PRESET_NAME : text}>
        <input
          ref={ref}
          type="text"
          size={1}
          aria-label={PANEL_WORDS.nameField}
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
      {!naming && (
        <span className="tooltip tooltip-inside" aria-hidden="true">
          {PANEL_WORDS.nameTooltip}
        </span>
      )}
    </span>
  )
}

/** One of the four numbers, between its minus and its plus. */
function NumberCell({ number, onEvent }: { readonly number: PanelNumber; readonly onEvent: (event: PanelEvent) => void }) {
  const { field, label, text, unit, less, more } = number
  return (
    <div>
      <span className="presets-label">{label}</span>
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
