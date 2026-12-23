/**
 * Dragging a preset's name to another place (handoff 4.3; D-151, D-177).
 *
 * Not a component: it follows the pointer on the names' row and changes only
 * their inline styles and two data attributes, which React doesn't set. While
 * a name is held, no element moves in the page: the others change places with
 * CSS `order`. A browser stops sending a pointer or a touch to an element that
 * is taken out, and moving one takes it out. The names really move once, when
 * the held one is let go: `onDrop` saves the order and React draws it.
 *
 * With a mouse a press becomes a drag after 5 px. A finger has to hold first,
 * because moving it scrolls the page.
 */

import { flushSync } from 'react-dom'
import { ASIDE_MS, between, type Box, distance, DRAG_FROM, HOLD_MS, HOLD_STILL, LANDING_MS, moved, placeAt, type Point, REST } from '../timer/namePlaces.ts'

export interface DragHandlers {
  /** The name at `from` was let go at `to`, both counted from 0. They can be the same. */
  readonly onDrop: (from: number, to: number) => void
  /** Nothing moved after all: Esc, or the browser took the pointer. */
  readonly onPutBack: () => void
}

export interface NameDragging {
  /** The names change by something else, or go: puts a held one back at once. Returns whether there was one. */
  readonly interrupt: () => boolean
  readonly stop: () => void
}

/** A press on a name that can still become a drag. */
interface Press {
  readonly pointerId: number
  readonly name: HTMLElement
  readonly touch: boolean
  readonly from: Point
  /** Until the finger has held long enough. */
  readonly timer: number | undefined
  last: Point
}

interface Held {
  readonly name: HTMLElement
  readonly pointerId: number
  /** The names as they were, and as they are now. */
  readonly before: readonly HTMLElement[]
  order: readonly HTMLElement[]
  /** Where in the name the pointer holds it. */
  readonly grab: Point
  pointer: Point
  /** How far it is drawn from its place in the row. */
  offset: Point
  /** Where the pointer was when names last changed places. */
  swappedAt: Point | null
}

const AT_HOME: Point = { x: 0, y: 0 }

/** Follows drags on `row`, whose children marked data-preset-name are the names. */
export function dragNames(row: HTMLElement, { onDrop, onPutBack }: DragHandlers): NameDragging {
  let press: Press | null = null
  let held: Held | null = null
  // The click that ends a drag, put back or not, must not pick a preset or put the cursor in a name.
  let swallowClick = false
  const slides = new Map<HTMLElement, Animation>()

  const children = (): HTMLElement[] => [...row.children].filter((child) => child instanceof HTMLElement)
  const names = (): HTMLElement[] => children().filter((child) => child.dataset.presetName !== undefined)

  /** Where an element is drawn on the page, whatever is scrolled. */
  function boxOf(element: HTMLElement): Box {
    const { left, top, width, height } = element.getBoundingClientRect()
    return { left: left + window.scrollX, top: top + window.scrollY, width, height }
  }

  /** Slides an element from where it was drawn to its place now. element.animate() doesn't know about reduced motion (G10). */
  function slide(element: HTMLElement, from: Box, duration: number, onEnd?: () => void): void {
    const to = boxOf(element)
    const [x, y] = [from.left - to.left, from.top - to.top]
    if ((x === 0 && y === 0) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onEnd?.()
      return
    }
    const easing = getComputedStyle(row).getPropertyValue('--ease').trim() || 'ease-out'
    const animation = element.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { duration, easing })
    slides.set(element, animation)
    // Also when it is cut off by the next one.
    animation.addEventListener('finish', () => onEnd?.())
    animation.addEventListener('cancel', () => onEnd?.())
  }

  /** Gives everything but the held name its place by `change`, and slides it there. */
  function rearrange(change: () => void): void {
    const others = children().filter((child) => child !== held?.name)
    const drawn = others.map(boxOf)
    for (const other of others) {
      slides.get(other)?.cancel()
      slides.delete(other)
    }
    change()
    others.forEach((other, index) => slide(other, drawn[index], ASIDE_MS))
  }

  function setOrder(order: readonly HTMLElement[]): void {
    order.forEach((name, index) => {
      name.style.order = String(index)
    })
    for (const child of children()) {
      if (!order.includes(child)) {
        // The plus stays last.
        child.style.order = String(order.length)
      }
    }
  }

  function clearOrder(): void {
    for (const child of children()) {
      child.style.removeProperty('order')
    }
  }

  /** Draws the held name under the pointer, inside the window: past its edge the page would scroll sideways. */
  function follow(now: Held): void {
    const { left, top, width, height } = now.name.getBoundingClientRect()
    const { clientWidth, clientHeight } = document.documentElement
    now.offset = {
      x: between(0, now.pointer.x - now.grab.x, clientWidth - width) - (left - now.offset.x),
      y: between(0, now.pointer.y - now.grab.y, clientHeight - height) - (top - now.offset.y),
    }
    now.name.style.transform = `translate(${now.offset.x}px, ${now.offset.y}px)`
  }

  /** The held name's place for where the pointer is, if it is time for another one. */
  function changePlaces(now: Held): void {
    if (now.swappedAt !== null && distance(now.pointer, now.swappedAt) < REST) {
      return
    }
    // Places in the row, without what is still sliding: offsetLeft and its kind know nothing of transforms.
    const place = ({ offsetLeft, offsetTop, offsetWidth, offsetHeight }: HTMLElement): Box => ({ left: offsetLeft, top: offsetTop, width: offsetWidth, height: offsetHeight })
    const rowPlace = place(row)
    const { left, top } = row.getBoundingClientRect()
    const pointer: Point = { x: now.pointer.x - left + rowPlace.left, y: now.pointer.y - top + rowPlace.top }
    const from = now.order.indexOf(now.name)
    const others = now.order.filter((name) => name !== now.name)
    const to = placeAt(pointer, others.map(place), rowPlace)
    if (to === from) {
      return
    }
    now.order = moved(now.order, from, to)
    now.swappedAt = now.pointer
    rearrange(() => setOrder(now.order))
    follow(now)
  }

  function lift({ name, pointerId, from, last }: Press): void {
    forgetPress()
    const focused = document.activeElement
    if (focused instanceof HTMLElement && name.contains(focused)) {
      // The press may have put focus in it. The cursor would stay there, and Space would press the name instead of
      // starting the session. Focus goes to the main button when the name is let go (F1).
      focused.blur()
    }
    slides.get(name)?.cancel()
    slides.delete(name)
    const { left, top } = name.getBoundingClientRect()
    const before = names()
    held = { name, pointerId, before, order: before, grab: { x: from.x - left, y: from.y - top }, pointer: last, offset: AT_HOME, swappedAt: null }
    swallowClick = true
    row.dataset.dragging = ''
    name.dataset.held = ''
    // So it still hears of a pointer let go outside the window.
    row.setPointerCapture(pointerId)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('mousemove', prevent, true)
    follow(held)
    changePlaces(held)
  }

  /** Ends a drag: `settle` gives the names their places, and the held one slides to its own. */
  function letGo({ name }: Held, settle: () => void): void {
    const drawn = boxOf(name)
    settle()
    name.style.removeProperty('transform')
    delete row.dataset.dragging
    // Above the others until it has landed.
    slide(name, drawn, LANDING_MS, () => {
      if (held?.name !== name) {
        delete name.dataset.held
      }
    })
  }

  function stopHolding(): void {
    held = null
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('mousemove', prevent, true)
  }

  function drop(now: Held): void {
    letGo(now, () => {
      stopHolding()
      // Drawn at once, so the names have their new places before `order` goes: nothing jumps.
      flushSync(() => onDrop(now.before.indexOf(now.name), now.order.indexOf(now.name)))
      clearOrder()
    })
  }

  function putBack(now: Held): void {
    letGo(now, () => {
      rearrange(clearOrder)
      stopHolding()
    })
    onPutBack()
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
    const touch = event.pointerType !== 'mouse'
    const target = event.target instanceof Element ? event.target : null
    const name = names().find((item) => item.contains(target))
    // A finger in the field you're typing in is the field's own (PresetPanel.css): it moves the cursor, and holding selects.
    if (name === undefined || names().length < 2 || event.button !== 0 || (touch && target instanceof HTMLInputElement)) {
      return
    }
    const from: Point = { x: event.clientX, y: event.clientY }
    const timer = touch ? window.setTimeout(() => press !== null && lift(press), HOLD_MS) : undefined
    press = { pointerId: event.pointerId, name, touch, from, timer, last: from }
  }

  function onPointerMove(event: PointerEvent): void {
    const pointer: Point = { x: event.clientX, y: event.clientY }
    if (held?.pointerId === event.pointerId) {
      held.pointer = pointer
      follow(held)
      changePlaces(held)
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

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && held !== null) {
      // This Esc is the drag's alone: the panel stays open.
      event.preventDefault()
      event.stopImmediatePropagation()
      putBack(held)
    }
  }

  function onScroll(): void {
    if (held !== null) {
      follow(held)
      changePlaces(held)
    }
  }

  function onClick(event: MouseEvent): void {
    // A click from the keyboard (detail 0) is never a drag's.
    if (swallowClick && event.detail !== 0) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  /** While a name is held, moving the finger must not scroll the page. */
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
  row.addEventListener('pointerdown', onPointerDown, { signal })
  window.addEventListener('pointermove', onPointerMove, { signal })
  window.addEventListener('pointerup', onPointerUp, { signal })
  window.addEventListener('pointercancel', onPointerCancel, { signal })
  window.addEventListener('click', onClick, { signal, capture: true })
  // Not passive, or it couldn't stop the scrolling. It has to be here before the finger comes down.
  row.addEventListener('touchmove', onTouchMove, { signal, passive: false })
  row.addEventListener('touchend', onTouchEnd, { signal, passive: false })
  row.addEventListener('contextmenu', onContextMenu, { signal })
  // A selected name would be dragged as text.
  row.addEventListener('dragstart', prevent, { signal })

  function interrupt(): boolean {
    forgetPress()
    const now = held
    if (now === null) {
      return false
    }
    stopHolding()
    clearOrder()
    now.name.style.removeProperty('transform')
    delete now.name.dataset.held
    delete row.dataset.dragging
    return true
  }

  return {
    interrupt,
    stop() {
      interrupt()
      listening.abort()
    },
  }
}
