/** How the page scrolls by itself (handoff 4.5): in step with a row that opens, and to the top. */

/** The system asks for less motion: then nothing slides (spec 6.3). */
export function reducedMotion(own: Pick<Window, 'matchMedia'> = window): boolean {
  return own.matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** When something above the window gets shorter, the browser scrolls along, so what you see stays where it is (CSS scroll anchoring). Not every browser does. */
export function keepsItsPlace(): boolean {
  return CSS.supports('overflow-anchor', 'auto')
}

/** As long as a row takes to slide out (FinishedList.css). */
const SCROLL_MS = 400

/**
 * Scrolls the page down by `by` pixels while a row slides out, or at once.
 * The page grows meanwhile, so it goes on a moment longer if the end wasn't
 * there yet. What else moves the page on the way, the browser that keeps it in
 * its place or you, counts from there on. Returns what ends it.
 */
export function scrollDown(by: number, atOnce: boolean): () => void {
  let from = window.scrollY
  let last = from
  const start = performance.now()
  const ms = atOnce ? 1 : SCROLL_MS
  let frame = 0
  const step = (now: number): void => {
    const part = Math.min(1, Math.max(0, (now - start) / ms))
    from += window.scrollY - last
    window.scrollTo(0, from + by * (1 - (1 - part) ** 3))
    last = window.scrollY
    if (part < 1 || (window.scrollY < from + by - 1 && now - start < ms + 200)) {
      frame = requestAnimationFrame(step)
    }
  }
  frame = requestAnimationFrame(step)
  return () => cancelAnimationFrame(frame)
}
