/**
 * How everything moves into distraction-free and out of it (handoff 3.4, spec
 * 6.11; D-188). All of it runs over what is already in its place, so it can be
 * cut short at any moment: the next step starts from what shows by then. With
 * reduced motion none of it runs.
 *
 * What the card and distraction-free both have is marked data-flies with its
 * name, all but the note, which is known by its paper. It flies from its old place and size to the new one, and is never
 * see-through on the way: only what is around it fades.
 *
 * Not React's: these are the browser's own animations, like the scroll in
 * scrolling.ts.
 */

import { reducedMotion } from '../pages/scrolling.ts'

const FLIES_MS = 560
const EASE = 'cubic-bezier(0.3, 0.75, 0.2, 1)' // --ease (tokens.css)
/** What is only on Today goes, and what is there again comes. */
const GOES_MS = 200
const COMES_MS = 500
/** What is only on the card comes once the card is almost there. */
const ON_CARD: KeyframeAnimationOptions = { duration: 340, delay: 200, easing: 'ease', fill: 'backwards' }
const SIDEBAR_GOES_MS = 300
const SIDEBAR_COMES_MS = 450

/** Around the parts that fly, on Today. The last three are on the card. */
const AROUND_CARD = '.timer > .page-header, .timer > .trouble, .timer-line, .finished, .presets'
const ONLY_ON_CARD = '.card-choices, .card-next, .card-sessions-label, .card-secondary'

/** Where a part is in the window, by what you see of it: a name's letters and not its whole field, say. */
interface Spot {
  readonly element: HTMLElement
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  /** Where that starts in the element. */
  readonly inX: number
  readonly inY: number
}
type Spots = ReadonlyMap<string, Spot>

const NOTE = '.notes'
const nameOf = (element: HTMLElement): string => element.dataset.flies ?? 'note'

const px = (value: string): number => Number.parseFloat(value) || 0

/** How wide the text of a field is. */
function textWidth(field: HTMLInputElement, style: CSSStyleDeclaration): number {
  const pen = document.createElement('canvas').getContext('2d')
  if (pen === null) {
    return Infinity
  }
  const text = field.value === '' ? field.placeholder : field.value
  pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  return pen.measureText(text).width + px(style.letterSpacing) * text.length
}

function spotOf(element: HTMLElement): Spot | null {
  const box = element.getBoundingClientRect()
  if (box.width === 0) {
    return null
  }
  const scale = box.width / element.offsetWidth // Not 1 while it still flies.
  const style = getComputedStyle(element)
  const note = element.matches(NOTE) ? element.querySelector('textarea') : null
  if (note !== null) {
    if (element.dataset.shows !== 'open') {
      return null
    }
    // The first letter of the note: it only moves, since its lines can break elsewhere.
    const field = note.getBoundingClientRect()
    const inside = getComputedStyle(note)
    return { element, x: field.left + px(inside.paddingLeft), y: field.top + px(inside.paddingTop), width: 0, height: 0, inX: 0, inY: 0 }
  }
  const isField = element instanceof HTMLInputElement
  // The field of a name can reach past it for a finger; a clock you can press has room around it.
  const hasRoom = isField || element.dataset.flies === 'clock'
  const [top, bottom, left] = hasRoom ? [px(style.paddingTop), px(style.paddingBottom), px(style.paddingLeft)] : [0, 0, 0]
  const inner = element.offsetWidth - 2 * left
  const width = isField ? Math.min(inner, textWidth(element, style)) : inner
  const inX = left + (style.textAlign === 'center' ? (inner - width) / 2 : 0)
  return { element, x: box.left + inX * scale, y: box.top + top * scale, width: width * scale, height: box.height - (top + bottom) * scale, inX, inY: top }
}

/** The page as it goes, over the timer that takes its place. It isn't part of the app: nothing in it can be reached or read. */
const GONE = 'data-goes'

function spots(): Spots {
  const found = new Map<string, Spot>()
  for (const element of document.querySelectorAll<HTMLElement>(`.app :is([data-flies], ${NOTE})`)) {
    const spot = element.closest(`[${GONE}]`) === null ? spotOf(element) : null
    if (spot !== null) {
      found.set(nameOf(element), spot)
    }
  }
  return found
}

/** Keeps its height and its width apart: a box, whose corners matter less than its edges. The others are text, and keep their shape. */
const STRETCHES = new Set(['primary', 'bar'])

function fly(was: Spots): void {
  const app = document.querySelector<HTMLElement>('.app')
  if (app !== null) {
    clipSides(app)
  }
  for (const [name, now] of spots()) {
    const from = was.get(name)
    if (from === undefined) {
      continue
    }
    const wide = now.width === 0 ? 1 : from.width / now.width
    const high = STRETCHES.has(name) ? from.height / now.height : wide
    const transformOrigin = `${now.inX}px ${now.inY}px`
    now.element.animate(
      [
        { transformOrigin, transform: `translate(${from.x - now.x}px, ${from.y - now.y}px) scale(${wide}, ${high})` },
        { transformOrigin, transform: 'none' },
      ],
      { duration: FLIES_MS, easing: EASE },
    )
  }
}

/** From nothing to whatever it is by itself, which can be less than 1 while the page is quiet. The offset is needed: one keyframe alone is the end. */
function fadeIn(elements: Iterable<Element>, timing: KeyframeAnimationOptions): void {
  for (const element of elements) {
    element.animate([{ opacity: 0, offset: 0 }], timing)
  }
}

/** Today as it was, without what flies, fading where it stood. */
function fadeCopyOf(page: HTMLElement, top: number, left: number, width: number): HTMLElement {
  const copy = page.cloneNode(true) as HTMLElement
  const fields = copy.querySelectorAll('textarea')
  page.querySelectorAll('textarea').forEach((field, index) => {
    fields[index].value = field.value
  })
  for (const element of [copy, ...copy.querySelectorAll<HTMLElement>('*')]) {
    if (element.dataset.flies !== undefined) {
      element.style.visibility = 'hidden'
    }
    for (const name of ['id', 'role', 'aria-live', 'data-flies', 'data-timer-primary', 'data-session', 'popover']) {
      element.removeAttribute(name)
    }
  }
  copy.setAttribute(GONE, '')
  copy.setAttribute('aria-hidden', 'true')
  copy.inert = true
  Object.assign(copy.style, { top: `${top}px`, left: `${left}px`, width: `${width}px` })
  return copy
}

/** What shows of the sidebar beside the page, or null where it is a panel. */
function sidebarBeside(): HTMLElement | null {
  const sidebar = document.querySelector<HTMLElement>('.sidebar')
  return sidebar === null || getComputedStyle(sidebar).position !== 'fixed' || window.matchMedia('(width < 796px)').matches ? null : sidebar
}

/** The last step's movements of what stays in the page, for the next one to end. */
let running: Animation[] = []
/** Called when what flies has landed, or when the next step ends it. */
let land: () => void = () => undefined

/** On its way a part can reach past the side of a narrow window: no scrollbar for that. */
function clipSides(app: HTMLElement): void {
  app.style.overflowX = 'clip'
  const timeout = window.setTimeout(() => land(), FLIES_MS)
  land = () => {
    window.clearTimeout(timeout)
    app.style.overflowX = ''
    land = () => undefined
  }
}

/** What there was before a step: measure it before anything changes. */
export interface Before {
  readonly spots: Spots
  readonly sidebar: { readonly x: string; readonly opacity: string; readonly shows: boolean } | null
  /** A copy of Today, ready to fade where it stood. Null from anywhere else. */
  readonly copy: HTMLElement | null
}

/** Null with reduced motion: then everything is in its place at once. */
export function beforeStep(isGoingIn: boolean, isToday: boolean): Before | null {
  if (reducedMotion()) {
    return null
  }
  const page = document.querySelector<HTMLElement>('.app-page')
  const box = page?.getBoundingClientRect()
  const sidebar = sidebarBeside()
  const style = sidebar === null ? null : getComputedStyle(sidebar)
  return {
    spots: isToday ? spots() : new Map<string, Spot>(),
    sidebar: style === null ? null : { x: style.transform, opacity: style.opacity, shows: style.visibility === 'visible' },
    copy: isGoingIn && isToday && page !== null && box !== undefined ? fadeCopyOf(page, box.top, box.left, box.width) : null,
  }
}

const OUT_LEFT = 'translateX(-100%)'

function moveSidebar(before: Before['sidebar'], isGoingIn: boolean): void {
  const sidebar = sidebarBeside()
  if (sidebar === null || before === null) {
    return
  }
  // It can still be on its way from the step before.
  const x = before.shows ? before.x : OUT_LEFT
  const opacity = before.shows ? before.opacity : '0'
  const slide = { duration: FLIES_MS, easing: EASE }
  running.push(
    sidebar.animate([{ transform: x, visibility: 'visible' }, { transform: isGoingIn ? OUT_LEFT : 'none', visibility: 'visible' }], slide),
    sidebar.animate(isGoingIn ? [{ opacity }, { opacity: 0 }] : [{ opacity }, {}], {
      duration: isGoingIn ? SIDEBAR_GOES_MS : SIDEBAR_COMES_MS,
      easing: 'ease',
      fill: isGoingIn ? 'forwards' : 'none',
    }),
  )
}

/** Ends the last step's movements at once. */
function settle(): void {
  for (const movement of running) {
    movement.cancel()
  }
  running = []
  land()
  document.querySelector(`[${GONE}]`)?.remove()
}

/** Into distraction-free, once it shows. */
export function moveIn(before: Before | null, isToday: boolean): void {
  settle()
  if (before === null) {
    return
  }
  const app = document.querySelector('.app')
  const { copy } = before
  if (copy !== null && app !== null) {
    app.append(copy)
    copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: GOES_MS, easing: 'ease', fill: 'forwards' }).finished.then(
      () => copy.remove(),
      () => undefined,
    )
  }
  moveSidebar(before.sidebar, true)
  if (isToday) {
    fly(before.spots)
    fadeIn(document.querySelectorAll('.bare .card-secondary'), ON_CARD)
  } else {
    fadeIn(document.querySelectorAll('.bare'), { duration: COMES_MS, easing: 'ease' })
  }
}

/** Back out, once the page shows. */
export function moveOut(before: Before | null, isToday: boolean): void {
  settle()
  const page = document.querySelector('.app-page')
  // Its own fade, if you went in while it still ran.
  page?.getAnimations().forEach((animation) => animation.finish())
  if (before === null || page === null) {
    return
  }
  moveSidebar(before.sidebar, false)
  const slowly = { duration: COMES_MS, easing: 'ease' }
  if (!isToday || before.spots.size === 0) {
    fadeIn([page], slowly)
    return
  }
  fly(before.spots)
  for (const card of page.querySelectorAll('.card')) {
    card.animate([{ backgroundColor: 'transparent', boxShadow: 'none', offset: 0 }], slowly)
  }
  fadeIn(page.querySelectorAll(AROUND_CARD), slowly)
  fadeIn(page.querySelectorAll(`${ONLY_ON_CARD}, .notes[data-shows='edge']`), ON_CARD)
}
