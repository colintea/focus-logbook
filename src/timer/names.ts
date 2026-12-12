/**
 * Names people give things: presets now, tags in slice 9 (spec 3.6, 6.1;
 * D-42, D-91). One set of rules for both, so there is one rule to explain
 * and one function to test.
 */

/** The longest name, in characters, once the spaces at its ends are removed. */
export const NAME_MAX_CHARACTERS = 24

/** A name as it is kept: spaces (and other blank characters) at the ends removed. */
export function trimName(text: string): string {
  return text.trim()
}

/**
 * A name's length in characters as a person counts them: an emoji or an
 * accented letter is one character, however it is encoded.
 */
export function nameLength(name: string): number {
  return [...name.normalize('NFC')].length
}

/** The form two names are compared in: ends trimmed, one Unicode form, case folded. */
function nameKey(name: string): string {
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
