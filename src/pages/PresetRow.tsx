import { PencilIcon, TickIcon } from '../components/icons.tsx'
import { changeName, PRESET_LIST_WORDS, type PresetRow as RowView } from '../timer/presetList.ts'
import './PresetRow.css'

export interface PresetRowProps {
  readonly row: RowView
  readonly onPick: () => void
  /** The pencil. Left out where presets are only picked. */
  readonly onChange?: () => void
}

/**
 * A preset in a list (handoff 4.3; D-195): a tick on the one in use, its name
 * and "4 × 25 min", and a pencil that changes it. Two buttons, so no listbox.
 * What the first one is called is what it shows. A name that is cut short has a
 * tooltip.
 */
export function PresetRow({ row, onPick, onChange }: PresetRowProps) {
  return (
    <div className="preset-row" data-preset={row.id} data-changes={onChange !== undefined}>
      <button type="button" className="preset-pick has-tooltip" aria-pressed={row.ticked} onClick={onPick}>
        <span className="preset-tick">{row.ticked && <TickIcon />}</span>
        <span className="preset-name" data-may-be-cut="">
          {row.name}
        </span>{' '}
        <span className="preset-sessions">{row.sessions}</span>
        <span className="tooltip preset-name-tooltip" aria-hidden="true">
          {row.name}
        </span>
      </button>
      {onChange !== undefined && (
        <button type="button" className="preset-change has-tooltip" aria-label={changeName(row)} onClick={onChange}>
          <PencilIcon />
          <span className="tooltip preset-change-tooltip" aria-hidden="true">
            {PRESET_LIST_WORDS.change}
          </span>
        </button>
      )}
    </div>
  )
}
