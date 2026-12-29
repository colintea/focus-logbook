import { describe, expect, it } from 'vitest'
import { LIST_EDGE, LIST_GAP, type ListPlace, listPlace, type ListSizes, ROWS_SHOWN, tallestList } from './listPlace.ts'

// Where the tag list opens (D-186): slice R8b's checks P1 and P2. The styles put
// it there (TagPicker.css), and a headless browser checks that they do.

/** A row's tag, 24 px high, with its list: four rows make it 219 px, the most, and "Add" with nothing found 99. */
const sizes = (tagTop: number, more: Partial<ListSizes> = {}): ListSizes => ({ tagTop, tagBottom: tagTop + 24, opened: 219, tallest: 219, windowHeight: 860, ...more })

/** The top and the bottom of the list in the window, with this height. */
function edges(place: ListPlace, { tagTop, tagBottom, windowHeight }: ListSizes, height: number): readonly [top: number, bottom: number] {
  const [top, most] = place.side === 'below' ? [tagBottom + LIST_GAP, windowHeight - LIST_EDGE - tagBottom - LIST_GAP] : [tagTop - place.up, place.maxHeight]
  return [top, top + Math.min(height, most)]
}

describe('how high the list can get (D-191)', () => {
  /** What is around the rows: the field, the hairline and the padding. */
  const AROUND = 59
  /** With so many rows, as it opens. */
  const heightWith = (count: number, rowHeight: number): number => AROUND + Math.min(5.5, count) * rowHeight

  it.each([
    ['a mouse', 40, 220],
    ['a finger', 44, 242],
  ])('with %s five rows show whole, and from six on five and a half', (_, rowHeight, five) => {
    expect(ROWS_SHOWN * rowHeight).toBe(five)
    for (const now of [0, 1, 4, 5, 6, 31]) {
      const tallest = (most: number): number => tallestList({ height: heightWith(now, rowHeight), rowHeight, now, most }) - AROUND
      expect([1, 4, 5, 6, 7, 31].map(tallest)).toEqual([rowHeight, 4 * rowHeight, 5 * rowHeight, five, five, five])
    }
  })

  it('the one line, which has no rows, stays as high as it is', () => {
    expect(tallestList({ height: 53, rowHeight: 0, now: 0, most: 1 })).toBe(53)
  })
})

describe('where the tag list opens (P1, P2)', () => {
  it('under the tag, while all of it fits there', () => {
    expect(listPlace(sizes(100))).toEqual({ side: 'below' })
    // The last place with room: the list ends 16 px from the bottom.
    const last = 860 - 16 - 219 - 6 - 24
    expect(listPlace(sizes(last))).toEqual({ side: 'below' })
    expect(edges({ side: 'below' }, sizes(last), 219)).toEqual([last + 30, 844])
    expect(listPlace(sizes(last + 1))).toMatchObject({ side: 'above' })
  })

  it('with no room there above the tag, whole, 6 px from it', () => {
    const near = sizes(800)
    const place = listPlace(near)
    expect(place).toEqual({ side: 'above', up: 225, maxHeight: 269 })
    expect(edges(place, near, 219)).toEqual([575, 794])
  })

  it('above it, its top stays where it is however many rows there are, and so its field does', () => {
    const near = sizes(800)
    const place = listPlace(near)
    expect([59, 99, 139, 219].map((height) => edges(place, near, height)[0])).toEqual([575, 575, 575, 575])
  })

  it('and it opens no lower than where it still ends 16 px from the bottom with its most rows', () => {
    // It opens with one row, and typing can find seven: 271 px of list.
    const grows = sizes(820, { opened: 99, tallest: 271 })
    const place = listPlace(grows)
    expect(edges(place, grows, 271)[1]).toBeLessThanOrEqual(860 - LIST_EDGE)
    expect(edges(place, grows, 99)[1]).toBeLessThanOrEqual(820 - LIST_GAP)
  })

  it('opens under the tag only if its most rows fit there too', () => {
    // 219 px would fit now, and 271 wouldn't once a letter is typed.
    expect(listPlace(sizes(580, { opened: 219, tallest: 271 }))).toMatchObject({ side: 'above' })
  })

  it('with room on neither side it takes the bigger one, and scrolls inside, 16 px from the window’s edge', () => {
    const low = sizes(200, { windowHeight: 400 })
    expect(listPlace(low)).toEqual({ side: 'above', up: 184, maxHeight: 178 })
    expect(edges(listPlace(low), low, 219)).toEqual([16, 194])
    const high = sizes(150, { windowHeight: 400 })
    expect(listPlace(high)).toEqual({ side: 'below' })
    expect(edges(listPlace(high), high, 219)).toEqual([180, 384])
  })

  it('never reaches past the window, wherever the tag is and however high the window', () => {
    for (const windowHeight of [400, 600, 796, 860]) {
      for (let tagTop = 40; tagTop < windowHeight - 40; tagTop += 7) {
        for (const opened of [59, 99, 219, 271]) {
          const at = sizes(tagTop, { windowHeight, opened, tallest: 271 })
          const place = listPlace(at)
          for (const height of [59, opened, 271]) {
            const [top, bottom] = edges(place, at, height)
            expect(top).toBeGreaterThanOrEqual(LIST_EDGE)
            expect(bottom).toBeLessThanOrEqual(windowHeight - LIST_EDGE)
          }
          // As it opens it never lies over its tag.
          const [top, bottom] = edges(place, at, opened)
          expect(top >= at.tagBottom + LIST_GAP || bottom <= tagTop - LIST_GAP).toBe(true)
        }
      }
    }
  })
})
