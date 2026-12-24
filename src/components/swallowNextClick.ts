/**
 * Swallows the click that ends the press under way, so a press outside an open
 * list only closes it: a click on Start doesn't start the timer, and a click on
 * a link doesn't follow it. Focus still moves where the press put it (D-77,
 * D-78). A press that ends without a click (a drag, a right click) leaves
 * nothing behind: the next press or key clears it.
 */
export function swallowNextClick(): void {
  const swallow = (event: Event): void => {
    event.preventDefault()
    event.stopPropagation()
    clear()
  }
  const clear = (): void => {
    window.removeEventListener('click', swallow, true)
    window.removeEventListener('auxclick', swallow, true)
    window.removeEventListener('pointerdown', clear, true)
    window.removeEventListener('keydown', clear, true)
  }
  // Listeners added during this press's own pointerdown don't hear it.
  window.addEventListener('click', swallow, true)
  window.addEventListener('auxclick', swallow, true)
  window.addEventListener('pointerdown', clear, true)
  window.addEventListener('keydown', clear, true)
}
