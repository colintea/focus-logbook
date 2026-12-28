/**
 * The buttons in distraction-free fade while the clock runs and nobody moves
 * (handoff 4.9, spec 6.11; D-156, D-188). Pure functions over a clock you pass
 * in, so the rules are tested here; useFading.ts listens and waits, and
 * bare.css fades.
 */

/** They fade this long after the last sign of you. */
export const FADES_AFTER_MS = 3000

export interface Fading {
  readonly distractionFree: boolean
  /** The clock runs. Anything that stops it brings the buttons back (F2). */
  readonly running: boolean
  /** prefers-contrast: more, or high-contrast colors of the system's own (F4, D-190). */
  readonly moreContrast: boolean
  /** The last of going in, a start or resume, a mouse movement, a press or a tap (F1). */
  readonly lastSign: number
}

/** How long until they fade, 0 once they have, or null while they don't. */
export function fadesIn({ distractionFree, running, moreContrast, lastSign }: Fading, now: number): number | null {
  return distractionFree && running && !moreContrast ? Math.max(0, lastSign + FADES_AFTER_MS - now) : null
}

/**
 * Of a press on one of the two groups: does it only bring the buttons back
 * (F5)? A finger's, from the moment the fade starts, unless the group stayed
 * because something in it shows keyboard focus (F3). A mouse has moved there
 * first, which brought them back already.
 */
export function onlyBringsBack({ pointerType, faded, showsFocus }: { readonly pointerType: string; readonly faded: boolean; readonly showsFocus: boolean }): boolean {
  return faded && !showsFocus && pointerType !== 'mouse'
}
