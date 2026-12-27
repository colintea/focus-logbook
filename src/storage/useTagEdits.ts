import { useContext } from 'react'
import type { SessionLog } from './sessionLog.ts'
import { createTagEdits, type TagEdits } from './tagEdits.ts'
import { SessionLogContext } from './useSessionLog.ts'

/** One for each session log, and so one for the app: a tag deleted on its page comes back from any other. */
const edits = new WeakMap<SessionLog, TagEdits>()

/** What is done with tags in the sidebar and on a tag's page (tagEdits.ts). The message at the bottom listens to it itself. */
export function useTagEdits(): TagEdits {
  const log = useContext(SessionLogContext)
  if (log === null) {
    throw new Error('useTagEdits must be used inside SessionLogProvider.')
  }
  const known = edits.get(log) ?? createTagEdits(log)
  edits.set(log, known)
  return known
}
