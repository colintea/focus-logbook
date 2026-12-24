/**
 * The Notes button and the paper that slides out from under the card (handoff
 * 4.2, 4.4; D-178): whether it is open, how much of it shows, where keyboard
 * focus goes, and every word on it. What is written in it is in cardNote.ts.
 *
 * Pure functions, like presetPanel.ts, so these rules are tested here and the
 * screen stays thin (D-69). Whether it is open is kept above the page
 * (Shell.tsx), so it stays open while you visit another one.
 */

export const NOTES_WORDS = {
  /** The button, and the field for screen readers. */
  notes: 'Notes',
  /** The button's spoken name when there is a note (D-178). */
  written: 'Notes, has a note',
  hint: 'Jot it down and get back to it',
  open: 'Open the notes',
  close: 'Tuck the notes away',
  /** Read out when N or Esc closes them (D-178). */
  closed: 'Notes closed',
} as const

export interface NotesButtonView {
  /** Its spoken name. */
  readonly name: string
  readonly tooltip: string
}

export function notesButton({ open, written, shortcutsOn }: { readonly open: boolean; readonly written: boolean; readonly shortcutsOn: boolean }): NotesButtonView {
  return { name: written ? NOTES_WORDS.written : NOTES_WORDS.notes, tooltip: `${open ? NOTES_WORDS.close : NOTES_WORDS.open}${shortcutsOn ? ' (N)' : ''}` }
}

/**
 * How much of the paper shows: all of it, its edge because there is a note, or
 * nothing. Never while the presets are out from under the card: the two are
 * never open together, and the edge waits until they are closed.
 */
export type PaperShows = 'open' | 'edge' | 'nothing'

export function paperShows({ open, written, presetsOpen }: { readonly open: boolean; readonly written: boolean; readonly presetsOpen: boolean }): PaperShows {
  if (presetsOpen) {
    return 'nothing'
  }
  return open ? 'open' : written ? 'edge' : 'nothing'
}

export type NotesEvent =
  /** The Notes button, or N. */
  | { readonly type: 'toggle'; readonly by: 'press' | 'key' }
  /** Esc with the cursor in the note. */
  | { readonly type: 'escape' }
  /** Esc anywhere else, with nothing else to close first. */
  | { readonly type: 'close' }
  /** The presets slide out. */
  | { readonly type: 'presets_opened' }

export interface NotesStep {
  readonly open: boolean
  /**
   * Where keyboard focus goes: the end of the note, the main button, the Notes
   * button, or nowhere else. `preset_name_from_note`: the preset's name, only
   * if the cursor is in the note, which closes.
   */
  readonly focus: 'note' | 'primary' | 'button' | 'preset_name_from_note' | null
  /**
   * What is read out: only that a key closed the notes (D-178). Opening them
   * moves the cursor into the field, whose name is read; the button says by
   * itself whether they are open; and E says that the presets are.
   */
  readonly says: string | null
}

/** What an event does to the paper. One thing at a time: Esc leaves the note first, and closes the paper after that. */
export function notesStep(open: boolean, event: NotesEvent): NotesStep {
  switch (event.type) {
    case 'toggle':
      if (!open) {
        return { open: true, focus: 'note', says: null }
      }
      return event.by === 'press' ? { open: false, focus: 'button', says: null } : { open: false, focus: null, says: NOTES_WORDS.closed }
    case 'escape':
      return { open, focus: 'primary', says: null }
    case 'close':
      return { open: false, focus: null, says: NOTES_WORDS.closed }
    case 'presets_opened':
      return { open: false, focus: 'preset_name_from_note', says: null }
  }
}
