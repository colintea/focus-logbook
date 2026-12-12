/**
 * Names people give things: presets and tags (spec 3.6, 6.1; D-42, D-91,
 * D-102). One set of rules for both, so there is one rule to explain and one
 * function to test.
 */

/** The longest name, in characters, once the spaces at its ends are removed. */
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

/**
 * Whether `name` contains `text`, compared the same way as sameName (D-101):
 * ignoring upper and lower case and the spaces at the ends of `text`, so
 * "study" finds "AZ-104 Study". The tag picker filters with it.
 */
export function nameIncludes(name: string, text: string): boolean {
  return nameKey(name).includes(nameKey(text))
}
