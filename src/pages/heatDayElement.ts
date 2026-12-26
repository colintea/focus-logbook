/** The element of a day in a grid of days (HeatGrid.tsx), a blank one too, or null when it isn't there. */
export function heatDayElement(grid: HTMLElement | null, date: string): HTMLElement | null {
  return grid?.querySelector<HTMLElement>(`[data-date="${date}"]`) ?? null
}
