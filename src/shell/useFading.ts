import { useEffect, useRef, useState } from 'react'
import { swallowNextClick } from '../components/swallowNextClick.ts'
import { fadesIn, onlyBringsBack } from './fading.ts'

/** The system's own high-contrast colors count as more contrast (D-190). */
const MORE_CONTRAST = '(prefers-contrast: more), (forced-colors: active)'

/** Marks each of the two groups that fade: the icon at the top right, and the buttons under the dots. */
const GROUP = '[data-fades]'

/** Something in the group shows keyboard focus, so it stays (bare.css has the same). */
function showsFocus(group: Element): boolean {
  return group.matches(':focus-visible') || group.querySelector(':focus-visible') !== null
}

/** The press under way doesn't put focus on what it is on either: on a touchscreen that comes after the finger lifts. */
function keepFocusOnce(): void {
  const stop = new AbortController()
  const options = { capture: true, signal: stop.signal }
  window.addEventListener('mousedown', (event) => {
    event.preventDefault()
    stop.abort()
  }, options)
  for (const type of ['pointerdown', 'keydown'] as const) {
    window.addEventListener(type, () => stop.abort(), options)
  }
}

/**
 * Whether the buttons in distraction-free have faded (fading.ts; D-188). It
 * listens to the mouse, presses and taps while the clock runs there, and holds
 * back a tap that only brings the buttons back. A start and a resume count as
 * a sign of you by starting this over.
 */
export function useFading(on: boolean, running: boolean): boolean {
  const [faded, setFaded] = useState(false)
  // Where the mouse was last. The browser also says it moved when something moved under it.
  const mouse = useRef<{ readonly x: number; readonly y: number } | null>(null)

  useEffect(() => {
    if (!on || !running) {
      return undefined
    }
    const contrast = window.matchMedia(MORE_CONTRAST)
    let lastSign = performance.now()
    let isFaded = false
    let timeout: number | undefined

    function look(): void {
      window.clearTimeout(timeout)
      const wait = fadesIn({ distractionFree: true, running: true, moreContrast: contrast.matches, lastSign }, performance.now())
      isFaded = wait === 0
      setFaded(isFaded)
      if (wait !== null && wait > 0) {
        timeout = window.setTimeout(look, wait)
      }
    }
    function sign(): void {
      lastSign = performance.now()
      if (isFaded) {
        look() // Otherwise the timeout under way finds out how much longer it is.
      }
    }
    function onPointerMove({ screenX: x, screenY: y }: PointerEvent): void {
      if (mouse.current?.x !== x || mouse.current.y !== y) {
        mouse.current = { x, y }
        sign()
      }
    }
    function onPointerDown({ target, pointerType }: PointerEvent): void {
      const group = target instanceof Element ? target.closest(GROUP) : null
      if (group !== null && onlyBringsBack({ pointerType, faded: isFaded, showsFocus: showsFocus(group) })) {
        swallowNextClick()
        keepFocusOnce()
      }
      sign()
    }

    look()
    const listening = new AbortController()
    const options = { capture: true, signal: listening.signal }
    window.addEventListener('pointermove', onPointerMove, options)
    window.addEventListener('pointerdown', onPointerDown, options)
    contrast.addEventListener('change', look, { signal: listening.signal })
    return () => {
      window.clearTimeout(timeout)
      listening.abort()
      setFaded(false)
    }
  }, [on, running])

  return on && running && faded
}
