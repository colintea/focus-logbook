// Where focus can go among the tags in the sidebar (Sidebar.tsx, Shell.tsx).

/** What data-place says on the two buttons there. A tag's row has the tag's ID. */
export const MORE = 'more'
export const NEW_TAG = 'new-tag'

/** The row of a tag, or one of the two buttons, or null when it isn't there. */
export function sidebarPlace(sidebar: HTMLElement | null, place: string): HTMLElement | null {
  return sidebar?.querySelector<HTMLElement>(`[data-place="${CSS.escape(place)}"]`) ?? null
}
