/**
 * What you do with the two switches in Settings (spec 6.7, 6.10; handoff 4.8,
 * 4.11; D-185, D-187): turn one on or off.
 *
 * Plain TypeScript with a subscribe/getSnapshot pair, over the session log,
 * like tagEdits.ts. It belongs to the app and not to the page, so a save that
 * fails after you have left Settings still says so: that goes in `news`, which
 * the message at the bottom follows.
 *
 * The old pop-out's Chime doesn't come through here. It has a message of its
 * own (popOut.ts), until slice R11.
 */

import type { SettingName } from '../timer/settings.ts'
import type { SessionLog } from './sessionLog.ts'

/** What the message at the bottom says about a setting: it couldn't be saved. */
export interface SettingNews {
  /** One more with each, so each is shown and read out, the second in a row too. */
  readonly count: number
}

export interface SettingEditsSnapshot {
  /** What a switch is being saved with, while its save is under way: it shows that. */
  readonly saving: { readonly [Name in SettingName]?: boolean }
  /** The latest message, or null until the first. */
  readonly news: SettingNews | null
}

export interface SettingEdits {
  readonly getSnapshot: () => SettingEditsSnapshot
  readonly subscribe: (listener: () => void) => () => void
  /**
   * A press on a switch: the other value is saved at once. Settles when that
   * is over. If it couldn't be saved, the switch goes back and a message says
   * so. Does nothing while that switch is being saved, or while the settings
   * can't be read.
   */
  readonly toggle: (name: SettingName) => Promise<void>
}

export function createSettingEdits(log: Pick<SessionLog, 'getSnapshot' | 'changeSetting'>): SettingEdits {
  let snapshot: SettingEditsSnapshot = { saving: {}, news: null }
  const listeners = new Set<() => void>()

  function update(next: SettingEditsSnapshot): void {
    snapshot = next
    for (const listener of listeners) {
      listener()
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    toggle: async (name) => {
      const { settings } = log.getSnapshot()
      if (settings === null || snapshot.saving[name] !== undefined) {
        return
      }
      const value = !settings[name]
      update({ ...snapshot, saving: { ...snapshot.saving, [name]: value } })
      const result = await log.changeSetting(name, value)
      const { [name]: _saved, ...saving } = snapshot.saving
      // Saved, the session log has the value by now. Not saved, it still has the old one.
      update({ saving, news: result.type === 'failed' ? { count: (snapshot.news?.count ?? 0) + 1 } : snapshot.news })
    },
  }
}
