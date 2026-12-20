import { describe, expect, it } from 'vitest'
import type { FocusOutcome } from '../timer/session.ts'
import { completion } from './completion.ts'

/** `completed` sessions that completed and `other` that didn't, alternating stopped early and auto-ended. */
function outcomes(completed: number, other: number): { outcome: FocusOutcome }[] {
  return [
    ...Array.from({ length: completed }, () => ({ outcome: 'completed' as const })),
    ...Array.from({ length: other }, (_, index) => ({ outcome: index % 2 === 0 ? ('stopped_early' as const) : ('auto_ended' as const) })),
  ]
}

describe('completion rate and counted sessions (spec 5, D-127)', () => {
  it('rounds down: 199 of 200 is 99, never 100', () => {
    expect(completion(outcomes(199, 1))).toEqual({ counted: 200, ratePercent: 99 })
  })

  it('is 100 only when every session completed', () => {
    expect(completion(outcomes(200, 0))).toEqual({ counted: 200, ratePercent: 100 })
    expect(completion(outcomes(1, 0))).toEqual({ counted: 1, ratePercent: 100 })
  })

  it.each([
    [2, 1, 66],
    [1, 2, 33],
    [1, 1, 50],
    [0, 3, 0],
    [1, 199, 0],
    [2, 198, 1],
    [7, 9, 43],
  ])('%i completed and %i not is %i percent', (completed, other, rate) => {
    expect(completion(outcomes(completed, other)).ratePercent).toBe(rate)
  })

  it('is none ("—") with no sessions, which count 0', () => {
    expect(completion([])).toEqual({ counted: 0, ratePercent: null })
  })

  it('counts stopped-early and auto-ended sessions as not completed', () => {
    expect(completion([{ outcome: 'stopped_early' }, { outcome: 'auto_ended' }, { outcome: 'completed' }, { outcome: 'completed' }])).toEqual({
      counted: 4,
      ratePercent: 50,
    })
  })
})
