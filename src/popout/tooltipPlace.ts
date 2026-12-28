/**
 * Where a tooltip goes in the pop-out (spec 6.3, 6.5; D-189): the window is
 * barely larger than what is in it, so each tooltip is placed by itself, whole
 * inside it, and covers as little as it can. The one of an icon goes at its
 * left, and above it in a narrow window, or where the left has no room; the
 * one of a name that is cut short goes below it, or above it. When one shows
 * is up to shell/tooltips.ts.
 */

export interface Box {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** The side of its button it is at. */
export type TooltipSide = 'left' | 'above' | 'below'

export interface TooltipPlace {
  readonly left: number
  readonly top: number
  readonly side: TooltipSide
}

/** Between the two, in px. The mouse can cross it (PopOut.css). */
export const TOOLTIP_GAP = 8

/** The least between a tooltip and the edge of the window. */
export const TOOLTIP_EDGE = 4

/** Under this width an icon's tooltip goes above it: at its left it would cover the dots, or what is there after an early stop. */
export const ICON_ABOVE_UNDER = 340

function between(value: number, least: number, most: number): number {
  return Math.max(least, Math.min(value, most))
}

export function tooltipPlace(
  button: Box,
  tooltip: Pick<Box, 'width' | 'height'>,
  window: Pick<Box, 'width' | 'height'>,
  kind: 'icon' | 'name',
): TooltipPlace {
  const { width, height } = tooltip
  const mostTop = window.height - height - TOOLTIP_EDGE
  const mostLeft = window.width - width - TOOLTIP_EDGE
  const above = button.top - TOOLTIP_GAP - height
  const below = button.top + button.height + TOOLTIP_GAP
  if (kind === 'icon') {
    const left = button.left - TOOLTIP_GAP - width
    if (window.width >= ICON_ABOVE_UNDER && left >= TOOLTIP_EDGE) {
      return { left, top: between(button.top + (button.height - height) / 2, TOOLTIP_EDGE, mostTop), side: 'left' }
    }
    return { left: between(button.left + (button.width - width) / 2, TOOLTIP_EDGE, mostLeft), top: between(above, TOOLTIP_EDGE, mostTop), side: 'above' }
  }
  const side = below <= mostTop ? 'below' : 'above'
  return { left: between(button.left, TOOLTIP_EDGE, mostLeft), top: between(side === 'below' ? below : above, TOOLTIP_EDGE, mostTop), side }
}

/** Puts the tooltip that shows on `button` in its place, in the window `own`. */
export function placeTooltip(own: Window, button: Element): void {
  const tooltip = button.querySelector<HTMLElement>('.tooltip')
  if (tooltip === null) {
    return
  }
  // From the corner, as wide as it gets there. What that corner is of, the window or what scrolls in it, is up to the browser.
  tooltip.style.left = '0px'
  tooltip.style.top = '0px'
  const box = tooltip.getBoundingClientRect()
  const kind = button.querySelector('[data-may-be-cut]') === null ? 'icon' : 'name'
  const { left, top, side } = tooltipPlace(button.getBoundingClientRect(), box, { width: own.innerWidth, height: own.innerHeight }, kind)
  tooltip.style.left = `${left - box.left}px`
  tooltip.style.top = `${top - box.top}px`
  tooltip.dataset.side = side
}
