import { useMemo } from 'react'
import { timerPagePhase } from '../storage/sessionLog.ts'
import { useSessionLog } from '../storage/useSessionLog.ts'
import { useTimer } from '../timer/useTimer.ts'
import type { CardForRows } from './openRow.ts'

/** The card as the finished rows see it, on every page (D-172). The same object until one of these changes, so not a new one each second. */
export function useCardForRows(): CardForRows {
  const { state, view, loaded } = useTimer().snapshot
  const hasTimer = timerPagePhase(useSessionLog(), loaded) === 'ready'
  const { taskName } = state
  const { mode, status } = view
  return useMemo(() => ({ hasTimer, taskName, view: { mode, status } }), [hasTimer, taskName, mode, status])
}
