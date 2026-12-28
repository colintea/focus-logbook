/**
 * Who is changing a timer right now (D-189, D-190): the timer on the card or
 * in distraction-free, the one in the pop-out, or a key on another page. Each
 * layout of the timer hears of every change as it is made, and moves keyboard
 * focus only for its own and for what the timer does by itself: a press in one
 * window never moves focus in the other.
 */

import { runScreenCommand, type ScreenEvent, screenStep } from './timerScreen.ts'
import type { TimerStore } from './timerStore.ts'

type Actor = object

const acting = new WeakMap<Pick<TimerStore, 'getSnapshot'>, Actor>()

/** Runs a change that a press or a key made, for `actor`. One inside another, a field finished by a start, say, is still part of the first. */
export function actAs(store: Pick<TimerStore, 'getSnapshot'>, actor: Actor, change: () => void): void {
  const outer = acting.get(store)
  acting.set(store, actor)
  try {
    change()
  } finally {
    if (outer === undefined) {
      acting.delete(store)
    } else {
      acting.set(store, outer)
    }
  }
}

/** Whose change it is that the store is telling of, or undefined: the timer's own, a run that ended by itself, say. */
export function actorNow(store: Pick<TimerStore, 'getSnapshot'>): Actor | undefined {
  return acting.get(store)
}

/**
 * What Space or S on another page does to the timer (keyElsewhere), for
 * `keys`: nothing there or in the pop-out moves focus for it. As on the card
 * it catches up with the clock first, so a Stop that comes a moment after the
 * end stops nothing; that end is the timer's own.
 */
export function actElsewhere(store: TimerStore, keys: Actor, event: ScreenEvent): void {
  store.tick()
  const { command } = screenStep(event, store.getSnapshot().view)
  actAs(store, keys, () => runScreenCommand(store, command))
}
