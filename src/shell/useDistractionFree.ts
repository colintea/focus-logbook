import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLocation } from 'react-router'
import { focusIsLost, focusPageTitle } from '../components/focus.ts'
import type { TimerPagePhase } from '../storage/sessionLog.ts'
import { focusComingBack, focusGoingIn, hasDistractionFree, spokenSwitch, stillOn, type SwitchedBy, type TurnedOnIn } from './distractionFree.ts'
import { type Before, beforeStep, moveIn, moveOut } from './flight.ts'
import type { ShownPage } from './pages.ts'
import { type SaidHere, useSaidHere } from './useSaidHere.ts'

export interface DistractionFree {
  readonly on: boolean
  /** In or out, whichever it isn't. */
  readonly onSwitch: (by: SwitchedBy) => void
  /** A press on the icon starts: what has focus by now is what had it before the press. */
  readonly onPressStart: () => void
  readonly said: Pick<SaidHere, 'text' | 'count'>
}

export interface DistractionFreeParts {
  readonly page: ShownPage['kind']
  readonly phase: TimerPagePhase
  readonly main: RefObject<HTMLElement | null>
  readonly icon: RefObject<HTMLButtonElement | null>
}

/**
 * What of the card can have focus. The card is drawn anew when you come back
 * (TimerScreen), so what had it before is found again as the same part.
 */
const CARD_PARTS = ['.card-name', '.card-clock-button', '.card-notes', '.card-secondary', '.card-primary', '.card-preset', '.card-tag', '.timer > .notes textarea']

const partOf = (element: Element | null): string | null => CARD_PARTS.find((part) => element?.matches(part)) ?? null

/** Puts focus there, and says whether it took it: not if it is gone, hidden or out of reach. */
function takesFocus(element: HTMLElement | null | undefined): boolean {
  element?.focus({ preventScroll: true })
  return element !== null && element !== undefined && document.activeElement === element
}

/** What a step remembers from before it, for once it shows. */
interface Step {
  readonly by: SwitchedBy
  readonly before: Before | null
}

/**
 * Distraction-free for the shell (distractionFree.ts has its rules; D-188):
 * goes in and out, and carries focus, the page's scroll position and the
 * movement across. The page itself stays where it is, behind it (bare.css).
 */
export function useDistractionFree({ page, phase, main, icon }: DistractionFreeParts): DistractionFree {
  const { key: visit } = useLocation()
  const [turnedOnIn, setTurnedOnIn] = useState<TurnedOnIn>(null)
  const now = stillOn(turnedOnIn, visit, phase)
  if (now !== turnedOnIn) {
    setTurnedOnIn(now) // Worked out while rendering, so another page or another tab's timer never shows it.
  }
  const on = now !== null
  const said = useSaidHere(on)

  const step = useRef<Step | null>(null)
  const beforePress = useRef<Element | null>(null)
  // The page as it was left.
  const left = useRef<{ readonly had: Element | null; readonly part: string | null; readonly scrollY: number; readonly visit: string } | null>(null)

  function onSwitch(by: SwitchedBy): void {
    if (!on && !hasDistractionFree(phase)) {
      return
    }
    const { activeElement } = document
    if (!on) {
      const had = by === 'pointer' ? beforePress.current : activeElement
      left.current = { had, part: partOf(had), scrollY: window.scrollY, visit }
    }
    // Safari doesn't give a button focus when it is pressed, so the field you were in may still have it: leaving it saves what you typed.
    if (activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement) {
      activeElement.blur()
    }
    step.current = { by, before: beforeStep(!on, page === 'today') }
    // At once: the key or the press isn't over, and the next one belongs to what shows then.
    flushSync(() => setTurnedOnIn(on ? null : visit))
    const words = spokenSwitch(!on, by)
    if (words !== null) {
      said.say(words)
    } else if (!on && page === 'today') {
      said.sayLastAgain()
    }
  }

  function goneIn({ by, before }: Step): void {
    window.scrollTo(0, 0)
    // Not a question of whether focus is lost: the browser lets go of what is behind only a moment later.
    if (focusGoingIn(by) === 'section') {
      takesFocus(main.current?.querySelector<HTMLElement>('.bare'))
    } else {
      takesFocus(icon.current)
    }
    moveIn(before, page === 'today')
  }

  function comeBack(last: Step | null): void {
    const was = left.current
    left.current = null
    if (was === null || was.visit !== visit) {
      // On another page, which starts at its top. Its title has focus by now, unless something on it asked for it.
      if (focusIsLost()) {
        focusPageTitle()
      }
      moveOut(last?.before ?? beforeStep(false, false), false)
      return
    }
    window.scrollTo(0, was.scrollY)
    const same = was.had?.isConnected === true ? was.had : was.part === null ? null : (main.current?.querySelector(was.part) ?? null)
    const by = last?.by ?? 'ended'
    if (focusComingBack(by, page, false) === 'icon') {
      takesFocus(icon.current)
    } else {
      const isBack = same instanceof HTMLElement && same !== document.body && takesFocus(same)
      const to = focusComingBack(by, page, isBack)
      if (to !== 'had' && (to === 'title' || !takesFocus(main.current?.querySelector<HTMLElement>('[data-timer-primary]')))) {
        focusPageTitle()
      }
    }
    moveOut(last?.before ?? beforeStep(false, false), page === 'today')
  }

  // Before the first paint. The page has its place and its height back by now, or the timer its own.
  const wasOn = useRef(false)
  useLayoutEffect(() => {
    if (on === wasOn.current) {
      return
    }
    wasOn.current = on
    const last = step.current
    step.current = null
    if (on && last !== null) {
      goneIn(last)
    } else if (!on) {
      comeBack(last)
    }
  })

  return {
    on,
    onSwitch,
    onPressStart: () => {
      beforePress.current = document.activeElement
    },
    said,
  }
}
