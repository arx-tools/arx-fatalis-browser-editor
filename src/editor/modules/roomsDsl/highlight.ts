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
  | 'cursor-name'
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
const KEYWORDS =
  'define|room|add|remove|with|light|cursor|save|restore|move|pragma|tile-size|tilesize|floor|ceiling|wall-north|wall-east|wall-south|wall-west|wall'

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
  // a `# pragma` line keeps the `#` as a comment marker, and the words of the pragma stay the words of the language: the
  // tile size of a source is a keyword, not a note (2026-12-07, the owner)
  { kind: 'comment', pattern: /#(?=[\t ]*pragma(?![\w-]))/y },
  { kind: 'comment', pattern: /#[^\n]*/y },
  { kind: 'string', pattern: /"(?:\\.|[^\n"\\])*"?|'(?:\\.|[^\n'\\])*'?/y },
  { kind: 'texture', pattern: new RegExp(`[^\\s(){}]+\\.(?:${IMAGE_EXTENSIONS})(?![\\w-])`, 'iy') },
  { kind: 'modifier', pattern: /scale:\d+(?:\.\d+)?/y },
  { kind: 'modifier', pattern: new RegExp(`(?:${MODIFIERS})(?![\\w-])`, 'y') },
  // the brightness of a `with light` is a parameter of the light, like the modifiers of a face: purple, not a word of the
  // language (2026-12-07, the owner)
  { kind: 'modifier', pattern: /(?<=\bwith[\t ]+light[\t ]+)[^\s#{}]+/y },
  // an alignment is the axis with zero to two signs (`x`, `x-`, `x--`, and the same on `y` and `z`): a bare `x` is an
  // alignment too, which is what the middle of the previous room means (2026-12-07, the owner). It is a token of its
  // own: the `y` at the end of `fit-xy` is the letter of the word, not an alignment
  { kind: 'alignment', pattern: /(?<![\w-])[xyz](?:--|-|\+\+|\+)?(?![\w-])/y },
  { kind: 'variable', pattern: /\$[^\s{}]+/y },
  // the name a `cursor save` or a `cursor restore` keeps: a name of the source, not a word of the language (2026-12-07,
  // the owner: yellow, while the names of the define blocks stay white)
  { kind: 'cursor-name', pattern: /(?<=\bcursor[\t ]+(?:save|restore)[\t ]+)[^\s#{}]+/y },
  // the name of a define block and the definition of a room add are names of the source, not words of the language: a
  // block called `room` stays white, and the `room` of its `room add` lines too (2026-12-07, the owner)
  { kind: 'plain', pattern: /(?<=\bdefine[\t ]+)[^\s#{}]+/y },
  { kind: 'plain', pattern: /(?<=\broom[\t ]+(?:add|remove)[\t ]+\S+[\t ]+\S+[\t ]+\S+[\t ]+)[^\s#{}]+/y },
  // the game's texture names have no extension (`[WOOD]_FLOOR1`), so the word after `arx` is a texture whatever it looks
  // like. A name with an extension is the rule above; the `custom` files are real files, so their extension is there.
  { kind: 'texture', pattern: /(?<=\barx[\t ]+)[^\s#(){}]+/y },
  // a number is a token of its own: a digit inside a name (`FLOOR1`, `MUR01`) is part of the name, and a negative offset
  // (`cursor move -100 ...`) is one number with its sign (2026-12-07, the owner)
  { kind: 'number', pattern: /(?<![\w-])-?\d+(?:\.\d+)?(?![\w-])/y },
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
