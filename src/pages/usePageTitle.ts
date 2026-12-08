import { useEffect } from 'react'

/** Sets the browser tab title, for example "Stats · Logbook". */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · Logbook`
  }, [title])
}
