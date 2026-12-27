/** The shades of a grid of days (spec 5; D-124). */

/** Shade steps: 0 none, then up to 30, 31–60, 61–120 and over 120 minutes (D-124). */
export type HeatLevel = 0 | 1 | 2 | 3 | 4

/**
 * A day's shade from its focused time in whole minutes, rounded down: the
 * number its tooltip shows, so 30 min 59 s is the first step (D-124).
 */
export function heatLevel(wholeMinutes: number): HeatLevel {
  if (wholeMinutes <= 0) return 0
  if (wholeMinutes <= 30) return 1
  if (wholeMinutes <= 60) return 2
  if (wholeMinutes <= 120) return 3
  return 4
}
