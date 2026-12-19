/**
 * The chime (D-112): a short wooden marimba, three notes falling when a focus
 * session ends (time to rest) and rising when a break ends (back to work).
 * The values are option B's on the design canvas ("Chime options" artboard),
 * chosen by ear.
 *
 * Pure data: what to play and when, in seconds from the moment it starts.
 * The browser player (alertDevice.ts) turns each tone into a sine
 * oscillator with a quick exponential fade; nothing here touches audio.
 */

/** Which ending the chime marks. */
export type ChimeEnding = 'focus_done' | 'break_over'

/**
 * One sine partial of a note, as a share of the note: its frequency ratio to
 * the note, its loudness relative to the peak, and its share of the decay
 * time. The higher partials are quieter and shorter, which makes it wooden.
 */
export interface ChimePartial {
  readonly ratio: number
  readonly loudness: number
  readonly decayShare: number
}

export const CHIME_PARTIALS: readonly ChimePartial[] = [
  { ratio: 1, loudness: 1, decayShare: 1 },
  { ratio: 3.99, loudness: 0.22, decayShare: 0.3 },
  { ratio: 9.8, loudness: 0.04, decayShare: 0.1 },
]

/** The sound's shape (D-112): one soft, fixed volume, about a second in all. */
export const CHIME_SHAPE = {
  /** A note's fundamental fades out over this long. */
  decaySeconds: 0.7,
  /** The fundamental's peak gain: one soft volume, no volume control. */
  peakGain: 0.2,
  /** The quick exponential rise to the peak. */
  attackSeconds: 0.006,
  /** The time from one note to the next. */
  noteSpacingSeconds: 0.14,
} as const

/** C6, A5 and F5, in Hz. */
const C6 = 1046.5
const A5 = 880
const F5 = 698.46

/** The notes in the order they play: falling when focus is done, rising when a break is over (mirror images). */
export const CHIME_NOTES: { readonly [E in ChimeEnding]: readonly number[] } = {
  focus_done: [C6, A5, F5],
  break_over: [F5, A5, C6],
}

/** One sine tone to play: when it starts (seconds from the chime's start), its frequency, its peak gain, its rise and its fade. */
export interface ChimeTone {
  readonly at: number
  readonly frequency: number
  readonly peak: number
  readonly attack: number
  readonly decay: number
}

/** Every tone of the chime for an ending, note by note, each note's partials in order. */
export function chimeTones(ending: ChimeEnding): readonly ChimeTone[] {
  return CHIME_NOTES[ending].flatMap((note, index) =>
    CHIME_PARTIALS.map((partial) => ({
      at: index * CHIME_SHAPE.noteSpacingSeconds,
      frequency: note * partial.ratio,
      peak: CHIME_SHAPE.peakGain * partial.loudness,
      attack: CHIME_SHAPE.attackSeconds,
      decay: CHIME_SHAPE.decaySeconds * partial.decayShare,
    })),
  )
}
