/**
 * The presets' names in the pop-out (handoff 4.12, spec 6.5; D-157, D-189):
 * they slide out from under its card, and picking one uses it. That is all
 * there is of the presets there. Their numbers, New preset, Delete and "Just
 * this once" itself are in the main window (presetList.ts).
 *
 * Pure functions, like notesPaper.ts, so these rules are tested here (D-69).
 *
 * Closing the names changes nothing else, however they close, the pop-out
 * itself included: a new preset nobody touched is still there in the main
 * window, and so is what is being typed there. Closing the main window's list
 * ends both, so its step isn't used here. A pick does what a pick there does.
 */

import { PRESET_LIST_WORDS, type PresetsCommand, type PresetsContext, selectedAnnouncement } from './presetList.ts'
import { presetInUse, presetsInUse } from './presets.ts'
import { presetChangeRefusal, type TimerState } from './timer.ts'

export type NamesEvent =
  /** A press on the preset's name, or E. */
  | { readonly type: 'toggle'; readonly by: 'press' | 'key' }
  /** Esc, with nothing else to close first. */
  | { readonly type: 'close' }
  /** The notes slide out: the two are never open together. */
  | { readonly type: 'notes_opened' }
  | { readonly type: 'pick'; readonly presetId: string }

export interface NamesStep {
  readonly open: boolean
  /** The changes to run on the timer: only ever a pick, and what is read out. */
  readonly commands: readonly Extract<PresetsCommand, { readonly type: 'pick' | 'say' }>[]
  /** Where keyboard focus goes: the main button, the preset's name on the card, or that only if focus was in the names. */
  readonly focus: 'primary' | 'preset_name' | 'preset_name_from_names' | null
}

/** Are the names out with the timer as it is now? Only before a focus session, so a start in either window closes them. */
export function currentNames(open: boolean, state: TimerState): boolean {
  return open && presetChangeRefusal(state) === null
}

const step = (open: boolean, commands: NamesStep['commands'] = [], focus: NamesStep['focus'] = null): NamesStep => ({ open, commands, focus })

/** What an event does to the names. What is read out is as in the main window (presetList.ts). */
export function namesStep(previous: boolean, event: NamesEvent, { state, unread }: PresetsContext): NamesStep {
  const open = currentNames(previous, state)
  switch (event.type) {
    case 'toggle': {
      const byKey = event.by === 'key'
      if (open) {
        return step(false, byKey ? [{ type: 'say', text: PRESET_LIST_WORDS.closed }] : [], 'preset_name_from_names')
      }
      if (presetChangeRefusal(state) !== null) {
        return step(false)
      }
      const said = [...(byKey ? [PRESET_LIST_WORDS.opened] : []), ...(unread ? [PRESET_LIST_WORDS.unread] : [])].join('. ')
      return step(true, said === '' ? [] : [{ type: 'say', text: said }])
    }
    case 'close':
      return open ? step(false, [], 'preset_name') : step(false)
    case 'notes_opened':
      return step(false)
    case 'pick': {
      const picked = presetInUse(state.presets, event.presetId)
      // The preset in use too: that ends a length for just this once (D-189).
      return !open || unread || picked === undefined ? step(open) : step(false, [{ type: 'pick', presetId: picked.id, announcement: selectedAnnouncement(picked) }], 'primary')
    }
  }
}

export interface PopOutName {
  readonly id: string
  readonly name: string
  /** It is highlighted: the one in use, unless a length is set for just this once. */
  readonly chosen: boolean
}

/** The names, in their order, or null while the presets can't be read: then one line takes their place (P6). */
export function namesView({ state, unread }: PresetsContext): readonly PopOutName[] | null {
  return unread ? null : presetsInUse(state.presets).map(({ id, name }) => ({ id, name, chosen: id === state.presetId && state.justOnce !== true }))
}
