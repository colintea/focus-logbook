import { type RefObject, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { reducedMotion } from '../pages/scrolling.ts'
import type { PaperHeights, SizeView } from '../timer/popOutSize.ts'
import { popOutSizer, SLIDE_MS } from './popOutSizer.ts'

/** What is open under the pop-out's card. Never both: one opening closes the other. */
export type PopOutOut = 'notes' | 'names' | null

/** The parts of the card PopOut.css sizes from here. */
interface SizedParts {
  /** The whole of it, which has the custom properties and scrolls where the window can't grow. */
  readonly root: RefObject<HTMLElement | null>
  readonly card: RefObject<HTMLDivElement | null>
  /** What is left of the window under the card. */
  readonly area: RefObject<HTMLDivElement | null>
}

/** The height the page had with nothing open, for the clock, and the least height of the card. */
export const STOOD = '--popout-stood'
export const CARD = '--popout-card'
/** The room there is under the card, for what scrolls in it. */
const ROOM = '--popout-room'

const heightOf = (element: Element | null): number => element?.getBoundingClientRect().height ?? 0

/**
 * Lays the pop-out out with no scrollbar in it, reads that, and goes back.
 * A scrollbar takes its width off the presets and the note, which can make them
 * a row higher, and then it is needed only because it is there.
 */
function withoutScrollbars<T>(root: HTMLElement, read: () => T): T {
  const places = [root, ...root.querySelectorAll('.popout-scroller')].map((element) => ({ element, top: element.scrollTop }))
  root.dataset.measured = 'true'
  const result = read()
  delete root.dataset.measured
  for (const { element, top } of places) {
    element.scrollTop = top
  }
  return result
}

/** The card as high as what is in it, and all of the paper that is open: with the small layout on, which it is by now. */
function measure(own: Window, { root, card, area }: SizedParts): PaperHeights {
  const whole = root.current as HTMLElement
  const { style } = whole
  const before = [STOOD, CARD].map((name) => [name, style.getPropertyValue(name)] as const)
  if (before[0][1] === '') {
    style.setProperty(STOOD, `${own.innerHeight}px`)
  }
  style.setProperty(CARD, '0px')
  const heights = withoutScrollbars(whole, () => ({
    card: heightOf(card.current),
    paper: heightOf(area.current?.querySelector('[data-open="true"] .popout-inside') ?? null),
  }))
  for (const [name, value] of before) {
    style.setProperty(name, value)
  }
  return heights
}

/**
 * Sizes the pop-out's window as something slides out from under its card and
 * back (popOutSizer.ts), and says what the card is drawn by meanwhile. It asks
 * in the render of the click or key press that opened it, while that still
 * counts for the browser.
 */
export function usePopOutSize(own: Window, out: PopOutOut): SizeView & SizedParts {
  const root = useRef<HTMLElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLDivElement>(null)
  const [sizer] = useState(() => popOutSizer(own, () => (reducedMotion(own) ? 0 : SLIDE_MS)))
  const view = useSyncExternalStore(sizer.subscribe, sizer.getSnapshot, sizer.getSnapshot)
  const was = useRef<PopOutOut>(null)

  const onOut = useEffectEvent((): void => {
    if (out === was.current) {
      return
    }
    was.current = out
    followsCursor.current = out === 'notes'
    if (out === null) {
      sizer.closed()
    } else {
      sizer.opened(measure(own, { root, card, area }))
    }
  })
  useLayoutEffect(() => onOut(), [out])

  // The note was opened or typed in, and the window has the size it had then.
  const followsCursor = useRef(false)
  /**
   * The room under the card, or what is in it, has another height: what
   * scrolls there gets as high as that. With the cursor at the end of the
   * note, that end stays in view, as it opens and while it gets longer. Where
   * the whole pop-out scrolls, only then: a drag never takes the card away.
   */
  const onRoom = useEffectEvent((): void => {
    if (root.current === null || area.current === null) {
      return
    }
    const { style, clientHeight } = area.current
    const room = `${clientHeight}px`
    if (style.getPropertyValue(ROOM) !== room) {
      style.setProperty(ROOM, room)
      withoutScrollbars(root.current, () => area.current?.clientHeight) // One from when there was less room goes, unless it is still needed.
    }
    const field = own.document.activeElement
    const scroller = field?.closest('.popout-scroller') ?? null
    if (scroller === null || field?.nodeName !== 'TEXTAREA') {
      return
    }
    const { value, selectionEnd } = field as HTMLTextAreaElement
    if (selectionEnd === value.length) {
      scroller.scrollTop = scroller.scrollHeight
      if (followsCursor.current) {
        root.current.scrollTop = root.current.scrollHeight
      }
    }
  })
  useLayoutEffect(() => {
    // The pop-out's own: it calls back before that window is painted.
    const element = area.current as HTMLElement
    const observer = new (own as Window & typeof globalThis).ResizeObserver(() => onRoom())
    observer.observe(element)
    for (const inside of element.querySelectorAll('.popout-inside')) {
      observer.observe(inside)
    }
    const onInput = (): void => {
      followsCursor.current = true
    }
    const onResize = (): void => {
      followsCursor.current = false
    }
    element.addEventListener('input', onInput)
    own.addEventListener('resize', onResize)
    return () => {
      observer.disconnect()
      element.removeEventListener('input', onInput)
      own.removeEventListener('resize', onResize)
    }
  }, [own])

  return { ...view, root, card, area }
}
