/**
 * What the pop-out's preset switcher shows (D-121): each preset's label, and
 * why the presets can't change. The pop-out keeps its old look until slice
 * R11. The presets under the card have their own rules (presetPanel.ts).
 */

import { type Preset, presetsInUse } from './presets.ts'
import { presetChangeRefusal, type TimerState } from './timer.ts'

/** A preset's label: "Pomodoro · 25 / 5". */
export function chipLabel(preset: Preset): string {
  return `${preset.name} · ${preset.focusMinutes} / ${preset.shortBreakMinutes}`
}

export interface PresetChip {
  readonly id: string
  /** "Pomodoro · 25 / 5". */
  readonly label: string
  readonly selected: boolean
}

export interface PresetRowView {
  /** One per preset in use, in their order (D-151). */
  readonly chips: readonly PresetChip[]
  /** Why the presets can't change (D-90, D-150), in the words the switcher shows, or null while they can: before a focus session. */
  readonly greyed: string | null
}

/** The presets for the timer as it is now. */
export function presetRow(state: TimerState): PresetRowView {
  return {
    chips: presetsInUse(state.presets).map((preset) => ({ id: preset.id, label: chipLabel(preset), selected: preset.id === state.presetId })),
    greyed: presetChangeRefusal(state),
  }
}
