/**
 * The presets in the pop-out (handoff 4.12, spec 6.5; D-157, D-189, D-195):
 * they slide out from under its card, with the same rows as the list on the
 * main window's card, and picking one uses it. That is all there is of them
 * there. Their pencils, New preset, their order and "Just this once" itself are
 * in the main window (presetList.ts).
 *
 * Pure functions, like notesPaper.ts, so these rules are tested here (D-69).
 *
 * Closing them changes nothing else, however they close, the pop-out itself
 * included: a new preset nobody touched is still there in the main window, and
 * so is what is being typed there. Closing the main window's list ends both, so
 * its step isn't used here. A pick does what a pick there does.
 */

import { type PresetsCommand, type PresetsContext, selectedAnnouncement } from './presetList.ts'
import { presetInUse } from './presets.ts'
import { presetChangeRefusal, type TimerState } from './timer.ts'

export type NamesEvent =
  /** A press on the preset's name, or E. */
  | { readonly type: 'toggle' }
  /** Esc, with nothing else to close first. */
  | { readonly type: 'close' }
  /** The notes slide out: the two are never open together. */
  | { readonly type: 'notes_opened' }
  | { readonly type: 'pick'; readonly presetId: string }

export interface NamesStep {
  readonly open: boolean
  /** The changes to run on the timer: only ever a pick. */
  readonly commands: readonly Extract<PresetsCommand, { readonly type: 'pick' }>[]
  /** Where keyboard focus goes: the main button, or the row of the preset in use. While they can't be read, that is what holds their one line. */
  readonly focus: 'primary' | 'row_in_use' | null
}

/** Are they out with the timer as it is now? Only before a focus session, so a start in either window closes them. */
export function currentNames(open: boolean, state: TimerState): boolean {
  return open && presetChangeRefusal(state) === null
}

const step = (open: boolean, commands: NamesStep['commands'] = [], focus: NamesStep['focus'] = null): NamesStep => ({ open, commands, focus })

/** What an event does to them. Focus goes into them and out again, so nothing else says that they opened or closed. */
export function namesStep(previous: boolean, event: NamesEvent, { state, unread }: PresetsContext): NamesStep {
  const open = currentNames(previous, state)
  switch (event.type) {
    case 'toggle':
      if (open) {
        return step(false, [], 'primary')
      }
      return presetChangeRefusal(state) !== null ? step(false) : step(true, [], 'row_in_use')
    case 'close':
      return open ? step(false, [], 'primary') : step(false)
    case 'notes_opened':
      return step(false)
    case 'pick': {
      const picked = presetInUse(state.presets, event.presetId)
      // The preset in use too: that ends a length for just this once (D-189).
      return !open || unread || picked === undefined ? step(open) : step(false, [{ type: 'pick', presetId: picked.id, announcement: selectedAnnouncement(picked) }], 'primary')
    }
  }
}
