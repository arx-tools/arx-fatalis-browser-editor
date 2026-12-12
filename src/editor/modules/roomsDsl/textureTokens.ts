import { offsetLinesOf } from '../editorText/lines.ts'

/**
 * The faces of a definition: the words a face line starts with.
 */
const FACE_WORDS = new Set(['floor', 'ceiling', 'wall', 'wall-north', 'wall-east', 'wall-south', 'wall-west'])

/**
 * The sources of a face: the word a face line takes after the face.
 */
const SOURCE_WORDS = new Set(['arx', 'custom', 'off'])

/**
 * One word of a line, with the character range it covers.
 */
export type LineWord = {
  readonly value: string
  /**
   * The first character of the word, from the start of the line.
   */
  readonly from: number
  /**
   * The character after the word, from the start of the line.
   */
  readonly to: number
  /**
   * Whether the word was written between quotes.
   */
  readonly quoted: boolean
}

/**
 * Reads the words of a line of a `.rooms` source.
 *
 * @remarks
 * The lexer of the language reads the words too, but it keeps the value of a quoted word without the quotes and not the
 * place of it: the texture picker needs the range of the word in the text, so the line is read here, with the quotes
 * kept in the range and the `#` of a comment ending it (2026-12-12).
 *
 * @param text The line to read.
 *
 * @returns The words of the line, in order.
 */
export function wordsOfLine(text: string): LineWord[] {
  const words: LineWord[] = []
  let position = 0

  while (position < text.length) {
    while (position < text.length && /\s/u.test(text[position] ?? '')) {
      position = position + 1
    }

    if (position >= text.length || text[position] === '#') {
      break
    }

    const from = position
    let value = ''
    let quoted = false
    const first = text[position] ?? ''

    if (first === '"' || first === "'") {
      quoted = true
      position = position + 1

      while (position < text.length) {
        const character = text[position] ?? ''

        if (character === '\\') {
          value = value + (text[position + 1] ?? '')
          position = position + 2

          continue
        }

        if (character === first) {
          position = position + 1

          break
        }

        value = value + character
        position = position + 1
      }
    } else {
      while (position < text.length && !/\s/u.test(text[position] ?? '') && text[position] !== '#') {
        value = value + (text[position] ?? '')
        position = position + 1
      }
    }

    words.push({ value, from, to: position, quoted })
  }

  return words
}

/**
 * The texture of a face line: the word the picker changes, and the source word before it.
 */
export type TextureToken = {
  /**
   * The offset of the word of the texture (the file name, or the `off`).
   */
  readonly from: number
  /**
   * The offset after the word of the texture.
   */
  readonly to: number
  /**
   * The name of the texture, without the quotes, or `off`.
   */
  readonly name: string
  /**
   * The source of the texture: the word before the name.
   */
  readonly source: 'arx' | 'custom' | 'off'
  /**
   * Whether the word was written between quotes.
   */
  readonly quoted: boolean
  /**
   * The offset of the source word of the line.
   */
  readonly sourceFrom: number
  /**
   * The offset after the source word.
   */
  readonly sourceTo: number
}

/**
 * Reads the textures a `.rooms` source writes, with the place of each.
 *
 * @remarks
 * A face line is a face, a source and the name of a texture: `floor custom forest.bmp`. The picker offers a thumbnail
 * beside the name of each of them, and beside the `off` of a face the level does not paint. The lines are the face
 * lines of the definitions and the `off` lines everywhere (the parser reads the faces inside a `{}` block, and the
 * picker does not care where the line stands).
 *
 * @param source The text of the source.
 *
 * @returns The textures of the source, in the order of the lines.
 */
export function textureTokensOf(source: string): TextureToken[] {
  const tokens: TextureToken[] = []

  for (const line of offsetLinesOf(source)) {
    const words = wordsOfLine(line.text)
    const face = words[0]

    if (face === undefined || !FACE_WORDS.has(face.value)) {
      continue
    }

    const sourceWord = words[1]

    if (sourceWord === undefined || !SOURCE_WORDS.has(sourceWord.value)) {
      continue
    }

    if (sourceWord.value === 'off') {
      tokens.push({
        from: line.start + sourceWord.from,
        to: line.start + sourceWord.to,
        name: 'off',
        source: 'off',
        quoted: sourceWord.quoted,
        sourceFrom: line.start + sourceWord.from,
        sourceTo: line.start + sourceWord.to,
      })

      continue
    }

    // the old form of the level's texture wrote the folder in front of the file (`custom textures <filename>`): the
    // migration reads it, and the picker changes the file, not the folder word (2026-12-11, the owner)
    const legacy = sourceWord.value === 'custom' && words[2]?.value === 'textures'
    let fileIndex = 2

    if (legacy) {
      fileIndex = 3
    }

    const file = words[fileIndex]

    if (file === undefined) {
      continue
    }

    let source: 'arx' | 'custom' = 'custom'

    if (sourceWord.value === 'arx') {
      source = 'arx'
    }

    tokens.push({
      from: line.start + file.from,
      to: line.start + file.to,
      name: file.value,
      source,
      quoted: file.quoted,
      sourceFrom: line.start + sourceWord.from,
      sourceTo: line.start + sourceWord.to,
    })
  }

  return tokens
}

/**
 * The text a texture picker writes for a name.
 *
 * @param name The file name the face line writes.
 *
 * @returns The word to write into the source, quoted when it has a space in it.
 */
export function quotedTextureNameOf(name: string): string {
  if (!/\s/u.test(name)) {
    return name
  }

  return `"${name.replaceAll('"', '\\"')}"`
}
