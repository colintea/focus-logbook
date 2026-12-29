import { describe, expect, it } from 'vitest'
import { between, distance, edgeScroll, moved, placeAt } from './namePlaces.ts'

// Slice R15's moving (handoff 4.3; D-151, D-177, D-195), the numbers: which
// place a dragged row belongs in, and when the list scrolls for it. The
// dragging itself needs a browser and is checked in one (dragNames.ts).

describe('placeAt: a row changes places as soon as it is halfway over another (O1)', () => {
  // Rows of 40 px. A row lies on its place when its middle is 20 px below that place's top.
  it.each([
    ['on its own place', 20, 0],
    ['not yet halfway over the next one', 39.9, 0],
    ['halfway over the next one', 40, 1],
    ['on the next one', 60, 1],
    ['halfway over the third', 80, 2],
    ['halfway over the last', 120, 3],
    ['on the last', 140, 3],
  ])('%s', (_what, middle, place) => {
    expect(placeAt(middle, 40, 4)).toBe(place)
  })

  it('upwards it is the same: halfway over the one above', () => {
    expect([placeAt(100, 40, 4), placeAt(80, 40, 4), placeAt(79.9, 40, 4)]).toEqual([2, 2, 1])
  })

  it('there is no place past the ends', () => {
    expect([placeAt(-5, 40, 4), placeAt(161, 40, 4), placeAt(900, 40, 1)]).toEqual([0, 3, 0])
  })

  it('with the rows of a touchscreen, 44 px', () => {
    expect([placeAt(43, 44, 12), placeAt(44, 44, 12), placeAt(506, 44, 12)]).toEqual([0, 1, 11])
  })
})

describe('edgeScroll: near the top or the bottom the list scrolls (O2)', () => {
  const LIST = { top: 100, bottom: 320 }

  it('within 20 px of an edge, and past it', () => {
    expect([edgeScroll(119, LIST), edgeScroll(100, LIST), edgeScroll(-50, LIST)]).toEqual([-5, -5, -5])
    expect([edgeScroll(301, LIST), edgeScroll(320, LIST), edgeScroll(900, LIST)]).toEqual([5, 5, 5])
  })

  it('and nowhere else', () => {
    expect([edgeScroll(120, LIST), edgeScroll(210, LIST), edgeScroll(300, LIST)]).toEqual([0, 0, 0])
  })
})

describe('moved', () => {
  it.each([
    [0, 2, ['b', 'c', 'a', 'd']],
    [3, 0, ['d', 'a', 'b', 'c']],
    [1, 1, ['a', 'b', 'c', 'd']],
    [2, 3, ['a', 'b', 'd', 'c']],
  ] as const)('from %i to %i', (from, to, expected) => {
    const items = ['a', 'b', 'c', 'd']
    expect(moved(items, from, to)).toEqual(expected)
    expect(items).toEqual(['a', 'b', 'c', 'd'])
  })
})

it('distance and between', () => {
  expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5)
  expect([between(0, -1, 10), between(0, 5, 10), between(0, 11, 10), between(0, 5, -10)]).toEqual([0, 5, 10, 0])
})
