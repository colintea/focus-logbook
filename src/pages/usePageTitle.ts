import { useEffect } from 'react'

/** The browser tab title for a page, for example "Stats · Logbook". */
export function pageTitle(title: string): string {
  return `${title} · Logbook`
}

/** Sets the browser tab title, for example "Stats · Logbook". */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = pageTitle(title)
  }, [title])
}
