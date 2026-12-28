/**
 * The element an event is about, or null. It asks what `instanceof` would, but
 * of any window: the pop-out's elements are made in the pop-out, and the main
 * window's HTMLElement doesn't know them (spec 6.5).
 */
export function elementOf(target: EventTarget | null): HTMLElement | null {
  return target !== null && (target as Partial<Node>).nodeType === 1 ? (target as HTMLElement) : null
}
