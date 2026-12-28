/** Keyboard focus that is never lost (spec 6.8): what the shell and the parts whose button can go share. */

/** Nothing has keyboard focus: what had it has left the page, or nothing had it. `page`: the pop-out has a focus of its own. */
export function focusIsLost(page: Pick<Document, 'activeElement' | 'body'> = document): boolean {
  return page.activeElement === null || page.activeElement === page.body
}

/** The title of the page that shows (PageHeader). */
export function pageTitleElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('main h1')
}

/** Puts focus on the page's title, without scrolling to it. */
export function focusPageTitle(): void {
  pageTitleElement()?.focus({ preventScroll: true })
}
