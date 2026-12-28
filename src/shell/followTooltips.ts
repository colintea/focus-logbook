/**
 * The browser side of the tooltips (tooltips.ts has their rules; D-180): one
 * set of listeners for all of them in a window, the main one or the pop-out,
 * which marks the button whose tooltip shows. global.css does the rest.
 *
 * A button has a tooltip when it has the class has-tooltip and, in it, an
 * element with the class tooltip. If the tooltip is the whole of a name that
 * may be cut short, the name's element is marked data-may-be-cut, and there is
 * a tooltip only while it is.
 *
 * In the tag list focus stays in the field, and the keys move a highlight over
 * its rows (aria-activedescendant). It says so with HIGHLIGHT_MOVED, sent from
 * the highlighted row, or from the field when there is none: then the row's
 * tooltip shows as if it had focus (D-186).
 *
 * Not a component, like dragNames.ts: the mark is an attribute React doesn't
 * set. The window hears everything first (capture), so nothing on the page can
 * keep an event from it, and it keeps none from the page, all but a press on a
 * tooltip.
 */

import { canHover } from '../components/canHover.ts'
import { elementOf } from '../components/elementOf.ts'
import { swallowNextClick } from '../components/swallowNextClick.ts'
import { NO_TOOLTIPS, type TooltipEvent, type Tooltips, tooltipShown, tooltipStep, tooltipWait } from './tooltips.ts'

/** The event that says which row of a list has the highlight now, by where it comes from. */
export const HIGHLIGHT_MOVED = 'highlightmoved'

/** On the button whose tooltip shows. */
const SHOWN = 'data-tooltip-shown'

/** The button with a tooltip that this is, or is in. */
function buttonAt(target: EventTarget | null): Element | null {
  const button = elementOf(target)?.closest('.has-tooltip') ?? null
  // Looked at when the mouse or focus comes, and not before: the font may still be loading when the name is drawn.
  const name = button?.querySelector('[data-may-be-cut]') ?? null
  return name !== null && name.scrollWidth <= name.clientWidth ? null : button
}

function isOnTooltip(target: EventTarget | null): boolean {
  return (elementOf(target)?.closest('.tooltip') ?? null) !== null
}

/**
 * Shows and hides the tooltips in the window `own`, until the function it
 * returns is called. `clock` only goes forward, in ms. `place` puts the one
 * that shows in its place, where CSS alone can't (the pop-out), and again
 * whenever the window has another size or something in it scrolls.
 */
export function followTooltips(clock: () => number, own: Window = window, place?: (button: Element) => void): () => void {
  let state: Tooltips<Element> = NO_TOOLTIPS
  let shown: Element | null = null
  let timeout: number | undefined

  function draw(): void {
    own.clearTimeout(timeout)
    const at = clock()
    const next = tooltipShown(state, at)
    if (next !== shown) {
      shown?.removeAttribute(SHOWN)
      next?.setAttribute(SHOWN, '')
      shown = next
      onMoved()
    }
    // The browser may wake up a moment early: then this waits out the rest.
    const wait = tooltipWait(state, at)
    if (wait !== null) {
      timeout = own.setTimeout(draw, wait)
    }
  }

  function onMoved(): void {
    if (shown !== null) {
      place?.(shown)
    }
  }

  function step(event: TooltipEvent<Element>): void {
    const next = tooltipStep(state, event)
    if (next !== state) {
      state = next
      draw()
    }
  }

  function press(target: EventTarget | null): void {
    const button = buttonAt(target)
    if (button !== null) {
      step({ type: 'press', on: button })
    }
  }

  function onPointerOver(event: PointerEvent): void {
    // While something holds the pointer (a preset's name being dragged), the browser says it is on that, wherever it is.
    const isHeld = elementOf(event.target)?.hasPointerCapture(event.pointerId) === true
    if (canHover(event, own) && !isHeld) {
      step({ type: 'point', on: buttonAt(event.target), at: clock() })
    }
  }

  function onPointerOut(event: PointerEvent): void {
    // Out of the window. Anywhere else in it, pointerover says where to.
    if (canHover(event, own) && event.relatedTarget === null) {
      step({ type: 'point', on: null, at: clock() })
    }
  }

  function onPointerDown(event: PointerEvent): void {
    step({ type: 'input', finger: event.pointerType === 'touch' })
    press(event.target)
    if (isOnTooltip(event.target)) {
      // The tooltip is in its button, but may lie over another one. A press on it hides it and presses neither.
      event.stopPropagation()
      swallowNextClick(own)
    }
  }

  function onMouseDown(event: MouseEvent): void {
    if (isOnTooltip(event.target)) {
      // The other half of that press: it doesn't move focus.
      event.preventDefault()
    }
  }

  // Also what a press with a key ends in.
  function onClick(event: MouseEvent): void {
    press(event.target)
  }

  function onKeyDown(event: KeyboardEvent): void {
    step({ type: 'input', finger: false })
    if (event.key === 'Escape') {
      step({ type: 'escape', at: clock() })
    }
  }

  function onFocusIn({ target }: FocusEvent): void {
    step({ type: 'focus', on: buttonAt(target), visible: elementOf(target)?.matches(':focus-visible') === true })
  }

  function onFocusOut({ target }: FocusEvent): void {
    // Still the page's active element when another window comes to the front.
    step(target === own.document.activeElement ? { type: 'window_left' } : { type: 'focus', on: null, visible: false })
  }

  function onHighlight({ target }: Event): void {
    step({ type: 'focus', on: buttonAt(target), visible: true })
  }

  const listening = new AbortController()
  const options = { signal: listening.signal, capture: true }
  own.addEventListener('pointerover', onPointerOver, options)
  own.addEventListener('pointerout', onPointerOut, options)
  own.addEventListener('pointerdown', onPointerDown, options)
  own.addEventListener('mousedown', onMouseDown, options)
  own.addEventListener('click', onClick, options)
  own.addEventListener('keydown', onKeyDown, options)
  own.addEventListener('focusin', onFocusIn, options)
  own.addEventListener('focusout', onFocusOut, options)
  own.addEventListener(HIGHLIGHT_MOVED, onHighlight, options)
  if (place !== undefined) {
    own.addEventListener('resize', onMoved, options)
    own.addEventListener('scroll', onMoved, options)
  }

  return () => {
    listening.abort()
    own.clearTimeout(timeout)
    shown?.removeAttribute(SHOWN)
  }
}
