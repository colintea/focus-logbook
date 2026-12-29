import { type RefObject, useEffectEvent, useLayoutEffect } from 'react'
import { LIST_GAP, type ListHeights, listPlace } from './listPlace.ts'

export interface ListToPlace {
  /** How high the open list is and can get. Asked while it is as high as it wants to be, whatever room there is where it was. */
  readonly heightsOf: (list: HTMLElement) => ListHeights
  /** Between the list and what opened it. */
  readonly gap?: number
  /** Looked at again when this changes: the one line of a list makes way for its rows, say. */
  readonly again?: unknown
}

/**
 * Puts the open list `listRef` under what opened it or above it (listPlace.ts),
 * before the first paint, and again when the window changes size. Not while you
 * type or change something in it, so it stays where it is. The styles do the
 * rest, from its data-side.
 */
export function useListPlace(tagRef: RefObject<HTMLElement | null>, listRef: RefObject<HTMLElement | null>, { heightsOf, gap = LIST_GAP, again }: ListToPlace): void {
  const place = useEffectEvent(() => {
    const element = listRef.current
    if (tagRef.current === null || element === null) {
      return
    }
    element.dataset.side = 'measured'
    const heights = heightsOf(element)
    const { top, bottom } = tagRef.current.getBoundingClientRect()
    const found = listPlace({ tagTop: top, tagBottom: bottom, ...heights, gap, windowHeight: window.innerHeight })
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
  }, [again])
}
