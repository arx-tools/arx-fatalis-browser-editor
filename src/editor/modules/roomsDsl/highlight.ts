/**
 * The kinds of the segments a `.rooms` source is coloured by.
 */
export type RoomsSegmentKind =
  | 'plain'
  | 'comment'
  | 'string'
  | 'number'
  | 'keyword'
  | 'source'
  | 'modifier'
  | 'alignment'
  | 'variable'
  | 'texture'
  | 'brace'

/**
 * A piece of a `.rooms` source, and the colour of it.
 *
 * @remarks
 * The segments cover the source **without a gap and without an overlap**, so the text of them is the text of the source
 * (a test holds it): the field shows the coloured pieces under itself, and a piece that dropped the whitespace between
 * two words would draw the words next to each other.
 */
export type RoomsSegment = {
  readonly text: string
  readonly kind: RoomsSegmentKind
}

/**
 * A rule of the highlighter: the colour of a match and the pattern of it.
 */
type RoomsRule = {
  readonly kind: RoomsSegmentKind
  readonly pattern: RegExp
}

/**
 * The words of the format the highlighter colours as a keyword.
 */
const KEYWORDS = 'define|room|add|with|light|cursor|save|restore|pragma'

/**
 * The words a face names its texture source with.
 */
const SOURCES = 'arx|custom|off'

/**
 * The words of the texture modifiers that are a word of their own.
 */
const MODIFIERS = 'fit-x|fit-y|stretch'

/**
 * The extensions of the images a face can name.
 */
const IMAGE_EXTENSIONS = 'jpe?g|png|bmp|tga|dds|gif'

/**
 * The rules of the highlighter, in the order they are tried at a character.
 *
 * @remarks
 * A comment takes the rest of its line, so it is the first rule: a `#` in a filename is rare, but a `#` in a comment
 * starts a comment wherever it stands. A string is one piece, spaces and all. A texture is a word that ends in an image
 * extension, and it comes before the words of the language: a file called `off.jpg` is a texture, not the word of the
 * face. The patterns are sticky (`y`), so a rule only matches at the character the scan stands on.
 */
const RULES: readonly RoomsRule[] = [
  { kind: 'comment', pattern: /#[^\n]*/y },
  { kind: 'string', pattern: /"(?:\\.|[^\n"\\])*"?|'(?:\\.|[^\n'\\])*'?/y },
  { kind: 'texture', pattern: new RegExp(`[^\\s(){}]+\\.(?:${IMAGE_EXTENSIONS})(?![\\w-])`, 'iy') },
  { kind: 'modifier', pattern: /scale:\d+(?:\.\d+)?/y },
  { kind: 'modifier', pattern: new RegExp(`(?:${MODIFIERS})(?![\\w-])`, 'y') },
  { kind: 'alignment', pattern: /[xyz](?:--|-|\+\+|\+)(?![\w-])/y },
  { kind: 'variable', pattern: /\$[^\s{}]+/y },
  { kind: 'number', pattern: /\d+(?:\.\d+)?/y },
  { kind: 'keyword', pattern: new RegExp(`(?:${KEYWORDS})(?![\\w-])`, 'y') },
  { kind: 'source', pattern: new RegExp(`(?:${SOURCES})(?![\\w-])`, 'y') },
  { kind: 'brace', pattern: /\{|\}/y },
]

/**
 * Reads the segment of a position of the source, when a rule starts there.
 *
 * @param text The source.
 * @param index The character the scan stands on.
 *
 * @returns The colour and the length of the piece, or `undefined` when no rule starts at the character.
 */
function segmentAt(text: string, index: number): RoomsSegment | undefined {
  for (const rule of RULES) {
    rule.pattern.lastIndex = index

    const match = rule.pattern.exec(text)

    if (match !== null && match[0] !== '') {
      return { text: match[0], kind: rule.kind }
    }
  }

  return undefined
}

/**
 * Cuts a `.rooms` source into the pieces the editor colours.
 *
 * @remarks
 * The scan walks the source and hands every character to the rules; the characters no rule takes are one **plain** piece,
 * so the whitespace and the punctuation of the source stay exactly where they are. The source of a level is a few
 * hundred lines, so a scan on every keystroke costs nothing next to the paint of the field.
 *
 * @param text The source of the editor.
 *
 * @returns The pieces, in the order of the source.
 */
export function highlightRooms(text: string): RoomsSegment[] {
  const segments: RoomsSegment[] = []
  let plainStart = 0
  let index = 0

  while (index < text.length) {
    const segment = segmentAt(text, index)

    if (segment === undefined) {
      index = index + 1

      continue
    }

    if (plainStart < index) {
      segments.push({ text: text.slice(plainStart, index), kind: 'plain' })
    }

    segments.push(segment)
    index = index + segment.text.length
    plainStart = index
  }

  if (plainStart < text.length) {
    segments.push({ text: text.slice(plainStart), kind: 'plain' })
  }

  return segments
}
