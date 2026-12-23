import { describe, expect, it } from 'vitest'
import type { TimerPagePhase } from '../storage/sessionLog.ts'
import type { TabRole } from '../tabs/tabCoordinator.ts'
import { type CardMessage, cardMessage, spokenCardMessage } from './cardMessage.ts'

// The message in the card's place (handoff 4.15; D-163): slice R4's check C1,
// and what C3 reads out. The page is in src/App.test.tsx.

describe('the message on the card (C1)', () => {
  it.each<[string, TimerPagePhase, TabRole, CardMessage]>([
    [
      'another tab has the timer',
      'elsewhere',
      'waiting',
      { title: 'Wellspent is open in another tab', detail: 'The timer is in that tab.', button: { action: 'use_here', word: 'Use here' } },
    ],
    [
      'this tab hands it over',
      'elsewhere',
      'handing_over',
      { title: 'Wellspent is open in another tab', detail: 'The timer is in that tab.', button: { action: 'use_here', word: 'Use here' } },
    ],
    [
      'Use here was pressed',
      'elsewhere',
      'asking',
      { title: 'Wellspent is open in another tab', detail: 'The timer is in that tab.', button: { action: 'moving', word: 'Moving it here' } },
    ],
    ['no answer', 'elsewhere', 'no_answer', { title: "The other tab isn't answering", detail: 'Close it to use the timer here.', button: null }],
    [
      'out of date',
      'out_of_date',
      'out_of_date',
      { title: 'Wellspent was updated in another tab', detail: 'Reload this tab to use the timer here.', button: { action: 'reload', word: 'Reload tab' } },
    ],
    [
      'waiting for an older tab',
      'upgrading',
      'waiting',
      { title: 'Close other Wellspent tabs to finish updating', detail: "This one carries on by itself once they're closed.", button: null },
    ],
  ])('%s', (_when, phase, role, message) => {
    expect(cardMessage(phase, role)).toEqual(message)
  })

  it('there is none with the card, or before the timer has been read', () => {
    expect(cardMessage('ready', 'in_charge')).toBeNull()
    expect(cardMessage('ready', 'uncoordinated')).toBeNull()
    expect(cardMessage('loading', 'starting')).toBeNull()
  })

  it('is read out whole, and again when Use here is pressed (C3)', () => {
    const spoken = (phase: TimerPagePhase, role: TabRole): string => {
      const message = cardMessage(phase, role)
      return message === null ? '' : spokenCardMessage(message)
    }
    expect(spoken('elsewhere', 'waiting')).toBe('Wellspent is open in another tab. The timer is in that tab.')
    expect(spoken('elsewhere', 'asking')).toBe('Wellspent is open in another tab. The timer is in that tab. Moving it here.')
    expect(spoken('elsewhere', 'no_answer')).toBe("The other tab isn't answering. Close it to use the timer here.")
  })
})
