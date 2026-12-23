import { describe, expect, it } from 'vitest'
import { between, type Box, distance, moved, placeAt } from './namePlaces.ts'

// Slice R5's moving (handoff 4.3; D-151, D-177), the numbers: which place a
// dragged name belongs in. The dragging itself needs a browser and is checked
// in one (dragNames.ts).

/** Names of these widths as the row lays them out: 36 px high, 2 px apart, wrapping at 200 px. The held one, by index, keeps its room. */
function row(widths: readonly number[], held: number): { readonly others: readonly Box[]; readonly all: Box } {
  const boxes: Box[] = []
  let [left, top] = [0, 0]
  for (const width of widths) {
    if (left > 0 && left + width > 200) {
      left = 0
      top += 38
    }
    boxes.push({ left, top, width, height: 36 })
    left += width + 2
  }
  return { others: boxes.filter((_, index) => index !== held), all: { left: 0, top: 0, width: 200, height: top + 36 } }
}

describe('placeAt: a name changes places when the pointer passes the middle of another (G1)', () => {
  // A 0..60, B 62..102, C 104..184, then a second row: D 0..90, E 92..142.
  const WIDTHS = [60, 40, 80, 90, 50]
  const at = (held: number, x: number, y = 18): number => {
    const { others, all } = row(WIDTHS, held)
    return placeAt({ x, y }, others, all)
  }

  it.each([
    ['held where it is', 0, 30, 18, 0],
    ['at the middle of the next one', 0, 82, 18, 0],
    ['just past it', 0, 82.5, 18, 1],
    ['past the one after it too', 0, 145, 18, 2],
    ['before the middle of the first', 2, 29, 18, 0],
    ['at the far left, from the second row', 3, 1, 18, 0],
    ['in the second row, before its first middle', 0, 10, 56, 2],
    ['in the second row, past both', 0, 199, 56, 4],
    ['at the right end of the first row, from the second', 4, 199, 18, 3],
  ])('%s', (_what, held, x, y, place) => {
    expect(at(held, x, y)).toBe(place)
  })

  it('above and below the names it counts as in the first and the last row', () => {
    expect(at(0, 199, -300)).toBe(2)
    expect(at(0, 199, 900)).toBe(4)
    expect(at(3, 0, -300)).toBe(0)
  })

  it('between two rows it is after the whole row above', () => {
    expect(at(0, 1, 37)).toBe(2)
  })

  it('alone in the last row it stays last', () => {
    const { others, all } = row([90, 90, 90], 2)
    expect(placeAt({ x: 5, y: 56 }, others, all)).toBe(2)
  })
})

it('moved puts one item in another place and leaves the rest in their order', () => {
  expect(moved(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
  expect(moved(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c'])
  expect(moved(['a', 'b', 'c', 'd'], 1, 3)).toEqual(['a', 'c', 'd', 'b'])
  expect(moved(['a', 'b'], 1, 1)).toEqual(['a', 'b'])
})

it('between holds a value inside a range, at its start if the range is empty; distance is in a straight line', () => {
  expect([between(0, -5, 10), between(0, 5, 10), between(0, 15, 10), between(0, 5, -20)]).toEqual([0, 5, 10, 0])
  expect(distance({ x: 1, y: 2 }, { x: 4, y: 6 })).toBe(5)
})
