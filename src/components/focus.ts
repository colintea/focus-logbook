/** Keyboard focus that is never lost (spec 6.8): what the shell and the parts whose button can go share. */

/** Nothing has keyboard focus: what had it has left the page, or nothing had it. */
export function focusIsLost(): boolean {
  return document.activeElement === null || document.activeElement === document.body
}

/** The title of the page that shows (PageHeader). */
export function pageTitleElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('main h1')
}

/** Puts focus on the page's title, without scrolling to it. */
export function focusPageTitle(): void {
  pageTitleElement()?.focus({ preventScroll: true })
}
