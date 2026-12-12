import { type Ref, useImperativeHandle, useRef } from 'react'
import { PencilIcon } from '../components/icons.tsx'
import { PopoverDialog } from '../components/PopoverDialog.tsx'
import {
  PRESET_FIELD_LABELS,
  PRESET_FIELD_UNITS,
  PRESET_LENGTH_FIELDS,
  PRESET_SCREEN_WORDS,
  type PresetEditor,
  type PresetEditorView,
  type PresetEvent,
  type PresetFocus,
  type PresetRowView,
  presetRangeText,
} from '../timer/presetScreen.ts'
import type { PresetDraftField } from '../timer/presets.ts'
import './PresetRow.css'

/** The preset editor's id, for the pencil's and + Preset's aria-controls. */
export const PRESET_EDITOR_ID = 'preset-editor'

/** What the Timer page asks of the row: to move keyboard focus to one of its controls (D-99). */
export interface PresetRowHandle {
  readonly focus: (target: Exclude<PresetFocus, 'primary'>) => void
}

export interface PresetRowProps {
  readonly ref: Ref<PresetRowHandle>
  readonly row: PresetRowView
  /** The editor, or null when it is closed. */
  readonly editor: PresetEditor | null
  /** Its title, Delete preset and the delete question, while it is open. */
  readonly editorView: PresetEditorView | null
  readonly onEvent: (event: PresetEvent) => void
}

const fieldId = (field: PresetDraftField): string => `preset-field-${field}`
const hintId = (field: PresetDraftField): string => `preset-hint-${field}`

/**
 * The preset chips above the timer and the preset editor (spec 6.1; D-90,
 * D-92, D-96 to D-99). Display only (D-69): what the chips say, when they
 * are greyed out, what the editor holds and where focus goes all come from
 * presetScreen.ts; this component renders them and reports each press.
 *
 * A greyed-out control stays focusable (aria-disabled, not disabled), with a
 * tooltip that says why; a press on it is reported like any other, and the
 * logic ignores it. Each chip keeps its own element when the selection
 * changes, so a chip never swaps its focus to another preset.
 *
 * The row carries data-timer-control: focus on a chip, the pencil or
 * + Preset counts as on the timer's controls, so after a timer step it
 * moves to Start/Pause (D-77, D-99).
 */
export function PresetRow({ ref, row, editor, editorView, onEvent }: PresetRowProps) {
  const fields = useRef<Partial<Record<PresetDraftField, HTMLInputElement | null>>>({})
  const pencil = useRef<HTMLButtonElement>(null)
  const addPreset = useRef<HTMLButtonElement>(null)
  const deletePreset = useRef<HTMLButtonElement>(null)
  const keep = useRef<HTMLButtonElement>(null)

  useImperativeHandle(ref, () => ({
    focus: (target) => {
      if (target === 'pencil') {
        pencil.current?.focus()
      } else if (target === 'add_preset') {
        addPreset.current?.focus()
      } else if (target === 'delete_preset') {
        deletePreset.current?.focus()
      } else if (target === 'keep') {
        keep.current?.focus()
      } else {
        // A field: its text selected, so typing replaces it.
        fields.current[target]?.focus()
        fields.current[target]?.select()
      }
    },
  }))

  const { greyed, addGreyed } = row
  const editingExisting = editor !== null && editor.editing !== null
  const editingNew = editor !== null && editor.editing === null

  return (
    <>
      <div className="preset-row" role="group" aria-label={PRESET_SCREEN_WORDS.group} data-timer-control="">
        {row.chips.map((chip) => (
          // Keyed by preset, and the chip button always first, so a chip keeps its element when the selection changes.
          <div key={chip.id} className="preset-chip" data-selected={chip.selected} data-greyed={greyed !== null}>
            <button
              type="button"
              className="preset-chip-button has-tooltip"
              aria-label={chip.name}
              aria-pressed={chip.selected}
              aria-disabled={greyed !== null ? true : undefined}
              aria-describedby={greyed !== null ? `preset-chip-tooltip-${chip.id}` : undefined}
              onClick={() => onEvent({ type: 'chip', presetId: chip.id })}
            >
              {chip.label}
              {greyed !== null && (
                <span id={`preset-chip-tooltip-${chip.id}`} className="tooltip" aria-hidden="true">
                  {greyed}
                </span>
              )}
            </button>
            {chip.selected && (
              <button
                ref={pencil}
                type="button"
                className="preset-pencil has-tooltip"
                aria-label={chip.editName}
                aria-disabled={greyed !== null ? true : undefined}
                aria-describedby={greyed !== null ? 'preset-pencil-tooltip' : undefined}
                aria-haspopup="dialog"
                aria-expanded={editingExisting}
                aria-controls={editingExisting ? PRESET_EDITOR_ID : undefined}
                onClick={() => onEvent({ type: 'open_edit' })}
              >
                <PencilIcon />
                <span id="preset-pencil-tooltip" className="tooltip" aria-hidden="true">
                  {greyed ?? PRESET_SCREEN_WORDS.editTooltip}
                </span>
              </button>
            )}
          </div>
        ))}
        <button
          ref={addPreset}
          type="button"
          className="preset-add has-tooltip"
          data-greyed={addGreyed !== null}
          aria-label={PRESET_SCREEN_WORDS.addPresetName}
          aria-disabled={addGreyed !== null ? true : undefined}
          aria-describedby={addGreyed !== null ? 'preset-add-tooltip' : undefined}
          aria-haspopup="dialog"
          aria-expanded={editingNew}
          aria-controls={editingNew ? PRESET_EDITOR_ID : undefined}
          onClick={() => onEvent({ type: 'open_new' })}
        >
          {/* Named "New preset" (D-97): the "+" isn't read out. */}
          <span aria-hidden="true">{PRESET_SCREEN_WORDS.addPresetSign}</span> {PRESET_SCREEN_WORDS.addPreset}
          {addGreyed !== null && (
            <span id="preset-add-tooltip" className="tooltip" aria-hidden="true">
              {addGreyed}
            </span>
          )}
        </button>
      </div>

      {editor !== null && editorView !== null && (
        <PopoverDialog
          id={PRESET_EDITOR_ID}
          label={editorView.title}
          className="preset-editor"
          variant="wide"
          okLabel={PRESET_SCREEN_WORDS.save}
          cancelLabel={PRESET_SCREEN_WORDS.cancel}
          onOk={() => onEvent({ type: 'save' })}
          onCancel={() => onEvent({ type: 'cancel' })}
          onEscape={() => onEvent({ type: 'escape' })}
          onDismiss={() => onEvent({ type: 'dismiss' })}
          actionsStart={
            editorView.canDelete ? (
              <button
                ref={deletePreset}
                type="button"
                className="preset-delete"
                onClick={() => onEvent({ type: 'ask_delete' })}
              >
                {PRESET_SCREEN_WORDS.deletePreset}
              </button>
            ) : null
          }
          question={
            editorView.question !== null
              ? {
                  text: editorView.question,
                  // Keep first and focused, so a stray Enter or Space is safe (D-92).
                  answers: (
                    <>
                      <button
                        ref={keep}
                        type="button"
                        className="popover-button popover-ok"
                        onClick={() => onEvent({ type: 'keep' })}
                      >
                        {PRESET_SCREEN_WORDS.keep}
                      </button>
                      <button
                        type="button"
                        className="popover-button popover-cancel"
                        onClick={() => onEvent({ type: 'confirm_delete' })}
                      >
                        {PRESET_SCREEN_WORDS.delete}
                      </button>
                    </>
                  ),
                }
              : null
          }
        >
          <div className="preset-field">
            <label htmlFor={fieldId('name')} className="preset-label">
              {PRESET_FIELD_LABELS.name}
            </label>
            <input
              ref={(element) => {
                fields.current.name = element
              }}
              id={fieldId('name')}
              className="preset-input preset-name"
              type="text"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="done"
              value={editor.form.name}
              aria-invalid={editor.errors.name !== undefined}
              aria-describedby={editor.errors.name !== undefined ? hintId('name') : undefined}
              onChange={(event) => onEvent({ type: 'field', field: 'name', text: event.target.value })}
            />
            {/* The name has no range: its line shows only to say what's wrong. */}
            {editor.errors.name !== undefined && (
              <p id={hintId('name')} className="preset-hint" data-error="true">
                {editor.errors.name}
              </p>
            )}
          </div>
          <div className="preset-lengths">
            {PRESET_LENGTH_FIELDS.map((field) => {
              const error = editor.errors[field]
              return (
                <div key={field} className="preset-field">
                  <label htmlFor={fieldId(field)} className="preset-label">
                    {PRESET_FIELD_LABELS[field]}
                  </label>
                  <div className="preset-length">
                    <input
                      ref={(element) => {
                        fields.current[field] = element
                      }}
                      id={fieldId(field)}
                      className="preset-input preset-number tabular-nums"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      spellCheck={false}
                      enterKeyHint="done"
                      value={editor.form[field]}
                      aria-invalid={error !== undefined}
                      aria-describedby={hintId(field)}
                      onChange={(event) => onEvent({ type: 'field', field, text: event.target.value })}
                    />
                    {/* Screen readers get the unit from the range line, the field's description. */}
                    <span className="preset-unit" aria-hidden="true">
                      {PRESET_FIELD_UNITS[field]}
                    </span>
                  </div>
                  {/* The allowed range, which becomes the field's message when its value can't be saved (D-98). */}
                  <p id={hintId(field)} className="preset-hint" data-error={error !== undefined}>
                    {error ?? presetRangeText(field)}
                  </p>
                </div>
              )
            })}
          </div>
          {/* What's wrong after Save, read out at once. Empty otherwise, so typing again isn't announced. */}
          <p className="visually-hidden" role="alert">
            {editor.alert}
          </p>
        </PopoverDialog>
      )}
    </>
  )
}
