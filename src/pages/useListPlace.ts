import { type RefObject, useEffectEvent, useLayoutEffect } from 'react'
import { listPlace, tallestList } from './listPlace.ts'

/** The rows as they are when the list opens, and the most there can be. */
export interface ListRows {
  readonly now: number
  readonly most: number
}

/**
 * Puts the open tag list `listRef` under the tag or above it (listPlace.ts), before
 * the first paint, and again when the window changes size, or when its one line
 * makes way for the field and the rows. Not while you type, so its field stays
 * where it is. The styles do the rest, from its data-side.
 */
export function useListPlace(tagRef: RefObject<HTMLElement | null>, listRef: RefObject<HTMLElement | null>, rows: ListRows, isOneLine: boolean): void {
  const place = useEffectEvent(() => {
    const element = listRef.current
    if (tagRef.current === null || element === null) {
      return
    }
    // As high as it wants to be, whatever room there is where it was.
    element.dataset.side = 'measured'
    const height = element.offsetHeight
    // The field is as high as a row.
    const tallest = tallestList({ height, rowHeight: element.querySelector('input')?.offsetHeight ?? 0, ...rows })
    const { top, bottom } = tagRef.current.getBoundingClientRect()
    const found = listPlace({ tagTop: top, tagBottom: bottom, opened: height, tallest, windowHeight: window.innerHeight })
    element.dataset.side = found.side
    if (found.side === 'above') {
      element.style.setProperty('--list-up', `${found.up}px`)
      element.style.setProperty('--list-max-height', `${found.maxHeight}px`)
    }
  })

  useLayoutEffect(() => {
    place()
    const onResize = (): void => place()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [isOneLine])
}
