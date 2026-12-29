/**
 * Dragging a preset to another place in its list (handoff 4.3; D-151, D-177,
 * D-195).
 *
 * Not a component: it follows the pointer on the rows and changes only their
 * inline styles and two data attributes, which React doesn't set. While a row
 * is held, no element moves in the page: the others change places with CSS
 * `order`. A browser stops sending a pointer or a touch to an element that is
 * taken out, and moving one takes it out. The rows really move once, when the
 * held one is let go: `onDrop` saves the order and React draws it.
 *
 * With a mouse a press becomes a drag after 5 px. A finger has to hold first,
 * because moving it scrolls the list.
 */

import { flushSync } from 'react-dom'
import { ASIDE_MS, between, distance, DRAG_FROM, edgeScroll, HOLD_MS, HOLD_STILL, LANDING_MS, moved, placeAt, type Point, REST, SCROLL_EVERY_MS } from '../timer/namePlaces.ts'

export interface DragHandlers {
  /** The row of this preset was let go at a place, counted from 0. It can be its own. */
  readonly onDrop: (presetId: string, toIndex: number) => void
  /** Nothing moved after all: Esc, or the browser took the pointer. */
  readonly onPutBack: (presetId: string) => void
}

export interface NameDragging {
  /** The rows change by something else, or go: puts a held one back at once. Returns the preset of that row, if there was one. */
  readonly interrupt: () => string | null
  readonly stop: () => void
}

/** A press on a row that can still become a drag. */
interface Press {
  readonly pointerId: number
  readonly row: HTMLElement
  readonly touch: boolean
  readonly from: Point
  /** Until the finger has held long enough. */
  readonly timer: number | undefined
  last: Point
}

interface Held {
  readonly row: HTMLElement
  readonly pointerId: number
  /** The rows as they are now. */
  order: readonly HTMLElement[]
  /** How far under the row's top the pointer holds it. */
  readonly grab: number
  pointer: number
  /** How far it is drawn from its place in the list. */
  offset: number
  /** Where its middle was when rows last changed places. */
  swappedAt: number | null
  /** Scrolls the list at its edges. */
  readonly scrolling: number
}

const presetOf = (row: HTMLElement): string => row.dataset.preset ?? ''

/** Slides a row from where it was drawn, `by` px away, to its place now. element.animate() doesn't know about reduced motion (O6). */
export function slideRow(row: HTMLElement, by: number, duration: number, onEnd?: () => void): Animation | null {
  if (by === 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    onEnd?.()
    return null
  }
  const easing = getComputedStyle(row).getPropertyValue('--ease').trim() || 'ease-out'
  const animation = row.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration, easing })
  // Also when it is cut off by the next one.
  animation.addEventListener('finish', () => onEnd?.())
  animation.addEventListener('cancel', () => onEnd?.())
  return animation
}

/** Follows drags on `list`, which scrolls and whose children marked data-preset are the rows. */
export function dragNames(list: HTMLElement, { onDrop, onPutBack }: DragHandlers): NameDragging {
  let press: Press | null = null
  let held: Held | null = null
  // The click that ends a drag, put back or not, must not pick a preset or open one.
  let swallowClick = false
  const slides = new Map<HTMLElement, Animation>()

  const rows = (): HTMLElement[] => [...list.children].filter((child) => child instanceof HTMLElement && child.dataset.preset !== undefined) as HTMLElement[]
  /** Where a row is drawn in the window. */
  const topOf = (row: HTMLElement): number => row.getBoundingClientRect().top

  function slide(row: HTMLElement, from: number, duration: number, onEnd?: () => void): void {
    const animation = slideRow(row, from - topOf(row), duration, onEnd)
    if (animation !== null) {
      slides.set(row, animation)
    }
  }

  /** Gives everything but the held row its place by `change`, and slides it there. */
  function rearrange(change: () => void): void {
    const others = rows().filter((row) => row !== held?.row)
    const drawn = others.map(topOf)
    for (const other of others) {
      slides.get(other)?.cancel()
      slides.delete(other)
    }
    change()
    others.forEach((other, index) => slide(other, drawn[index], ASIDE_MS))
  }

  function setOrder(order: readonly HTMLElement[]): void {
    order.forEach((row, index) => {
      row.style.order = String(index)
    })
  }

  function clearOrder(): void {
    for (const row of rows()) {
      row.style.removeProperty('order')
    }
  }

  /** Draws the held row under the pointer, up and down only, inside the list. Returns where its middle is, from the top of the first row. */
  function follow(now: Held): number {
    const box = list.getBoundingClientRect()
    const { top, height } = now.row.getBoundingClientRect()
    const drawn = between(box.top, now.pointer - now.grab, box.bottom - height)
    now.offset = drawn - (top - now.offset)
    now.row.style.transform = `translateY(${now.offset}px)`
    return drawn - box.top + list.scrollTop + height / 2
  }

  /** The held row follows, and changes places with another once it is halfway over it. */
  function moveOn(now: Held): void {
    const middle = follow(now)
    if (now.swappedAt !== null && Math.abs(middle - now.swappedAt) < REST) {
      return
    }
    const from = now.order.indexOf(now.row)
    const to = placeAt(middle, now.row.getBoundingClientRect().height, now.order.length)
    if (to === from) {
      return
    }
    now.order = moved(now.order, from, to)
    now.swappedAt = middle
    rearrange(() => setOrder(now.order))
    follow(now)
  }

  function lift({ row, pointerId, from, last }: Press): void {
    forgetPress()
    slides.get(row)?.cancel()
    slides.delete(row)
    held = {
      row,
      pointerId,
      order: rows(),
      grab: from.y - topOf(row),
      pointer: last.y,
      offset: 0,
      swappedAt: null,
      scrolling: window.setInterval(scrollAtEdge, SCROLL_EVERY_MS),
    }
    swallowClick = true
    list.dataset.dragging = ''
    row.dataset.held = ''
    // So it still hears of a pointer let go outside the window.
    list.setPointerCapture(pointerId)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('mousemove', prevent, true)
    moveOn(held)
  }

  /** Ends a drag: `settle` gives the rows their places, and the held one slides to its own. */
  function letGo({ row }: Held, settle: () => void): void {
    const drawn = topOf(row)
    settle()
    row.style.removeProperty('transform')
    delete list.dataset.dragging
    // Above the others until it has landed.
    slide(row, drawn, LANDING_MS, () => {
      if (held?.row !== row) {
        delete row.dataset.held
      }
    })
  }

  function stopHolding(now: Held): void {
    held = null
    window.clearInterval(now.scrolling)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('mousemove', prevent, true)
  }

  function drop(now: Held): void {
    letGo(now, () => {
      stopHolding(now)
      // Drawn at once, so the rows have their new places before `order` goes: nothing jumps.
      flushSync(() => onDrop(presetOf(now.row), now.order.indexOf(now.row)))
      clearOrder()
    })
  }

  function putBack(now: Held): void {
    letGo(now, () => {
      rearrange(clearOrder)
      stopHolding(now)
    })
    onPutBack(presetOf(now.row))
  }

  function forgetPress(): void {
    if (press !== null) {
      window.clearTimeout(press.timer)
      press = null
    }
  }

  // --- What the browser tells ---

  function onPointerDown(event: PointerEvent): void {
    if (!event.isPrimary) {
      return
    }
    forgetPress()
    swallowClick = false
    if (held !== null) {
      // The browser never said that it was let go.
      putBack(held)
    }
    const all = rows()
    const row = all.find((item) => event.target instanceof Node && item.contains(event.target))
    if (row === undefined || all.length < 2 || event.button !== 0) {
      return
    }
    const touch = event.pointerType !== 'mouse'
    const from: Point = { x: event.clientX, y: event.clientY }
    const timer = touch ? window.setTimeout(() => press !== null && lift(press), HOLD_MS) : undefined
    press = { pointerId: event.pointerId, row, touch, from, timer, last: from }
  }

  function onPointerMove(event: PointerEvent): void {
    const pointer: Point = { x: event.clientX, y: event.clientY }
    if (held?.pointerId === event.pointerId) {
      held.pointer = pointer.y
      moveOn(held)
    } else if (press?.pointerId === event.pointerId) {
      press.last = pointer
      const far = distance(pointer, press.from)
      if (press.touch ? far > HOLD_STILL : event.buttons === 0) {
        forgetPress()
      } else if (!press.touch && far >= DRAG_FROM) {
        lift(press)
      }
    }
  }

  function onPointerUp(event: PointerEvent): void {
    if (press?.pointerId === event.pointerId) {
      forgetPress()
    }
    if (held?.pointerId === event.pointerId) {
      drop(held)
    }
    // The click comes right after this, if there is one.
    window.setTimeout(() => {
      swallowClick = false
    })
  }

  function onPointerCancel(event: PointerEvent): void {
    if (press?.pointerId === event.pointerId) {
      forgetPress()
    }
    if (held?.pointerId === event.pointerId) {
      putBack(held)
    }
  }

  /** While a row is held no key does anything else: focus can be on its button, and Space or Enter would pick it. */
  function onKeyDown(event: KeyboardEvent): void {
    if (held === null || event.ctrlKey || event.metaKey) {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.key === 'Escape') {
      // This Esc is the drag's alone: the list stays open.
      putBack(held)
    }
  }

  function onScroll(): void {
    if (held !== null) {
      moveOn(held)
    }
  }

  function scrollAtEdge(): void {
    if (held === null) {
      return
    }
    const before = list.scrollTop
    list.scrollTop += edgeScroll(held.pointer, list.getBoundingClientRect())
    if (list.scrollTop !== before) {
      moveOn(held)
    }
  }

  function onClick(event: MouseEvent): void {
    // A click from the keyboard (detail 0) is never a drag's.
    if (swallowClick && event.detail !== 0) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  /** While a row is held, moving the finger must not scroll the list. */
  function onTouchMove(event: TouchEvent): void {
    if (held !== null && event.cancelable) {
      event.preventDefault()
    }
  }

  function onTouchEnd(event: TouchEvent): void {
    if (swallowClick && event.cancelable) {
      event.preventDefault()
    }
  }

  function onContextMenu(event: MouseEvent): void {
    if (held !== null || press?.touch === true) {
      // Holding a finger down asks for the menu, which would take the finger away.
      event.preventDefault()
    } else {
      forgetPress()
    }
  }

  function prevent(event: Event): void {
    event.preventDefault()
  }

  const listening = new AbortController()
  const { signal } = listening
  list.addEventListener('pointerdown', onPointerDown, { signal })
  window.addEventListener('pointermove', onPointerMove, { signal })
  window.addEventListener('pointerup', onPointerUp, { signal })
  window.addEventListener('pointercancel', onPointerCancel, { signal })
  window.addEventListener('click', onClick, { signal, capture: true })
  // Not passive, or it couldn't stop the scrolling. It has to be here before the finger comes down.
  list.addEventListener('touchmove', onTouchMove, { signal, passive: false })
  list.addEventListener('touchend', onTouchEnd, { signal, passive: false })
  list.addEventListener('contextmenu', onContextMenu, { signal })
  // A selected name would be dragged as text.
  list.addEventListener('dragstart', prevent, { signal })

  function interrupt(): string | null {
    forgetPress()
    const now = held
    if (now === null) {
      return null
    }
    stopHolding(now)
    clearOrder()
    now.row.style.removeProperty('transform')
    delete now.row.dataset.held
    delete list.dataset.dragging
    return presetOf(now.row)
  }

  return {
    interrupt,
    stop() {
      interrupt()
      listening.abort()
    },
  }
}
