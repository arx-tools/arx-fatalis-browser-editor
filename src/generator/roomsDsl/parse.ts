import { lexRooms, type RoomsLine, type RoomsToken } from './lexer.ts'
import type {
  RoomsAlignment,
  RoomsDefinition,
  RoomsDiagnostic,
  RoomsDocument,
  RoomsFace,
  RoomsOperation,
  RoomsParseResult,
  RoomsTexture,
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
 * The pattern of a room size: a number of the game's units of zero or more, in whole units or with a fraction of one.
 */
const SIZE_PATTERN = /^\d+(?:\.\d+)?$/u

/**
 * The pattern of an alignment of a room.
 */
const ALIGNMENT_PATTERN = /^[xyz](?:-{0,2}|\+{0,2})$/u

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
 *
 * @returns The problem, at the place of the token.
 */
function diagnosticOf(token: RoomsToken, message: string): RoomsDiagnostic {
  return { message, line: token.line, column: token.column, endColumn: token.column + token.value.length }
}

/**
 * Builds a diagnostic of a line, at its first column.
 *
 * @param line The line of the problem.
 * @param message The explanation.
 *
 * @returns The problem, at the first column of the line.
 */
function diagnosticOfLine(line: number, message: string): RoomsDiagnostic {
  return { message, line, column: 1 }
}

/**
 * Reads the modifier of a texture.
 *
 * @remarks
 * The modifier is the last token of a face line, and it is one of `fit-x`, `fit-y`, `stretch` and `scale:<n>`. A word
 * that only starts like a modifier (a `scale:` without a usable number) is a mistake of the source, not a filename, so
 * it is reported as such.
 *
 * @param token The token to read.
 *
 * @returns The modifier, `invalid` for a broken one, or `undefined` when the token is not a modifier.
 */
function modifierOf(token: RoomsToken): RoomsModifier | 'invalid' | undefined {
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
    return 'invalid'
  }

  return { fitX: false, fitY: false, scale: value }
}

/**
 * Reads the texture of one face of a definition.
 *
 * @remarks
 * The words of a texture are the face, the source of the file and the file: `off` (no polygon), `arx <filename>` (a
 * texture of the game), or `custom <filename>` with the folder of the file in front of it when the source names one
 * (`custom textures <filename>`). The modifier of the old format comes after the file. A filename with a space is a
 * quoted word, so the lexer has one token for it.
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
    if (words.length > 1) {
      diagnostics.push(diagnosticOf(first, 'The word "off" takes no other word after it.'))

      return undefined
    }

    return 'off'
  }

  const last = words.at(-1)

  if (last === undefined) {
    return undefined
  }

  const modifier = modifierOf(last)

  if (modifier === 'invalid') {
    diagnostics.push(diagnosticOf(last, 'The scale of the texture is not a positive number.'))

    return undefined
  }

  let fileWords = words
  let fitX = false
  let fitY = false
  let scale = 1

  if (modifier !== undefined) {
    fileWords = words.slice(0, -1)
    fitX = modifier.fitX
    fitY = modifier.fitY
    scale = modifier.scale
  }

  const sourceWord = fileWords[0] as RoomsToken | undefined

  if (sourceWord === undefined) {
    diagnostics.push(diagnosticOf(last, 'The face has no texture: name "off", "arx" or "custom".'))

    return undefined
  }

  if (sourceWord.value === 'arx') {
    if (fileWords.length !== 2) {
      diagnostics.push(diagnosticOf(sourceWord, 'The word "arx" takes exactly one file name.'))

      return undefined
    }

    const filename = fileWords[1]

    if (filename.value === '') {
      diagnostics.push(diagnosticOf(filename, 'The file name of the texture is empty.'))

      return undefined
    }

    return { filename: filename.value, source: 'arx', fitX, fitY, scale }
  }

  if (sourceWord.value === 'custom') {
    if (fileWords.length !== 2 && fileWords.length !== 3) {
      diagnostics.push(
        diagnosticOf(sourceWord, 'The word "custom" takes a file name, and optionally the folder of the file.'),
      )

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

    if (fileWords.length === 3) {
      const sourcePath = fileWords[1]

      return { filename: filename.value, source: 'custom', sourcePath: sourcePath.value, fitX, fitY, scale }
    }

    return { filename: filename.value, source: 'custom', fitX, fitY, scale }
  }

  diagnostics.push(
    diagnosticOf(sourceWord, `The texture source "${sourceWord.value}" is not known: use "off", "arx" or "custom".`),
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
 * Reads a `define` line.
 *
 * @remarks
 * The line is `define <name> {`, and the block of the definition follows it. A name that is already defined is an
 * error: the first definition stays, and the lines of the second one are read into a definition that the document does
 * not keep, so the rest of the source is still read.
 *
 * @param line The line to read.
 * @param definitions The definitions of the document so far.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns The open block, or `undefined` when the line is not a definition.
 */
function defineBlockOf(
  line: RoomsLine,
  definitions: Map<string, RoomsDefinition>,
  diagnostics: RoomsDiagnostic[],
): RoomsOpenDefinition | undefined {
  const [keyword, name, brace] = line.tokens

  if (keyword === undefined || name === undefined) {
    diagnostics.push(diagnosticOfLine(line.line, 'The "define" needs a name.'))

    return undefined
  }

  if (brace?.type !== 'brace-open' || line.tokens.length !== 3) {
    diagnostics.push(diagnosticOf(name, 'The definition of a room starts as "define <name> {".'))

    return undefined
  }

  if (name.value === '') {
    diagnostics.push(diagnosticOf(name, 'The name of the definition is empty.'))

    return undefined
  }

  if (definitions.has(name.value)) {
    diagnostics.push(diagnosticOf(name, `The definition "${name.value}" is already defined.`))

    return { name: name.value, line: line.line, faces: new Map<RoomsFace, RoomsTexture>(), isNew: false }
  }

  return { name: name.value, line: line.line, faces: new Map<RoomsFace, RoomsTexture>(), isNew: true }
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
 * Reads a `room add` line.
 *
 * @param line The line to read.
 * @param operations The operations of the document so far.
 * @param diagnostics The collector of the problems of the source.
 *
 * @returns The room with the column of its definition, or `undefined` when the line is wrong.
 */
function roomOf(
  line: RoomsLine,
  operations: RoomsOperation[],
  diagnostics: RoomsDiagnostic[],
): { readonly operation: RoomsOperation & { readonly type: 'room' }; readonly column: number } | undefined {
  const [, add, x, y, z, definition] = line.tokens

  if (add?.value !== 'add') {
    diagnostics.push(diagnosticOfLine(line.line, 'The "room" starts as "room add <x> <y> <z> <definition>".'))

    return undefined
  }

  if (x === undefined || y === undefined || z === undefined || definition === undefined) {
    diagnostics.push(diagnosticOf(add, 'The "room add" needs three sizes and the name of a definition.'))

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

  const operation: RoomsOperation & { readonly type: 'room' } = {
    type: 'room',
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
          diagnosticOf(brightness, `The brightness "${brightness.value}" is not known: use "dim" or a percentage.`),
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
  const diagnostics: RoomsDiagnostic[] = [...lexed.diagnostics]
  const definitions = new Map<string, RoomsDefinition>()
  const operations: RoomsOperation[] = []
  const unresolved: Array<{ readonly operation: RoomsOperation & { readonly type: 'room' }; readonly column: number }> =
    []
  let block: RoomsOpenDefinition | undefined

  for (const line of lexed.lines) {
    if (block !== undefined) {
      const closed = readDefinitionLine(line, block.faces, diagnostics)

      if (closed) {
        if (block.isNew) {
          definitions.set(block.name, { name: block.name, faces: block.faces })
        }

        block = undefined
      }

      continue
    }

    const [keyword] = line.tokens

    if (keyword === undefined) {
      continue
    }

    if (keyword.type === 'word' && keyword.value === 'define') {
      block = defineBlockOf(line, definitions, diagnostics)

      continue
    }

    if (keyword.type === 'word' && keyword.value === 'room') {
      const room = roomOf(line, operations, diagnostics)

      if (room !== undefined) {
        unresolved.push({ operation: room.operation, column: room.column })
      }

      continue
    }

    if (keyword.type === 'word' && keyword.value === 'with') {
      readLight(line, operations, diagnostics)

      continue
    }

    if (keyword.type === 'brace-close') {
      diagnostics.push(diagnosticOf(keyword, 'The closing brace of a definition has no definition to close.'))

      continue
    }

    diagnostics.push(
      diagnosticOf(keyword, `The command "${keyword.value}" is not known: use "define", "room" or "with".`),
    )
  }

  if (block !== undefined) {
    diagnostics.push(diagnosticOfLine(block.line, `The definition "${block.name}" is not closed.`))
  }

  const dropped = new Set<RoomsOperation>()

  for (const record of unresolved) {
    if (!definitions.has(record.operation.definition)) {
      diagnostics.push({
        message: `The definition "${record.operation.definition}" is not known.`,
        line: record.operation.line,
        column: record.column,
        endColumn: record.column + record.operation.definition.length,
      })
      dropped.add(record.operation)
    }
  }

  const document: RoomsDocument = {
    definitions,
    operations: operations.filter((operation) => {
      return !dropped.has(operation)
    }),
  }

  return { document, diagnostics }
}
