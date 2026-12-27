import { describe, expect, it } from 'vitest'
import { menuPlace } from './menuPlace.ts'

// Slice R10's check M7 (spec 6.11, D-188).
describe('where the menu in distraction-free opens (M7)', () => {
  it('10 px under the bar, with room down to 16 px from the bottom of the window', () => {
    expect(menuPlace({ barBottom: 508, height: 290, windowHeight: 860 })).toEqual({ top: 518, maxHeight: 326 })
  })

  it('a longer one keeps its place and scrolls inside, down to 200 px of room', () => {
    expect(menuPlace({ barBottom: 508, height: 700, windowHeight: 860 })).toEqual({ top: 518, maxHeight: 326 })
    expect(menuPlace({ barBottom: 634, height: 700, windowHeight: 860 })).toEqual({ top: 644, maxHeight: 200 })
  })

  it('with less room than that it moves up until it has 200, or all of its own height if that is less', () => {
    expect(menuPlace({ barBottom: 635, height: 700, windowHeight: 860 })).toEqual({ top: 644, maxHeight: 200 })
    expect(menuPlace({ barBottom: 254, height: 700, windowHeight: 390 })).toEqual({ top: 174, maxHeight: 200 })
    expect(menuPlace({ barBottom: 330, height: 66, windowHeight: 390 })).toEqual({ top: 308, maxHeight: 66 })
    expect(menuPlace({ barBottom: 254, height: 66, windowHeight: 390 })).toEqual({ top: 264, maxHeight: 110 })
  })

  it('never starts above the window, however low that is or however far the bar has scrolled', () => {
    expect(menuPlace({ barBottom: 100, height: 700, windowHeight: 180 })).toEqual({ top: 16, maxHeight: 148 })
    expect(menuPlace({ barBottom: -300, height: 700, windowHeight: 390 })).toEqual({ top: 16, maxHeight: 358 })
  })
})
