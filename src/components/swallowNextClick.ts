/**
 * Swallows the click that ends the press under way, so a press outside an open
 * list only closes it: a click on Start doesn't start the timer, and a click on
 * a link doesn't follow it. Focus still moves where the press put it (D-77,
 * D-78). A press that ends without a click (a drag, a right click) leaves
 * nothing behind: the next press or key clears it. `own` is the window the
 * press is in.
 */
export function swallowNextClick(own: Window = window): void {
  const swallow = (event: Event): void => {
    event.preventDefault()
    event.stopPropagation()
    clear()
  }
  const clear = (): void => {
    own.removeEventListener('click', swallow, true)
    own.removeEventListener('auxclick', swallow, true)
    own.removeEventListener('pointerdown', clear, true)
    own.removeEventListener('keydown', clear, true)
  }
  // Listeners added during this press's own pointerdown don't hear it.
  own.addEventListener('click', swallow, true)
  own.addEventListener('auxclick', swallow, true)
  own.addEventListener('pointerdown', clear, true)
  own.addEventListener('keydown', clear, true)
}
