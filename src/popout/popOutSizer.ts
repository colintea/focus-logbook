/**
 * Resizes the pop-out's window (spec 6.5; D-121, D-189). The rules are in
 * popOutSize.ts; this part asks the browser, times the slide, tells a drag
 * from its own resizes, and hears the next click or key when the window still
 * has to shrink.
 *
 * Every size is absolute (resizeTo, with the frame), never an amount added to
 * the current one (resizeBy).
 */

import { isDragAfter, isOnlyMoved, type PaperHeights, SIZE_AT_REST, type SizeEvent, sizeStep, type SizeView, sizeView, type Sizing, type WindowSize, type WindowTarget } from '../timer/popOutSize.ts'
import { type FocusedElement, keyTargetOf } from '../timer/shortcuts.ts'

/** As long as the notes and the names take to slide out and in (PopOut.css). */
export const SLIDE_MS = 400

/** A frame or two more: the slide begins with the next frame, and the window shrinks once it is over. */
const AFTER_SLIDE_MS = 30

/** How long after a resize was asked for the browser may still be at it. A new size after that is a drag. */
export const RESIZE_SETTLE_MS = 1000

/**
 * How long after a resize event the size is looked at once more. At a drag's
 * last event Chrome may still give the outer size from the step before: the
 * new one follows a moment later, with no event of its own.
 */
const LOOK_AGAIN_MS = 100

/** The part of the pop-out's window its size needs. A Window fits. */
export interface SizedWindow extends WindowSize {
  /** Missing where the browser can't resize the window. */
  readonly resizeTo?: (width: number, height: number) => void
  readonly addEventListener: (type: 'resize' | 'click' | 'keydown', listener: (event: Event) => void, capture?: boolean) => void
  readonly removeEventListener: (type: 'resize' | 'click' | 'keydown', listener: (event: Event) => void, capture?: boolean) => void
  readonly setTimeout: (handler: () => void, timeout: number) => number
  readonly clearTimeout: (id: number) => void
}

export interface PopOutSizer {
  readonly getSnapshot: () => SizeView
  /** It follows the window from its first subscriber until its last one has gone. */
  readonly subscribe: (listener: () => void) => () => void
  /** The notes or the names are open now, drawn and measured. Call it in the click or key press that opened them. */
  readonly opened: (heights: PaperHeights) => void
  readonly closed: () => void
}

/**
 * A key that presses the button it is on: what it does comes with the click
 * it ends in, so the window waits for that one. Shrinking on the key itself
 * would use up the press, and what the click opens could no longer grow it.
 */
function endsInClick(event: Event): boolean {
  const { key, target } = event as KeyboardEvent
  return (key === ' ' || key === 'Enter') && keyTargetOf(target as FocusedElement | null) === 'space_control'
}

/** Sizes one pop-out window. `slideMs`: how long something slides now, 0 with reduced motion. */
export function popOutSizer(window: SizedWindow, slideMs: () => number): PopOutSizer {
  let sizing: Sizing = SIZE_AT_REST
  let view: SizeView = sizeView(sizing)
  const listeners = new Set<() => void>()
  let slide: number | undefined
  let settle: number | undefined
  /** Set from a resize event until the second look at the size it left. */
  let again: number | undefined
  /** The resizes the browser may still be at. With none of them, a new size can only be a drag. */
  let asked: readonly WindowTarget[] = []

  const sizeNow = (): WindowSize => ({ outerWidth: window.outerWidth, outerHeight: window.outerHeight, innerHeight: window.innerHeight })
  let last = sizeNow()

  function setSizing(next: Sizing): void {
    sizing = next
    const drawn = sizeView(next)
    if ((Object.keys(drawn) as (keyof SizeView)[]).some((key) => drawn[key] !== view[key])) {
      view = drawn
      for (const listener of listeners) {
        listener()
      }
    }
  }

  function take(event: SizeEvent): void {
    const result = sizeStep(sizing, event, sizeNow())
    setSizing(result.sizing)
    if (result.resize !== null) {
      resizeTo(result.resize)
    }
  }

  function endSettling(): void {
    window.clearTimeout(settle as number)
    asked = []
  }

  function resizeTo(target: WindowTarget): void {
    const earlier = asked
    asked = [...asked, target]
    try {
      if (typeof window.resizeTo !== 'function') {
        throw new Error("This browser can't resize the window.")
      }
      window.resizeTo(target.width, target.height)
    } catch {
      // No click or key press to do it with, as after Esc, or the browser never does: it shrinks at the next one, or scrolls.
      asked = earlier
      take({ type: 'refused' })
      return
    }
    window.clearTimeout(settle as number)
    settle = window.setTimeout(() => {
      lookAgain()
      endSettling()
      take({ type: 'settled' })
    }, RESIZE_SETTLE_MS)
  }

  function look(): void {
    const now = sizeNow()
    const before = last
    last = now
    if (now.outerWidth === before.outerWidth && now.outerHeight === before.outerHeight && now.innerHeight === before.innerHeight) {
      return
    }
    if (isDragAfter(asked, before, now)) {
      endSettling()
    }
    take({ type: 'resized', ours: asked.length > 0 })
  }

  /**
   * The browser is done with the last drag, or something is about to happen
   * here: what the size has become by now counts first. Long after the last
   * resize event, a pixel may only mean that the window has been moved.
   */
  function lookAgain(): void {
    const isDue = again !== undefined
    window.clearTimeout(again as number)
    again = undefined
    if (isDue || !isOnlyMoved(last, sizeNow())) {
      look()
    }
  }

  function onResize(): void {
    look()
    window.clearTimeout(again as number)
    again = window.setTimeout(lookAgain, LOOK_AGAIN_MS)
  }

  /** What opens, closes or shrinks the window: it starts from the size a drag has left. */
  function begin(event: SizeEvent): void {
    lookAgain()
    take(event)
  }

  /** Heard before anything in the page, and acted on after all of it: what the press opens comes first (S5). */
  function onPress(event: Event): void {
    if (sizing.phase === 'late' && !(event.type === 'keydown' && endsInClick(event))) {
      window.setTimeout(() => begin({ type: 'pressed' }), 0)
    }
  }

  /** What is out slides in, or another one takes its place: the window shrinks after that. */
  function startSlide(): void {
    window.clearTimeout(slide as number)
    const ms = slideMs()
    if (ms === 0) {
      begin({ type: 'slid' })
    } else {
      slide = window.setTimeout(() => begin({ type: 'slid' }), ms + AFTER_SLIDE_MS)
    }
  }

  function start(): void {
    last = sizeNow()
    window.addEventListener('resize', onResize)
    window.addEventListener('click', onPress, true)
    window.addEventListener('keydown', onPress, true)
  }

  function stop(): void {
    window.clearTimeout(slide as number)
    window.clearTimeout(again as number)
    again = undefined
    endSettling()
    window.removeEventListener('resize', onResize)
    window.removeEventListener('click', onPress, true)
    window.removeEventListener('keydown', onPress, true)
  }

  return {
    getSnapshot: () => view,
    subscribe: (listener) => {
      if (listeners.size === 0) {
        start()
      }
      listeners.add(listener)
      return () => {
        if (listeners.delete(listener) && listeners.size === 0) {
          stop()
        }
      }
    },
    opened: (heights) => {
      begin({ type: 'opened', ...heights })
      startSlide()
    },
    closed: () => {
      begin({ type: 'closed' })
      startSlide()
    },
  }
}
