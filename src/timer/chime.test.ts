import { describe, expect, it } from 'vitest'
import { CHIME_NOTES, CHIME_PARTIALS, CHIME_SHAPE, chimeTones } from './chime.ts'

// Spec 6.2 and 14, "Alerts" (D-112): focus done and break over play
// different sounds, falling and rising through the same three notes, with
// option B's wooden marimba values.

describe('the chime (D-112)', () => {
  it('falls through C6, A5, F5 when focus is done and rises through F5, A5, C6 when a break is over', () => {
    expect(CHIME_NOTES.focus_done).toEqual([1046.5, 880, 698.46])
    expect(CHIME_NOTES.break_over).toEqual([698.46, 880, 1046.5])
  })

  it('the two endings differ, and are mirror images of each other', () => {
    const focus = chimeTones('focus_done')
    const breakOver = chimeTones('break_over')
    expect(focus).not.toEqual(breakOver)
    expect([...CHIME_NOTES.focus_done].reverse()).toEqual(CHIME_NOTES.break_over)
    // The fundamentals, in playing order.
    const fundamentals = (tones: ReturnType<typeof chimeTones>) => tones.filter((_, index) => index % CHIME_PARTIALS.length === 0).map((tone) => tone.frequency)
    expect(fundamentals(focus)).toEqual([1046.5, 880, 698.46])
    expect(fundamentals(breakOver)).toEqual([698.46, 880, 1046.5])
    // Falling, then rising.
    expect(fundamentals(focus).every((frequency, index, all) => index === 0 || frequency < all[index - 1])).toBe(true)
    expect(fundamentals(breakOver).every((frequency, index, all) => index === 0 || frequency > all[index - 1])).toBe(true)
  })

  it('uses option B’s wooden partials, decay, peak, attack and spacing', () => {
    expect(CHIME_PARTIALS.map((partial) => [partial.ratio, partial.loudness, partial.decayShare])).toEqual([
      [1, 1, 1],
      [3.99, 0.22, 0.3],
      [9.8, 0.04, 0.1],
    ])
    expect(CHIME_SHAPE).toEqual({ decaySeconds: 0.7, peakGain: 0.2, attackSeconds: 0.006, noteSpacingSeconds: 0.14 })
  })

  it('makes one tone per partial per note, each note 0.14 s after the last, about a second in all', () => {
    const tones = chimeTones('focus_done')
    expect(tones).toHaveLength(9)
    expect(tones.slice(0, 3)).toEqual([
      { at: 0, frequency: 1046.5, peak: 0.2, attack: 0.006, decay: 0.7 },
      { at: 0, frequency: 1046.5 * 3.99, peak: 0.2 * 0.22, attack: 0.006, decay: 0.7 * 0.3 },
      { at: 0, frequency: 1046.5 * 9.8, peak: 0.2 * 0.04, attack: 0.006, decay: 0.7 * 0.1 },
    ])
    expect(tones.map((tone) => tone.at)).toEqual([0, 0, 0, 0.14, 0.14, 0.14, 0.28, 0.28, 0.28])
    const lasts = Math.max(...tones.map((tone) => tone.at + tone.decay))
    expect(lasts).toBeCloseTo(0.98)
    // One soft volume: nothing louder than the peak.
    expect(Math.max(...tones.map((tone) => tone.peak))).toBe(0.2)
  })
})
