/**
 * Names people give things: presets, tags and tasks (spec 3.6, 3.7, 6.1; D-42,
 * D-91, D-102, D-147). One set of rules for all, so there is one rule to
 * explain and one function to test. Only the longest length differs: a task
 * name's is in validation.ts, with a note's.
 */

/** The longest preset or tag name, in characters, once the spaces at its ends are removed. */
export const NAME_MAX_CHARACTERS = 24

/** A name as it is kept: spaces (and other blank characters) at the ends removed. */
export function trimName(text: string): string {
  return text.trim()
}

/**
 * A name's length in characters (D-91): Unicode code points after NFC
 * normalization. An accented letter is one character, however it was typed,
 * but some emoji are several code points and count as more than one: a flag
 * counts 2, an emoji with a skin tone 2, and a family emoji joined from
 * several people more still.
 */
export function nameLength(name: string): number {
  return [...name.normalize('NFC')].length
}

/** Line breaks a paste can carry. */
const LINE_BREAKS = /\r\n|[\r\n\u2028\u2029]/g

/** The text on one line: each line break becomes a space. */
export function oneLine(text: string): string {
  return text.replace(LINE_BREAKS, ' ')
}

/**
 * What a name's field keeps of what was typed or pasted: one line, cut at
 * `max` characters as nameLength counts them, never refused. The spaces at
 * its ends stay while you type, or no second word could be started; the ones
 * before the name don't count.
 */
export function cutName(text: string, max: number): string {
  const line = oneLine(text)
  const name = line.trimStart()
  if (nameLength(name) <= max) {
    return line
  }
  return line.slice(0, line.length - name.length) + [...name.normalize('NFC')].slice(0, max).join('')
}

/**
 * The form two names are compared in: ends trimmed, one Unicode form, case
 * folded.
 *
 * Its result is stored: a living note is keyed by it (notes.ts, D-147). So a
 * change to what this returns needs a database upgrade step that writes every
 * note again under its new key; without one, notes saved before the change
 * would no longer be found.
 */
export function nameKey(name: string): string {
  // Upper then lower case is close to Unicode case folding: "STRASSE" matches "straße", and a Greek final sigma matches σ.
  return trimName(name).normalize('NFC').toUpperCase().toLowerCase()
}

/**
 * The one comparison for names (D-91; tags reuse it in slice 9): the same
 * name ignoring upper and lower case and the spaces at the ends, so
 * "deep work" and "Deep Work" are the same name. Accents count: "Café" and
 * "Cafe" are different names.
 */
export function sameName(a: string, b: string): boolean {
  return nameKey(a) === nameKey(b)
}

/**
 * Whether `name` contains `text`, compared the same way as sameName (D-101):
 * ignoring upper and lower case and the spaces at the ends of `text`, so
 * "study" finds "AZ-104 Study". The tag picker filters with it.
 */
export function nameIncludes(name: string, text: string): boolean {
  return nameKey(name).includes(nameKey(text))
}

/** Whether `name` starts with `text`, compared the same way: "gar" starts "Garden" (D-191). */
export function nameStartsWith(name: string, text: string): boolean {
  return nameKey(name).startsWith(nameKey(text))
}
