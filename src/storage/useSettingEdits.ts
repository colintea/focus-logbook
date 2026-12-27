import { useContext } from 'react'
import type { SessionLog } from './sessionLog.ts'
import { createSettingEdits, type SettingEdits } from './settingEdits.ts'
import { SessionLogContext } from './useSessionLog.ts'

/** One for each session log, and so one for the app: a save goes on, and can fail, after you have left Settings. */
const edits = new WeakMap<SessionLog, SettingEdits>()

/** What is done with the switches in Settings (settingEdits.ts). The message at the bottom listens to it itself. */
export function useSettingEdits(): SettingEdits {
  const log = useContext(SessionLogContext)
  if (log === null) {
    throw new Error('useSettingEdits must be used inside SessionLogProvider.')
  }
  const known = edits.get(log) ?? createSettingEdits(log)
  edits.set(log, known)
  return known
}
