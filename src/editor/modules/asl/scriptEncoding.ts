/**
 * The bytes of the characters of ISO 8859-15 that are not the Latin-1 bytes of the same code point.
 */
const SPECIAL_BYTES = new Map<string, number>([
  ['€', 0xa4],
  ['Š', 0xa6],
  ['š', 0xa8],
  ['Ž', 0xb4],
  ['ž', 0xb8],
  ['Œ', 0xbc],
  ['œ', 0xbd],
  ['Ÿ', 0xbe],
])

/**
 * The Latin-1 code points whose bytes carry another character in ISO 8859-15.
 */
const REPLACED_LATIN_1 = new Set([0xa4, 0xa6, 0xa8, 0xb4, 0xb8, 0xbc, 0xbd, 0xbe])

/**
 * Reads the byte of one character in ISO 8859-15.
 *
 * @param character One character of the text.
 *
 * @returns The byte, or `undefined` when ISO 8859-15 has no letter for the character.
 */
export function iso885915ByteOf(character: string): number | undefined {
  const special = SPECIAL_BYTES.get(character)

  if (special !== undefined) {
    return special
  }

  const codePoint = character.codePointAt(0)

  if (codePoint === undefined || codePoint > 0xff || REPLACED_LATIN_1.has(codePoint)) {
    return undefined
  }

  return codePoint
}

/**
 * Encodes a script the way the export writes it: ISO 8859-15, with the line ends of the game.
 *
 * @remarks
 * The editor keeps the text with newlines; the game's files end their lines with carriage return and line feed, so the
 * export puts the two back. A character ISO 8859-15 has no letter for is left out here, and only here: the editor keeps
 * the source the author typed.
 *
 * @param text The source the author edited.
 *
 * @returns The bytes of the file.
 */
export function encodedScriptBytesOf(text: string): Uint8Array {
  const normalized = text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').replaceAll('\n', '\r\n')
  const bytes: number[] = []

  for (const character of normalized) {
    const byte = iso885915ByteOf(character)

    if (byte !== undefined) {
      bytes.push(byte)
    }
  }

  return Uint8Array.from(bytes)
}
