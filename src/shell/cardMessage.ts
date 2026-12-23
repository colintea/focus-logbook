/**
 * The message that takes the card's place on Today in a tab that doesn't run
 * the timer (spec 3.2; handoff 4.15; D-81, D-88, D-95, D-163): what it says
 * and its button. A pure function, tested here; the page renders it (D-69).
 */

import type { TimerPagePhase } from '../storage/sessionLog.ts'
import { TAB_WORDS, type TabRole } from '../tabs/tabCoordinator.ts'

export type CardMessageAction =
  /** Asks the other tab for the timer. */
  | 'use_here'
  /** The same button once pressed: it says "Moving it here", and pressing it again does nothing. */
  | 'moving'
  | 'reload'

export interface CardMessage {
  readonly title: string
  readonly detail: string
  readonly button: { readonly action: CardMessageAction; readonly word: string } | null
}

/** The message for a phase, or null while the card, or nothing yet, shows. */
export function cardMessage(phase: TimerPagePhase, role: TabRole): CardMessage | null {
  switch (phase) {
    case 'upgrading':
      return { title: TAB_WORDS.upgrading, detail: TAB_WORDS.carriesOn, button: null }
    case 'out_of_date':
      return { title: TAB_WORDS.outOfDate, detail: TAB_WORDS.reloadHere, button: { action: 'reload', word: TAB_WORDS.reloadTab } }
    case 'elsewhere':
      if (role === 'no_answer') {
        return { title: TAB_WORDS.noAnswer, detail: TAB_WORDS.closeIt, button: null }
      }
      return {
        title: TAB_WORDS.elsewhere,
        detail: TAB_WORDS.timerThere,
        button: role === 'asking' ? { action: 'moving', word: TAB_WORDS.moving } : { action: 'use_here', word: TAB_WORDS.useHere },
      }
    case 'loading':
    case 'ready':
      return null
  }
}

/** The message as it is read out, in one go: when it appears, and when it changes. */
export function spokenCardMessage({ title, detail, button }: CardMessage): string {
  return button?.action === 'moving' ? `${title}. ${detail} ${button.word}.` : `${title}. ${detail}`
}
