import { lexRooms, type RoomsLine, type RoomsToken } from './lexer.ts'
import {
  DEFAULT_ROOMS_TEXTURE,
  ROOMS_FACES,
  type RoomsAlignment,
  type RoomsDefinition,
  type RoomsDiagnostic,
  type RoomsDocument,
  type RoomsFace,
  type RoomsOperation,
  type RoomsParseResult,
  type RoomsRoomCommand,
  type RoomsTexture,
} from './types.ts'

/**
 * The words of a definition that name one or more faces of a room.
 */
const FACE_WORDS = new Map<string, readonly RoomsFace[]>([
  ['ceiling', ['ceiling']],
  ['floor', ['floor']],
  ['wall', ['north', 'east', 'south', 'west']],
  ['wall-north', ['north']],
  ['wall-east', ['east']],
  ['wall-south', ['south']],
  ['wall-west', ['west']],
])

/**
 * The words that start an operation of the source.
 *
 * @remarks
 * A line of one of them inside a definition is not a face of the block: the block is missing its closing brace, and it
 * is closed before the operation is read (2026-12-07, the owner).
 */
const TOP_LEVEL_WORDS = new Set(['define', 'room', 'with', 'cursor', 'pragma'])

/**
 * The pattern of a room size: a number of the game's units of zero or more, in whole units or with a fraction of one.
 */
const SIZE_PATTERN = /^\d+(?:\.\d+)?$/u

/**
 * The pattern of an alignment of a room.
 */
const ALIGNMENT_PATTERN = /^[xyz](?:-{0,2}|\+{0,2})$/u

/**
 * The pattern of an offset of a `cursor move`: a number that may be negative.
 */
const OFFSET_PATTERN = /^[+-]?\d+(?:\.\d+)?$/u

/**
 * The pattern of the percentage of the light of a room.
 */
const PERCENTAGE_PATTERN = /^(?<percentage>\d+(?:\.\d+)?)%$/u

/**
 * The pattern of a `scale:` modifier.
 */
const SCALE_PATTERN = /^scale:(?<scale>.+)$/u

/**
 * A definition the parser is reading: the faces it has so far, and whether the document keeps it.
 *
 * @remarks
 * The faces of a block are collected in a map of their own, and the definition goes into the document when the block is
 * closed. A definition whose name is already taken is read into a map the document does not keep, so the rest of the
 * source is still read, and the first definition stays.
 */
type RoomsOpenDefinition = {
  readonly name: string
  readonly line: number
  readonly faces: Map<RoomsFace, RoomsTexture>
  readonly isNew: boolean
  /**
   * The last line of the block the source wrote so far.
   *
   * @remarks
   * A block the source does not close is closed at the next operation or at the end of the source, and the missing
   * brace is reported at this line: the last face line of the block, or its header when it has none (2026-12-07).
   */
  lastLine: number
}

/**
 * The words that adjust the texture of a face, and what they do.
 */
type RoomsModifier = {
  readonly fitX: boolean
  readonly fitY: boolean
  readonly scale: number
}

/**
 * Builds a diagnostic of a token.
 *
 * @param token The token the problem is at.
 * @param message The explanation.
 * @param severity The kind of the problem: an error stops the build, a warning does not (an error by default).
 *
 * @returns The problem, at the place of the token.
 */
function diagnosticOf(
  token: RoomsToken,
  message: string,
  severity: RoomsDiagnostic['severity'] = 'error',
): RoomsDiagnostic {
  return { message, severity, line: token.line, column: token.column, endColumn: token.column + token.value.length }
}

/**
 * Builds a diagnostic of a line, at its first column.
 *
 * @param line The line of the problem.
 * @param message The explanation.
 * @param severity The kind of the problem: an error stops the build, a warning does not (an error by default).
 *
 * @returns The problem, at the first column of the line.
 */
function diagnosticOfLine(
  line: number,
  message: string,
  severity: RoomsDiagnostic['severity'] = 'error',
): RoomsDiagnostic {
  return { message, severity, line, column: 1 }
}

/**
 * A word at the place of a modifier that is a modifier, but not a usable one, and the message of the problem.
 *
 * @remarks
 * The only modifier that can be broken this way is the scale: `scale:` with a number that is zero or not a number. Any
 * other word after the file is not a modifier at all, and the caller reports it at the word (2026-12-07, the owner:
 * anything after the file name that is not a known modifier is underlined).
 */
type RoomsModifierProblem = {
  readonly message: string
}

/**
 * Reads the modifier of a texture.
 *
 * @remarks
 * The modifier is one of `fit-x`, `fit-y`, `stretch` and `scale:<n>`. A `scale:` with a number that is not a positive
 * one is returned as a problem, and the caller reports it at the word: a broken modifier has to point at the word of
 * the source, not at the `arx` of the face.
 *
 * @param token The token to read.
 *
 * @returns The modifier, the problem of a broken scale, or `undefined` when the token is not a modifier.
 */
function modifierOf(token: RoomsToken): RoomsModifier | RoomsModifierProblem | undefined {
  if (token.value === 'fit-x') {
    return { fitX: true, fitY: false, scale: 1 }
  }

  if (token.value === 'fit-y') {
    return { fitX: false, fitY: true, scale: 1 }
  }

  if (token.value === 'stretch') {
    return { fitX: true, fitY: true, scale: 1 }
  }

  const scale = SCALE_PATTERN.exec(token.value)

  if (scale === null) {
    return undefined
  }

  const value = Number.parseFloat(scale.groups?.scale ?? '')

  if (!Number.isFinite(value) || value <= 0) {
    return { message: 'The scale of the texture is not a positive number.' }
  }

  return { fitX: false, fitY: false, scale: value }
}

/**
 * The message of a word that is not a modifier.
 *
 * @param word The word of the source.
 *
 * @returns The sentence the parser reports at the word.
 */
function notAModifierMessageOf(word: string): string {
  return `The word "${word}" is not a modifier: use "fit-x", "fit-y", "stretch" or "scale:<n>".`
}

/**
 * Reads the modifiers of a texture after its file.
 *
 * @remarks
 * A face has one modifier, and it is the first word after its file. A word that is not a modifier is a mistake of the
 * source, and it is reported at the word; a second word is a mistake too, whatever it is, because the format carries one
 * modifier (2026-12-07, the owner).
 *
 * @param tokens The words after the file of the texture.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns The modifier, or `undefined` when a word after the file is not one.
 */
function modifiersOf(tokens: readonly RoomsToken[], diagnostics: RoomsDiagnostic[]): RoomsModifier | undefined {
  const first = tokens[0]

  if (first === undefined) {
    return { fitX: false, fitY: false, scale: 1 }
  }

  const modifier = modifierOf(first)

  if (modifier === undefined) {
    diagnostics.push(diagnosticOf(first, notAModifierMessageOf(first.value)))

    return undefined
  }

  if ('message' in modifier) {
    diagnostics.push(diagnosticOf(first, modifier.message))

    return undefined
  }

  const second = tokens[1]

  if (second !== undefined) {
    diagnostics.push(
      diagnosticOf(second, `The texture takes one modifier, and "${second.value}" is a second one.`, 'warning'),
    )

    return undefined
  }

  return modifier
}

/**
 * Reads the texture of a `custom` face: the file, and the modifier.
 *
 * @remarks
 * The file of `custom` is one word (2026-12-10, the owner: the source carries no folder, the export puts the file where
 * the game reads it). The format of before wrote the folder in front of the file (`custom textures <filename>`), and
 * that word is read and left out, so the sources of the old projects keep working; the parser knows the known
 * modifiers, so it takes the last word as the modifier and the words before it as the file. A word after the file that
 * is not a modifier is reported at the word (2026-12-07, the owner).
 *
 * @param source The word `custom`.
 * @param afterCustom The words after it.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns The texture, or `undefined` when the line is wrong.
 */
function customTextureOf(
  source: RoomsToken,
  afterCustom: readonly RoomsToken[],
  diagnostics: RoomsDiagnostic[],
): RoomsTexture | undefined {
  const last = afterCustom.at(-1)

  if (last === undefined) {
    diagnostics.push(diagnosticOf(source, 'The word "custom" takes a file name.'))

    return undefined
  }

  let fileWords = afterCustom.slice(0, 2)
  let modifierTokens: readonly RoomsToken[] = []
  const candidate = modifierOf(last)

  if (candidate !== undefined && !('message' in candidate)) {
    fileWords = afterCustom.slice(0, -1)
    modifierTokens = [last]
  } else if (candidate !== undefined && 'message' in candidate) {
    // the scale is a modifier, not a file word: it is broken, and the word before it is the file
    if (afterCustom.length >= 2) {
      diagnostics.push(diagnosticOf(last, candidate.message))

      return undefined
    }
  } else if (afterCustom.length > 2) {
    const extra = afterCustom[2]

    if (extra !== undefined) {
      diagnostics.push(diagnosticOf(extra, notAModifierMessageOf(extra.value)))

      return undefined
    }
  }

  if (fileWords.length !== 1 && fileWords.length !== 2) {
    diagnostics.push(diagnosticOf(source, 'The word "custom" takes a file name.'))

    return undefined
  }

  const filename = fileWords.at(-1)

  if (filename === undefined) {
    return undefined
  }

  if (filename.value === '') {
    diagnostics.push(diagnosticOf(filename, 'The file name of the texture is empty.'))

    return undefined
  }

  const modifier = modifiersOf(modifierTokens, diagnostics)

  if (modifier === undefined) {
    return undefined
  }

  // the two word form is the folder of the old format: the file is the last word, and the folder is left out
  return { filename: filename.value, source: 'custom', ...modifier }
}

/**
 * Reads the texture of one face of a definition.
 *
 * @remarks
 * The words of a texture are the face, the source of the file and the file: `off` (no polygon), `arx <filename>` (a
 * texture of the game), or `custom <filename>` (a texture of the project, in the folder the export writes it to). The
 * modifier of the old format comes after the file. A filename with a space is a quoted word, so the lexer has one token
 * for it. The old `custom textures <filename>` form is still read (the folder word is left out).
 *
 * The file of `arx` is one word, so every word after it is a modifier: the first one that is not is reported at the word
 * (2026-12-07, the owner: anything after the file name that is not a known modifier is underlined). The file of
 * `custom` is one word, but the old format wrote a second one before it, so the parser takes the words before a known
 * modifier as the file, and the last of them is the file name.
 *
 * @param tokens The tokens of the line: the face first, the texture after it.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns The texture, `off` for a face the definition removes, or `undefined` when the line is wrong.
 */
function textureOf(tokens: readonly RoomsToken[], diagnostics: RoomsDiagnostic[]): RoomsTexture | 'off' | undefined {
  const face = tokens[0]

  if (face === undefined) {
    return undefined
  }

  const words = tokens.slice(1)

  if (words.length === 0) {
    diagnostics.push(diagnosticOf(face, 'The face has no texture: name "off", "arx" or "custom".'))

    return undefined
  }

  const first = words[0]

  if (first.value === 'off') {
    const extra = words[1]

    if (extra !== undefined) {
      diagnostics.push(diagnosticOf(extra, 'The word "off" takes no other word after it.'))

      return undefined
    }

    return 'off'
  }

  if (first.value === 'arx') {
    const filename = words[1]

    if (filename === undefined) {
      diagnostics.push(diagnosticOf(first, 'The word "arx" takes exactly one file name.'))

      return undefined
    }

    if (filename.value === '') {
      diagnostics.push(diagnosticOf(filename, 'The file name of the texture is empty.'))

      return undefined
    }

    const modifier = modifiersOf(words.slice(2), diagnostics)

    if (modifier === undefined) {
      return undefined
    }

    return { filename: filename.value, source: 'arx', ...modifier }
  }

  if (first.value === 'custom') {
    return customTextureOf(first, words.slice(1), diagnostics)
  }

  diagnostics.push(
    diagnosticOf(first, `The texture source "${first.value}" is not known: use "off", "arx" or "custom".`),
  )

  return undefined
}

/**
 * Reads a room size of a token.
 *
 * @param token The token to read.
 *
 * @returns The size, or `undefined` when the token is not one.
 */
function sizeOf(token: RoomsToken): number | undefined {
  if (!SIZE_PATTERN.test(token.value)) {
    return undefined
  }

  const value = Number.parseFloat(token.value)

  if (!Number.isFinite(value) || value < 0) {
    return undefined
  }

  return value
}

/**
 * Reads the offset of a `cursor move`: a number that may be negative, so a source can step back.
 *
 * @param token The token to read.
 *
 * @returns The offset, or `undefined` when the token is not a number.
 */
function offsetOf(token: RoomsToken): number | undefined {
  if (!OFFSET_PATTERN.test(token.value)) {
    return undefined
  }

  const value = Number.parseFloat(token.value)

  if (!Number.isFinite(value)) {
    return undefined
  }

  return value
}

/**
 * Reads the alignment of a token.
 *
 * @param token The token to read.
 *
 * @returns The alignment, or `undefined` when the token is not one.
 */
function alignmentOf(token: RoomsToken): RoomsAlignment | undefined {
  if (!ALIGNMENT_PATTERN.test(token.value)) {
    return undefined
  }

  return token.value as RoomsAlignment
}

/**
 * The value a `$name` of a source stands for: the tokens of its definition.
 */
type RoomsVariables = Map<string, readonly RoomsToken[]>

/**
 * Reads the name a variable definition line defines.
 *
 * @remarks
 * A line defines a variable when it starts with a `$name` and the token after it is the `=`: the rest of the line is
 * the value. The value is a list of tokens, so a variable can stand for an alignment, a brightness or a whole texture of
 * a face, not only for a number.
 *
 * @param line The line to read.
 *
 * @returns The name without the dollar sign, or `undefined` when the line is not a definition.
 */
function variableNameOf(line: RoomsLine): string | undefined {
  const name = line.tokens[0]
  const equals = line.tokens[1]

  if (name === undefined || equals === undefined) {
    return undefined
  }

  if (!name.value.startsWith('$') || equals.value !== '=') {
    return undefined
  }

  return name.value.slice(1)
}

/**
 * Reads a variable definition of a source.
 *
 * @param line The line of the definition.
 * @param variables The variables of the source so far.
 * @param diagnostics The collector of the problems of the source.
 */
function defineVariableOf(line: RoomsLine, variables: RoomsVariables, diagnostics: RoomsDiagnostic[]): void {
  const nameToken = line.tokens[0]
  const equals = line.tokens[1]
  const value = line.tokens.slice(2)
  const name = variableNameOf(line) ?? ''

  if (nameToken === undefined || equals === undefined) {
    return
  }

  if (name === '') {
    diagnostics.push(diagnosticOf(nameToken, 'The variable has no name.'))

    return
  }

  if (value.length === 0) {
    diagnostics.push(diagnosticOf(equals, `The variable "${name}" has no value.`))

    return
  }

  if (variables.has(name)) {
    diagnostics.push(diagnosticOf(nameToken, `The variable "${name}" is already defined.`))

    return
  }

  const resolved: RoomsToken[] = []

  for (const token of value) {
    if (!token.value.startsWith('$')) {
      resolved.push(token)

      continue
    }

    const parts = variables.get(token.value.slice(1))

    if (parts === undefined) {
      diagnostics.push(diagnosticOf(token, `The variable "${token.value}" is not known.`))

      return
    }

    resolved.push(...parts)
  }

  variables.set(name, resolved)
}

/**
 * Replaces the variables of a line with their values.
 *
 * @remarks
 * The substitution is at the level of the tokens: every `$name` word becomes the tokens of its definition, with the
 * place of the word it stands for, so a diagnostic of the line points at the text the author wrote.
 *
 * @param line The line to read.
 * @param variables The variables of the source so far.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns The line with its variables resolved, or `undefined` when one of them is not known.
 */
function substitutedLineOf(
  line: RoomsLine,
  variables: RoomsVariables,
  diagnostics: RoomsDiagnostic[],
): RoomsLine | undefined {
  const tokens: RoomsToken[] = []
  let failed = false

  for (const token of line.tokens) {
    if (!token.value.startsWith('$')) {
      tokens.push(token)

      continue
    }

    const parts = variables.get(token.value.slice(1))

    if (parts === undefined) {
      diagnostics.push(diagnosticOf(token, `The variable "${token.value}" is not known.`))
      failed = true

      continue
    }

    for (const part of parts) {
      tokens.push({ type: part.type, value: part.value, line: token.line, column: token.column })
    }
  }

  if (failed) {
    return undefined
  }

  return { line: line.line, tokens }
}

/**
 * Reads a `cursor` line.
 *
 * @remarks
 * `cursor save <name>` keeps the state of the cursor, `cursor restore <name>` goes back to it, and `cursor move <x> <y>
 * <z> [alignments...]` steps the cursor by a room that has no geometry, so a source can place a room in between two
 * others without a texture (the #27 of the old generator).
 *
 * @param line The line to read.
 * @param operations The operations of the document so far.
 * @param diagnostics The collector of the problems of the source.
 * @param saves The names the source has saved so far.
 */
function readCursor(
  line: RoomsLine,
  operations: RoomsOperation[],
  diagnostics: RoomsDiagnostic[],
  saves: Set<string>,
): void {
  const action = line.tokens[1]

  if (action === undefined) {
    diagnostics.push(
      diagnosticOfLine(line.line, 'Invalid cursor line: missing "save", "restore" or "move" after "cursor".'),
    )

    return
  }

  const actionName = action.value

  if (actionName === 'save' || actionName === 'restore') {
    const name = line.tokens[2]
    const extra = line.tokens[3]

    if (name === undefined || name.value === '') {
      diagnostics.push(diagnosticOf(action, `The "cursor ${actionName}" needs a name.`))

      return
    }

    if (extra !== undefined) {
      diagnostics.push(diagnosticOf(extra, `The "cursor ${actionName}" takes one name.`))

      return
    }

    if (actionName === 'save') {
      saves.add(name.value)
    } else if (!saves.has(name.value)) {
      diagnostics.push(diagnosticOf(name, `The cursor has no saved position "${name.value}".`, 'warning'))
    }

    operations.push({ type: 'cursor', action: actionName, name: name.value, line: line.line })

    return
  }

  if (actionName !== 'move') {
    diagnostics.push(diagnosticOf(action, `The cursor "${actionName}" is not known: use "save", "restore" or "move".`))

    return
  }

  const x = line.tokens[2]
  const y = line.tokens[3]
  const z = line.tokens[4]
  const extra = line.tokens[5]

  const missing = [
    { name: 'x offset', present: x !== undefined },
    { name: 'y offset', present: y !== undefined },
    { name: 'z offset', present: z !== undefined },
  ]
    .filter((part) => {
      return !part.present
    })
    .map((part) => {
      return part.name
    })

  if (missing.length > 0) {
    diagnostics.push(diagnosticOf(action, `The "cursor move" is missing: ${missing.join(', ')}.`))

    return
  }

  if (x === undefined || y === undefined || z === undefined) {
    return
  }

  if (extra !== undefined) {
    diagnostics.push(diagnosticOf(extra, 'The "cursor move" takes three offsets, and nothing else.'))

    return
  }

  const values: number[] = []

  for (const token of [x, y, z]) {
    const value = offsetOf(token)

    if (value === undefined) {
      diagnostics.push(diagnosticOf(token, `The offset "${token.value}" is not a number.`))
    } else {
      values.push(value)
    }
  }

  if (values.length !== 3) {
    return
  }

  const [dx, dy, dz] = values as [number, number, number]

  operations.push({ type: 'cursor-move', offset: { x: dx, y: dy, z: dz }, line: line.line })
}

/**
 * Reads a `define` line.
 *
 * @remarks
 * The line is `define <name> {`, and the block of the definition follows it. A name that is already defined is an
 * error: the first definition stays, and the lines of the second one are read into a definition that the document does
 * not keep, so the rest of the source is still read.
 *
 * A line without the opening brace is a missing token, not a shape of the block: the problem names the brace, and the
 * block whose body follows is read all the same, so the faces of a source with one mistake are still there (2026-12-07,
 * the owner). The next line decides whether the body follows: a face line or a closing brace means the block starts at
 * the next line.
 *
 * @param line The line to read.
 * @param definitions The definitions of the document so far.
 * @param diagnostics The collector of the problems of the source.
 * @param nextLine The next line of the source, when there is one: the lookahead of the missing brace.
 *
 * @returns The open block, or `undefined` when the line is not a definition.
 */
function defineBlockOf(
  line: RoomsLine,
  definitions: Map<string, RoomsDefinition>,
  diagnostics: RoomsDiagnostic[],
  nextLine: RoomsLine | undefined,
): RoomsOpenDefinition | undefined {
  const [keyword, name, brace] = line.tokens

  if (keyword === undefined || name === undefined) {
    diagnostics.push(diagnosticOfLine(line.line, 'The "define" needs a name.'))

    return undefined
  }

  if (name.value === '') {
    diagnostics.push(diagnosticOf(name, 'The name of the definition is empty.'))

    return undefined
  }

  const faces = new Map<RoomsFace, RoomsTexture>()

  for (const face of ROOMS_FACES) {
    faces.set(face, DEFAULT_ROOMS_TEXTURE)
  }

  const isBlockStart = brace?.type === 'brace-open' && line.tokens.length === 3
  const next = nextLine?.tokens[0]
  const nextStartsBlock = next !== undefined && (FACE_WORDS.has(next.value) || next.type === 'brace-close')

  // the name is the mistake of a duplicate, whatever shape the rest of the line has: a block with the same name has
  // already been read, and the lines of this one are not kept (2026-12-07, the owner: `define window {}` is a
  // duplicate first, not a line that does not start like a block)
  if (definitions.has(name.value)) {
    diagnostics.push(
      diagnosticOf(
        name,
        `Duplicate definition: a define block with the same name "${name.value}" is already defined.`,
        'warning',
      ),
    )

    if (isBlockStart || (nextStartsBlock && brace === undefined && line.tokens.length === 2)) {
      return { name: name.value, line: line.line, faces, isNew: false, lastLine: line.line }
    }

    return undefined
  }

  if (isBlockStart) {
    return { name: name.value, line: line.line, faces, isNew: true, lastLine: line.line }
  }

  if (brace === undefined) {
    // the opening brace is the missing token: a block whose body follows is read without it, so the faces are kept and
    // the mistake does not cascade through every line of the block (2026-12-07, the owner)
    diagnostics.push(diagnosticOf(name, 'Invalid define block: missing "{" (opening curly bracket).'))

    if (nextStartsBlock && line.tokens.length === 2) {
      return { name: name.value, line: line.line, faces, isNew: true, lastLine: line.line }
    }

    return undefined
  }

  diagnostics.push(diagnosticOf(name, 'Invalid define block: the opening "{" has to be the last token of the line.'))

  return undefined
}

/**
 * Closes a definition the source did not close.
 *
 * @remarks
 * The block is closed at the next operation or at the end of the source; the faces read so far stay, and the missing
 * brace is reported at the last line of the block. A duplicate block is not kept, as at its normal close (2026-12-07).
 *
 * @param block The block the source did not close.
 * @param definitions The definitions of the document.
 * @param diagnostics The collector of the problems of the source.
 */
function closeOpenDefinition(
  block: RoomsOpenDefinition,
  definitions: Map<string, RoomsDefinition>,
  diagnostics: RoomsDiagnostic[],
): void {
  diagnostics.push(diagnosticOfLine(block.lastLine, 'Invalid define block: missing "}" (closing curly bracket).'))

  if (block.isNew) {
    definitions.set(block.name, { name: block.name, faces: block.faces })
  }
}

/**
 * Reads one line of a definition.
 *
 * @param line The line to read.
 * @param faces The faces of the definition, so far.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns True when the line closed the block.
 */
function readDefinitionLine(
  line: RoomsLine,
  faces: Map<RoomsFace, RoomsTexture>,
  diagnostics: RoomsDiagnostic[],
): boolean {
  const [first] = line.tokens

  if (first === undefined) {
    return false
  }

  if (first.type === 'brace-close') {
    if (line.tokens.length !== 1) {
      diagnostics.push(diagnosticOf(first, 'The closing brace of a definition stands alone on its line.'))
    }

    return true
  }

  if (first.type !== 'word') {
    diagnostics.push(diagnosticOf(first, 'The line of a definition is a face of the room.'))

    return false
  }

  const roomFaces = FACE_WORDS.get(first.value)

  if (roomFaces === undefined) {
    diagnostics.push(
      diagnosticOf(
        first,
        `The word "${first.value}" is not a face of a room: use "floor", "ceiling", "wall" or "wall-<direction>".`,
      ),
    )

    return false
  }

  const texture = textureOf(line.tokens, diagnostics)

  if (texture === undefined) {
    return false
  }

  for (const face of roomFaces) {
    if (texture === 'off') {
      faces.delete(face)
    } else {
      faces.set(face, texture)
    }
  }

  return false
}

/**
 * Reads the next line of an open definition.
 *
 * @remarks
 * A line of an operation closes the block the source did not close: the block's faces stay, the missing brace is
 * reported at its last line, and the caller reads the operation on its own. Any other line is a face of the block, or
 * the closing brace of it (2026-12-07, the owner).
 *
 * @param block The block the line belongs to.
 * @param line The face, the closing brace, or the operation that ends the block.
 * @param definitions The definitions of the document.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns The block after the line (undefined when it closed), and whether the loop goes on to the next line.
 */
function readBlockLineOf(
  block: RoomsOpenDefinition,
  line: RoomsLine,
  definitions: Map<string, RoomsDefinition>,
  diagnostics: RoomsDiagnostic[],
): { readonly block: RoomsOpenDefinition | undefined; readonly next: boolean } {
  const [first] = line.tokens

  if (first?.type === 'word' && TOP_LEVEL_WORDS.has(first.value)) {
    closeOpenDefinition(block, definitions, diagnostics)

    return { block: undefined, next: false }
  }

  const closed = readDefinitionLine(line, block.faces, diagnostics)

  if (closed) {
    if (block.isNew) {
      definitions.set(block.name, { name: block.name, faces: block.faces })
    }

    return { block: undefined, next: true }
  }

  block.lastLine = line.line

  return { block, next: true }
}

/**
 * Reads a `room add` or a `room remove` line.
 *
 * @remarks
 * The two commands place a box of a definition the same way: the sizes, the definition and the alignments are the same,
 * and only the effect on the level differs (a room of its own, or a cut of the room before it). A `room remove` needs a
 * room before it, because there is nothing to cut otherwise.
 *
 * @param line The line to read.
 * @param operations The operations of the document so far.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns The command with the column of its definition, or `undefined` when the line is wrong.
 */
function roomOf(
  line: RoomsLine,
  operations: RoomsOperation[],
  diagnostics: RoomsDiagnostic[],
): { readonly operation: RoomsRoomCommand; readonly column: number } | undefined {
  const [, command, x, y, z, definition] = line.tokens

  if (command === undefined) {
    diagnostics.push(diagnosticOfLine(line.line, 'Invalid room line: missing "add" or "remove" after "room".'))

    return undefined
  }

  if (command.value !== 'add' && command.value !== 'remove') {
    diagnostics.push(
      diagnosticOf(
        command,
        `Invalid room line: the word after "room" is "${command.value}", and the command starts with "add" or "remove".`,
      ),
    )

    return undefined
  }

  if (
    command.value === 'remove' &&
    operations.every((operation) => {
      return operation.type !== 'room'
    })
  ) {
    diagnostics.push(diagnosticOf(command, 'The "room remove" needs a room before it.'))

    return undefined
  }

  const missing = [
    { name: 'x size', present: x !== undefined },
    { name: 'y size', present: y !== undefined },
    { name: 'z size', present: z !== undefined },
    { name: 'definition name', present: definition !== undefined },
  ]
    .filter((part) => {
      return !part.present
    })
    .map((part) => {
      return part.name
    })

  if (missing.length > 0) {
    diagnostics.push(diagnosticOf(command, `The "room ${command.value}" is missing: ${missing.join(', ')}.`))

    return undefined
  }

  if (x === undefined || y === undefined || z === undefined || definition === undefined) {
    return undefined
  }

  const values: number[] = []

  for (const token of [x, y, z]) {
    const value = sizeOf(token)

    if (value === undefined) {
      diagnostics.push(diagnosticOf(token, `The size "${token.value}" is not a length of zero or more.`))
    } else {
      values.push(value)
    }
  }

  if (values.length !== 3) {
    return undefined
  }

  const [width, height, depth] = values as [number, number, number]
  const alignments: RoomsAlignment[] = []

  for (const token of line.tokens.slice(6)) {
    const alignment = alignmentOf(token)

    if (alignment === undefined) {
      diagnostics.push(
        diagnosticOf(token, `The alignment "${token.value}" is not known: use an axis (x, y, z) and 0 to 2 signs.`),
      )
    } else {
      alignments.push(alignment)
    }
  }

  if (definition.value === '') {
    diagnostics.push(diagnosticOf(definition, 'The room has no definition.'))

    return undefined
  }

  if (command.value === 'add') {
    const operation: RoomsRoomCommand = {
      type: 'room',
      size: { x: width, y: height, z: depth },
      definition: definition.value,
      alignments,
      line: line.line,
    }

    operations.push(operation)

    return { operation, column: definition.column }
  }

  const operation: RoomsRoomCommand = {
    type: 'room-remove',
    size: { x: width, y: height, z: depth },
    definition: definition.value,
    alignments,
    line: line.line,
  }

  operations.push(operation)

  return { operation, column: definition.column }
}

/**
 * Reads a `with light` line.
 *
 * @param line The line to read.
 * @param operations The operations of the document so far.
 * @param diagnostics The collector of the problems of the source.
 */
function readLight(line: RoomsLine, operations: RoomsOperation[], diagnostics: RoomsDiagnostic[]): void {
  const [, light, brightness] = line.tokens

  if (light?.value !== 'light') {
    diagnostics.push(diagnosticOfLine(line.line, 'The "with" needs the word "light".'))

    return
  }

  if (line.tokens.length > 3) {
    diagnostics.push(diagnosticOf(light, 'The "with light" takes one brightness, or none.'))

    return
  }

  let intensity = 1

  if (brightness !== undefined) {
    if (brightness.value === 'dim') {
      intensity = 0.5
    } else {
      const percentage = PERCENTAGE_PATTERN.exec(brightness.value)
      let value = Number.NaN

      if (percentage !== null) {
        value = Number.parseFloat(percentage.groups?.percentage ?? '')
      }

      if (!Number.isFinite(value) || value < 0 || value > 100) {
        diagnostics.push(
          diagnosticOf(brightness, 'Invalid brightness level: use "dim" or a value between 0% and 100%.'),
        )

        return
      }

      intensity = value / 100
    }
  }

  const hasRoom = operations.some((operation) => {
    return operation.type === 'room'
  })

  if (!hasRoom) {
    diagnostics.push(diagnosticOf(light, 'The light needs a room before it.'))

    return
  }

  operations.push({ type: 'light', brightness: intensity, line: line.line })
}

/**
 * Reads the value of a tile size pragma: a whole number from one to a hundred.
 *
 * @param value The text of the value.
 * @param line The line of the pragma.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns The tile size, or `undefined` when the value is not one.
 */
function tileSizeValueOf(value: string, line: number, diagnostics: RoomsDiagnostic[]): number | undefined {
  const size = Number(value)

  if (!Number.isSafeInteger(size) || size < 1 || size > 100) {
    diagnostics.push(diagnosticOfLine(line, `The tile size "${value}" is not a whole number between 1 and 100.`))

    return undefined
  }

  return size
}

/**
 * Reads a `pragma tile-size` line.
 *
 * @param line The line to read.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns The tile size of the line, or `undefined` when the line is not a tile size pragma.
 */
function tileSizeOfLine(line: RoomsLine, diagnostics: RoomsDiagnostic[]): number | undefined {
  const name = line.tokens[1]
  const value = line.tokens[2]
  const extra = line.tokens[3]

  if (name === undefined) {
    diagnostics.push(diagnosticOfLine(line.line, 'The pragma has no name.'))

    return undefined
  }

  if (name.value !== 'tile-size' && name.value !== 'tilesize') {
    diagnostics.push(diagnosticOfLine(line.line, `The pragma "${name.value}" is not known: use "tile-size".`))

    return undefined
  }

  if (value === undefined) {
    diagnostics.push(diagnosticOfLine(line.line, 'The "tile-size" pragma needs a number.'))

    return undefined
  }

  if (extra !== undefined) {
    diagnostics.push(diagnosticOfLine(line.line, 'The "tile-size" pragma takes one number.'))

    return undefined
  }

  return tileSizeValueOf(value.value, line.line, diagnostics)
}

/**
 * Drops the rooms of a definition the source does not have, and reports them at their places.
 *
 * @param operations The operations of the source.
 * @param unresolved The rooms with their definition, and the column of the name.
 * @param definitions The definitions of the document.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns The operations that stay: the rooms of the default definition and of the ones the source defines.
 */
function resolvedOperationsOf(
  operations: readonly RoomsOperation[],
  unresolved: ReadonlyArray<{
    readonly operation: RoomsRoomCommand
    readonly column: number
  }>,
  definitions: ReadonlyMap<string, RoomsDefinition>,
  diagnostics: RoomsDiagnostic[],
): RoomsOperation[] {
  const dropped = new Set<RoomsOperation>()

  for (const record of unresolved) {
    if (record.operation.definition === 'default' || definitions.has(record.operation.definition)) {
      continue
    }

    diagnostics.push({
      message: `The definition "${record.operation.definition}" is not known.`,
      severity: 'error',
      line: record.operation.line,
      column: record.column,
      endColumn: record.column + record.operation.definition.length,
    })
    dropped.add(record.operation)
  }

  return operations.filter((operation) => {
    return !dropped.has(operation)
  })
}

/**
 * What the one pass of the parser reads while it walks the source.
 */
type ParseContext = {
  /**
   * The problems found so far.
   */
  readonly diagnostics: RoomsDiagnostic[]
  /**
   * The definitions of the source, by their name.
   */
  readonly definitions: Map<string, RoomsDefinition>
  /**
   * The operations of the rooms and the cuts, in the order of the source.
   */
  readonly operations: RoomsOperation[]
  /**
   * The variables of the source.
   */
  readonly variables: RoomsVariables
  /**
   * The names saved by the `cursor` commands.
   */
  readonly saves: Set<string>
  /**
   * The room commands whose definition is not known yet.
   */
  readonly unresolved: Array<{ readonly operation: RoomsRoomCommand; readonly column: number }>
  /**
   * The tile size of the `pragma`, or `undefined` when the source does not name one.
   */
  tileSize: number | undefined
  /**
   * The definition that is open at the end of the lines read so far.
   */
  block: RoomsOpenDefinition | undefined
}

/**
 * The message of a command the source does not know.
 *
 * @param command The command the source wrote.
 *
 * @returns The message of the diagnostic.
 */
function unknownCommandOf(command: string): string {
  return `The command "${command}" is not known: use "define", "room", "with", "cursor" or "pragma".`
}

/**
 * Reads one command line that is not inside an open definition.
 *
 * @param line The source line that holds the command.
 * @param context What the parser reads.
 * @param nextLine The line after it, for the `define` header.
 */
function readCommandOf(line: RoomsLine, context: ParseContext, nextLine: RoomsLine | undefined): void {
  const [keyword] = line.tokens

  if (keyword === undefined) {
    return
  }

  if (keyword.type === 'brace-close') {
    context.diagnostics.push(diagnosticOf(keyword, 'The closing brace of a definition has no definition to close.'))

    return
  }

  if (keyword.type !== 'word') {
    context.diagnostics.push(diagnosticOf(keyword, unknownCommandOf(keyword.value)))

    return
  }

  if (keyword.value === 'define') {
    context.block = defineBlockOf(line, context.definitions, context.diagnostics, nextLine)

    return
  }

  if (keyword.value === 'room') {
    const room = roomOf(line, context.operations, context.diagnostics)

    if (room !== undefined) {
      context.unresolved.push({ operation: room.operation, column: room.column })
    }

    return
  }

  if (keyword.value === 'with') {
    readLight(line, context.operations, context.diagnostics)

    return
  }

  if (keyword.value === 'cursor') {
    readCursor(line, context.operations, context.diagnostics, context.saves)

    return
  }

  if (keyword.value === 'pragma') {
    const value = tileSizeOfLine(line, context.diagnostics)

    if (value !== undefined) {
      context.tileSize = value
    }

    return
  }

  context.diagnostics.push(diagnosticOf(keyword, unknownCommandOf(keyword.value)))
}

/**
 * Reads a `.rooms` source.
 *
 * @remarks
 * The source is read in one pass, and the definitions are resolved at the end: a room can name a definition that the
 * source writes after it. A room with an unknown definition is reported and left out of the document, so the builder
 * never sees one. The diagnostics are in the order they were found, and a source with one is not a level.
 *
 * @param source The text of the source.
 *
 * @returns The document, and the problems that keep it from being a level.
 */
export function parseRooms(source: string): RoomsParseResult {
  const lexed = lexRooms(source)
  const context: ParseContext = {
    diagnostics: [...lexed.diagnostics],
    definitions: new Map(),
    operations: [],
    variables: new Map(),
    saves: new Set(),
    unresolved: [],
    tileSize: undefined,
    block: undefined,
  }

  for (let index = 0; index < lexed.lines.length; index = index + 1) {
    const rawLine = lexed.lines[index]

    if (rawLine === undefined) {
      continue
    }

    if (context.block === undefined && variableNameOf(rawLine) !== undefined) {
      defineVariableOf(rawLine, context.variables, context.diagnostics)

      continue
    }

    const line = substitutedLineOf(rawLine, context.variables, context.diagnostics)

    if (line === undefined) {
      continue
    }

    if (context.block !== undefined) {
      const step = readBlockLineOf(context.block, line, context.definitions, context.diagnostics)

      context.block = step.block

      if (step.next) {
        continue
      }
    }

    readCommandOf(line, context, lexed.lines[index + 1])
  }

  if (context.block !== undefined) {
    closeOpenDefinition(context.block, context.definitions, context.diagnostics)
  }

  let document: RoomsDocument = {
    definitions: context.definitions,
    operations: resolvedOperationsOf(context.operations, context.unresolved, context.definitions, context.diagnostics),
  }

  if (context.tileSize !== undefined) {
    document = { ...document, tileSize: context.tileSize }
  }

  return { document, diagnostics: context.diagnostics }
}
