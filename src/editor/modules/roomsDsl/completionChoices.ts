import { lexRooms } from '../../../generator/roomsDsl/lexer.ts'
import type { RoomsFace } from '../../../generator/roomsDsl/types.ts'
import type { TextureEntry } from '../textures/textureEntry.ts'
import { foldBlocksOf, type FoldBrace } from '../editorText/foldBlocks.ts'
import { offsetLinesOf } from '../editorText/lines.ts'

/**
 * A texture the completion offers: the name the level calls it, and where it comes from.
 *
 * @remarks
 * The two sources are shown beside the name, so the author tells a texture of the game from a texture of the level when
 * the two have the same name (2026-12-10, the owner).
 */
export type RoomsCompletionTexture = {
  readonly name: string
  readonly source: 'arx' | 'custom'
  /**
   * The texture of the catalog, when the caller has it: the completion list draws the picture of it.
   */
  readonly entry?: TextureEntry
}

/**
 * One choice of the completion of a `.rooms` source.
 */
export type RoomsCompletionChoice = {
  readonly label: string
  /**
   * The kind of the choice, which the list shows as an icon (keyword, class, variable, constant, text).
   */
  readonly type: string
  /**
   * The word of the list after the name: what the choice is (command, face, source, texture of the game or of the
   * level).
   */
  readonly detail: string
  /**
   * The short description of the choice, in the panel beside the list: what the word does in the source, from the
   * documentation of the format (2026-12-12, the owner).
   */
  readonly info: string
  /**
   * The texture of the catalog, when the choice is a texture: the list draws the picture of it.
   */
  readonly entry?: TextureEntry
}

/**
 * The words of a command: the line starts of the source.
 */
const COMMAND_WORDS: readonly RoomsCompletionChoice[] = [
  {
    label: 'pragma',
    type: 'keyword',
    detail: 'command',
    info: 'A setting for the whole file. It can be written anywhere, but it is treated as if it were at the top of the file.',
  },
  {
    label: 'tile-size',
    type: 'keyword',
    detail: 'command',
    info: 'The size of the square pieces the editor cuts walls, floors and ceilings into when it exports the level. Use a whole number from 1 to 100; the default is 100.',
  },
  {
    label: 'define',
    type: 'keyword',
    detail: 'command',
    info: 'Starts a named definition: a reusable block. The commands that follow decide what the block describes.',
  },
  {
    label: 'room',
    type: 'keyword',
    detail: 'command',
    info: 'Starts a room command. `add` creates a new room; `remove` cuts a box out of the current room and leaves the box solid.',
  },
  {
    label: 'add',
    type: 'keyword',
    detail: 'command',
    info: 'Adds a new room. Give its X, Y and Z sizes, the name of a definition and optional alignments on the same line.',
  },
  {
    label: 'remove',
    type: 'keyword',
    detail: 'command',
    info: 'Cuts a box out of the current room and any room it overlaps, leaving the box filled with solid material. It uses the same sizes, the name of a definition and alignments as `room add`; the sides of the cut stay as walls, so it does not make an opening.',
  },
  {
    label: 'with',
    type: 'keyword',
    detail: 'command',
    info: 'Extends the room or cut made by the previous room command; the next word decides what.',
  },
  {
    label: 'light',
    type: 'keyword',
    detail: 'command',
    info: 'The light that `with` adds, placed in the middle of the room or cut. Its brightness is 100% by default; `dim` is 50%; or use a percentage from 0% to 100% (0% gives no visible light; 1% is the faintest visible).',
  },
  {
    label: 'dim',
    type: 'keyword',
    detail: 'command',
    info: 'A softer light: 50% brightness.',
  },
  {
    label: 'cursor',
    type: 'keyword',
    detail: 'command',
    info: 'The internal compass the rooms are aligned to. It moves automatically to the middle of the floor of each new room.',
  },
  {
    label: 'save',
    type: 'keyword',
    detail: 'command',
    info: 'Stores the current cursor and current room under a name, so `cursor restore` can return to them.',
  },
  {
    label: 'restore',
    type: 'keyword',
    detail: 'command',
    info: 'Returns to the cursor and current room saved with `cursor save`.',
  },
  {
    label: 'move',
    type: 'keyword',
    detail: 'command',
    info: 'Moves the cursor by the given X, Y and Z offsets; it does not add a room.',
  },
]

/**
 * The command choices, by their word.
 */
const COMMAND_CHOICES_BY_LABEL = new Map(
  COMMAND_WORDS.map((choice) => {
    return [choice.label, choice] as const
  }),
)

/**
 * The words of a face line: the six faces of a room, and the `wall` of all four sides.
 */
const FACE_CHOICES: readonly RoomsCompletionChoice[] = [
  {
    label: 'floor',
    type: 'keyword',
    detail: 'face',
    info: "The plane under the player's feet.",
  },
  {
    label: 'ceiling',
    type: 'keyword',
    detail: 'face',
    info: "The plane above the player's head.",
  },
  {
    label: 'wall',
    type: 'keyword',
    detail: 'face',
    info: 'The four walls of the room, with the same texture. A specific wall line can give one side its own texture; if both are used, the later line wins.',
  },
  {
    label: 'wall-north',
    type: 'keyword',
    detail: 'face',
    info: 'The north wall of the room, with its own texture.',
  },
  {
    label: 'wall-east',
    type: 'keyword',
    detail: 'face',
    info: 'The east wall of the room, with its own texture.',
  },
  {
    label: 'wall-south',
    type: 'keyword',
    detail: 'face',
    info: 'The south wall of the room, with its own texture.',
  },
  {
    label: 'wall-west',
    type: 'keyword',
    detail: 'face',
    info: 'The west wall of the room, with its own texture.',
  },
]

/**
 * The face choices, by their word.
 */
const FACE_CHOICES_BY_LABEL = new Map(
  FACE_CHOICES.map((choice) => {
    return [choice.label, choice] as const
  }),
)

/**
 * The command choice of a word.
 *
 * @param label The word of the command.
 *
 * @returns The choice of the word, with its description.
 *
 * @throws When the word is not a command of the language.
 */
function commandChoiceOf(label: string): RoomsCompletionChoice {
  const choice = COMMAND_CHOICES_BY_LABEL.get(label)

  if (choice === undefined) {
    throw new Error(`The word "${label}" is not a command of the language.`)
  }

  return choice
}

/**
 * The face choice of a word.
 *
 * @param label The word of the face.
 *
 * @returns The choice of the word, with its description.
 *
 * @throws When the word is not a face of the language.
 */
function faceChoiceOf(label: string): RoomsCompletionChoice {
  const choice = FACE_CHOICES_BY_LABEL.get(label)

  if (choice === undefined) {
    throw new Error(`The word "${label}" is not a face of the language.`)
  }

  return choice
}

/**
 * The words a face line takes after the face: the source of the file.
 */
const SOURCE_CHOICES: readonly RoomsCompletionChoice[] = [
  {
    label: 'arx',
    type: 'enum',
    detail: 'source',
    info: 'Specifies that we want to load a texture from the original game.',
  },
  {
    label: 'custom',
    type: 'enum',
    detail: 'source',
    info: 'Specifies that we want to load a custom texture.',
  },
  {
    label: 'off',
    type: 'enum',
    detail: 'source',
    info: 'Leaves that side open: no floor, ceiling or wall is created there.',
  },
]

/**
 * The words a face line takes after the file of the texture.
 */
const MODIFIER_CHOICES: readonly RoomsCompletionChoice[] = [
  {
    label: 'fit-x',
    type: 'modifier',
    detail: 'modifier',
    info: "Stretches the texture to fit the width of the face. It keeps the texture's proportions and repeats vertically.",
  },
  {
    label: 'fit-y',
    type: 'modifier',
    detail: 'modifier',
    info: "Stretches the texture to fit the height of the face. It keeps the texture's proportions and repeats horizontally.",
  },
  {
    label: 'stretch',
    type: 'modifier',
    detail: 'modifier',
    info: 'Stretches the texture across the whole face, in both axes.',
  },
  {
    label: 'scale:',
    type: 'modifier',
    detail: 'modifier',
    info: 'Changes how large each texture repeat is: `scale:2` makes it twice as large, and `scale:0.5` half as large. It cannot be combined with `fit-x`, `fit-y` or `stretch`.',
  },
]

/**
 * The alignments of a room: the two steps of the three axes, on either side, and the bare axis.
 *
 * @remarks
 * On `x` and `z`, `++` puts the room beside the one before it, `+` moves it until the far sides meet, the bare axis
 * centres it, `-` lines the near sides up and `--` puts it on the other side. On `y`, `++` puts the floor of the room
 * under the ceiling of the one before it, `--` puts its ceiling under the floor, and the rest steps by a share of the two
 * heights.
 */
const ALIGNMENT_CHOICES: readonly RoomsCompletionChoice[] = [
  {
    label: 'x',
    type: 'property',
    detail: 'alignment',
    info: 'Centres the new room on the current room along the west-east (X) axis. This is the default on X.',
  },
  {
    label: 'x+',
    type: 'property',
    detail: 'alignment',
    info: 'Moves the new room so it overlaps the current room and their east (larger X) sides line up.',
  },
  {
    label: 'x++',
    type: 'property',
    detail: 'alignment',
    info: 'Places the new room immediately to the east (larger X) of the current room, with their sides touching.',
  },
  {
    label: 'x-',
    type: 'property',
    detail: 'alignment',
    info: 'Moves the new room so it overlaps the current room and their west (smaller X) sides line up.',
  },
  {
    label: 'x--',
    type: 'property',
    detail: 'alignment',
    info: 'Places the new room immediately to the west (smaller X) of the current room, with their sides touching.',
  },
  {
    label: 'y',
    type: 'property',
    detail: 'alignment',
    info: 'Centres the new room vertically on the current room.',
  },
  {
    label: 'y+',
    type: 'property',
    detail: 'alignment',
    info: "Aligns the new room's ceiling with the ceiling of the current room.",
  },
  {
    label: 'y++',
    type: 'property',
    detail: 'alignment',
    info: "Stacks the new room above the current room: its floor is at the current room's ceiling.",
  },
  {
    label: 'y-',
    type: 'property',
    detail: 'alignment',
    info: "Aligns the new room's floor with the floor of the current room. This is the default on Y.",
  },
  {
    label: 'y--',
    type: 'property',
    detail: 'alignment',
    info: "Stacks the new room below the current room: its ceiling is at the current room's floor.",
  },
  {
    label: 'z',
    type: 'property',
    detail: 'alignment',
    info: 'Centres the new room on the current room along the south-north (Z) axis. This is the default on Z.',
  },
  {
    label: 'z+',
    type: 'property',
    detail: 'alignment',
    info: 'Moves the new room so it overlaps the current room and their north (larger Z) sides line up.',
  },
  {
    label: 'z++',
    type: 'property',
    detail: 'alignment',
    info: 'Places the new room immediately to the north (larger Z) of the current room, with their sides touching.',
  },
  {
    label: 'z-',
    type: 'property',
    detail: 'alignment',
    info: 'Moves the new room so it overlaps the current room and their south (smaller Z) sides line up.',
  },
  {
    label: 'z--',
    type: 'property',
    detail: 'alignment',
    info: 'Places the new room immediately to the south (smaller Z) of the current room, with their sides touching.',
  },
]

/**
 * The words of the language: the commands, the faces, the sources of a texture, the modifiers and the alignments.
 *
 * @remarks
 * The words are the ones the parser reads: `pragma tile-size`, `define`, `room add`/`room remove`, `with light`, the
 * `cursor` commands, the faces (a `wall` for all four sides, and the four directions), the sources (`arx`, `custom`,
 * `off`), the modifiers (`fit-x`, `fit-y`, `stretch`, `scale:`) and the alignments of a room (`x`, `x-`, `x--`, `x+`,
 * `x++`, and the same on `y` and `z`).
 */
const LANGUAGE_CHOICES: readonly RoomsCompletionChoice[] = [
  ...COMMAND_WORDS,
  ...FACE_CHOICES,
  ...SOURCE_CHOICES,
  ...MODIFIER_CHOICES,
  ...ALIGNMENT_CHOICES,
]

/**
 * The commands a line of the top level can start with: the words the parser reads as the first word of a line outside a
 * definition.
 */
const TOP_LEVEL_COMMANDS: readonly RoomsCompletionChoice[] = [
  commandChoiceOf('define'),
  commandChoiceOf('room'),
  commandChoiceOf('with'),
  commandChoiceOf('cursor'),
  commandChoiceOf('pragma'),
]

/**
 * The two commands of a `room` line.
 */
const ROOM_COMMANDS: readonly RoomsCompletionChoice[] = [commandChoiceOf('add'), commandChoiceOf('remove')]

/**
 * The three commands of a `cursor` line.
 */
const CURSOR_COMMANDS: readonly RoomsCompletionChoice[] = [
  commandChoiceOf('save'),
  commandChoiceOf('restore'),
  commandChoiceOf('move'),
]

/**
 * The built in definition of the name `default`.
 */
const DEFAULT_DEFINITION_CHOICE: RoomsCompletionChoice = {
  label: 'default',
  type: 'class',
  detail: 'definition',
  info: "The built-in room definition: a floor, a ceiling and all four walls, each with the game's missing texture.",
}

/**
 * The face words of a definition, with the side of the room the word names.
 *
 * @remarks
 * The `wall` is not here: it is the word of all four sides, and the parser expands it. The specific walls override it,
 * so a specific wall is a choice even when the definition has a `wall` line already (2026-12-11, the owner).
 */
const SPECIFIC_FACE_WORDS: ReadonlyArray<{ readonly label: string; readonly face: RoomsFace }> = [
  { label: 'floor', face: 'floor' },
  { label: 'ceiling', face: 'ceiling' },
  { label: 'wall-north', face: 'north' },
  { label: 'wall-east', face: 'east' },
  { label: 'wall-south', face: 'south' },
  { label: 'wall-west', face: 'west' },
]

/**
 * The names of the definitions of a source.
 *
 * @param source The text of the source.
 *
 * @returns The names after `define`, in the order of the source, without a repeat.
 */
function definitionNamesOf(source: string): string[] {
  const names = new Set<string>()

  for (const match of source.matchAll(/^define[\t ]+(?<name>[\w-]+)/gmu)) {
    const name = match.groups?.name

    if (name !== undefined) {
      names.add(name)
    }
  }

  return [...names]
}

/**
 * The names a `cursor save` puts on the cursors of a source.
 *
 * @param source The text of the source.
 *
 * @returns The names, in the order of the source, without a repeat.
 */
function cursorNamesOf(source: string): string[] {
  const names = new Set<string>()

  for (const match of source.matchAll(/^cursor[\t ]+save[\t ]+(?<name>[\w-]+)/gmu)) {
    const name = match.groups?.name

    if (name !== undefined) {
      names.add(name)
    }
  }

  return [...names]
}

/**
 * The variables a source defines.
 *
 * @param source The text of the source.
 *
 * @returns The names with their `$`, in the order of the source, without a repeat.
 */
function variableNamesOf(source: string): string[] {
  const names = new Set<string>()

  for (const match of source.matchAll(/^[\t ]*\$(?<name>[\w-]+)[\t ]*=/gmu)) {
    const name = match.groups?.name

    if (name !== undefined) {
      names.add(`$${name}`)
    }
  }

  return [...names]
}

/**
 * The choice of a definition of the source.
 *
 * @param name The word the definition is named with.
 *
 * @returns The entry of the list for the name, with the description of a definition.
 */
function definitionChoiceOf(name: string): RoomsCompletionChoice {
  return {
    label: name,
    type: 'class',
    detail: 'definition',
    info: 'A definition from this file, declared with `define`; use its name here.',
  }
}

/**
 * The choice of a saved cursor of the source.
 *
 * @param name The word the cursor was saved under.
 *
 * @returns The entry of the list for the name, with the description of a saved cursor.
 */
function cursorChoiceOf(name: string): RoomsCompletionChoice {
  return {
    label: name,
    type: 'constant',
    detail: 'cursor',
    info: 'A cursor saved earlier with `cursor save`; `cursor restore` returns to it.',
  }
}

/**
 * The choice of a variable of the source.
 *
 * @param name The name of the variable, with its `$`.
 *
 * @returns The entry of the list for the name, with the description of a variable.
 */
function variableChoiceOf(name: string): RoomsCompletionChoice {
  return {
    label: name,
    type: 'variable',
    detail: 'variable',
    info: 'A shorthand for a value defined earlier on a `$name = ...` line; using `$name` puts that value in its place.',
  }
}

/**
 * The choice of a texture of the level.
 *
 * @param texture The texture to offer.
 *
 * @returns The entry of the list for the texture, with its source and the description.
 */
function textureChoiceOf(texture: RoomsCompletionTexture): RoomsCompletionChoice {
  const choice: RoomsCompletionChoice = {
    label: texture.name,
    type: 'text',
    detail: `texture (${texture.source})`,
    info: 'A texture file that can be used to paint a face.',
  }

  if (texture.entry === undefined) {
    return choice
  }

  return { ...choice, entry: texture.entry }
}

/**
 * Reads the whole vocabulary of a `.rooms` source.
 *
 * @param source The text of the source, which the definitions, the cursors and the variables come from.
 * @param textures The textures the level can paint with.
 *
 * @returns The choices, in the order of the list.
 */
export function roomsCompletionChoicesOf(
  source: string,
  textures: readonly RoomsCompletionTexture[],
): RoomsCompletionChoice[] {
  const choices: RoomsCompletionChoice[] = [...LANGUAGE_CHOICES]

  for (const name of definitionNamesOf(source)) {
    choices.push(definitionChoiceOf(name))
  }

  for (const name of cursorNamesOf(source)) {
    choices.push(cursorChoiceOf(name))
  }

  for (const name of variableNamesOf(source)) {
    choices.push(variableChoiceOf(name))
  }

  for (const texture of textures) {
    choices.push(textureChoiceOf(texture))
  }

  return choices
}

/**
 * The line of a place of a source.
 *
 * @param source The source to read.
 * @param offset The offset to find.
 *
 * @returns The index of the line from zero, its start, and its text.
 */
function lineAtOffsetOf(source: string, offset: number): { index: number; start: number; text: string } {
  const start = source.lastIndexOf('\n', Math.max(offset - 1, 0)) + 1
  const end = source.indexOf('\n', start)
  const index = source.slice(0, start).split('\n').length - 1
  let lineEnd = source.length

  if (end !== -1) {
    lineEnd = end
  }

  return { index, start, text: source.slice(start, lineEnd) }
}

/**
 * The faces a definition already writes, and whether it writes the word of all four sides.
 *
 * @param lines The lines the lexer read.
 * @param openLine The line of the opening brace of the definition, from zero.
 * @param closeLine The line of the closing brace, from zero.
 *
 * @returns The specific face words the definition writes, and the `wall`.
 */
function usedFacesOf(
  lines: ReadonlyArray<{ readonly line: number; readonly tokens: ReadonlyArray<{ readonly value: string }> }>,
  openLine: number,
  closeLine: number,
): { readonly faces: ReadonlySet<string>; readonly wall: boolean } {
  const faces = new Set<string>()
  let wall = false

  for (const line of lines) {
    if (line.line <= openLine + 1 || line.line >= closeLine + 1) {
      continue
    }

    const first = line.tokens[0]?.value

    if (first === 'wall') {
      wall = true

      continue
    }

    if (
      first !== undefined &&
      SPECIFIC_FACE_WORDS.some((word) => {
        return word.label === first
      })
    ) {
      faces.add(first)
    }
  }

  return { faces, wall }
}

/**
 * The choices of a line of a definition: the face the line can name, then the source of its texture, the file and the
 * modifier of the file.
 *
 * @param completed The values of the words of the line before the word being typed.
 * @param used The faces the definition already writes, and whether it writes the `wall`.
 * @param used.faces The specific face words the definition already writes.
 * @param used.wall Whether the definition writes the `wall` word of all four sides.
 * @param textures The textures the level can paint with.
 *
 * @returns The choices of the place, or the whole vocabulary when the place is not a face line.
 */
function defineLineChoicesOf(
  completed: readonly string[],
  used: { readonly faces: ReadonlySet<string>; readonly wall: boolean },
  textures: readonly RoomsCompletionTexture[],
): RoomsCompletionChoice[] {
  if (completed.length === 0) {
    const specific = SPECIFIC_FACE_WORDS.filter((word) => {
      return !used.faces.has(word.label)
    }).map((word) => {
      return faceChoiceOf(word.label)
    })

    if (used.wall) {
      return specific
    }

    return [faceChoiceOf('wall'), ...specific]
  }

  const [face, source] = completed

  if (
    face === undefined ||
    (face !== 'wall' &&
      SPECIFIC_FACE_WORDS.every((word) => {
        return word.label !== face
      }))
  ) {
    return []
  }

  if (completed.length === 1) {
    return [...SOURCE_CHOICES]
  }

  if (source === 'off') {
    return []
  }

  if (source !== 'arx' && source !== 'custom') {
    return []
  }

  if (completed.length === 2) {
    return textures
      .filter((texture) => {
        return texture.source === source
      })
      .map(textureChoiceOf)
  }

  if (completed.length === 3) {
    return [...MODIFIER_CHOICES]
  }

  return []
}

/**
 * The choices of a line of the top level: the command the line starts with, and the words the command takes after it.
 *
 * @remarks
 * A line of the top level starts with `define`, `room`, `with`, `cursor` or `pragma`; the `add`/`remove` of a `room`,
 * the `save`/`restore`/`move` of a `cursor` and the `tile-size` of a `pragma` are not offered until their word is typed
 * (2026-12-11, the owner). The sizes of a `room`, the offsets of a `cursor move` and the alignments of a room take the
 * variables of the source, and the definition of a `room add`/`room remove` takes the names of the definitions.
 *
 * @param completed The values of the words of the line before the word being typed.
 * @param source The text of the source, which the definitions, the cursors and the variables come from.
 *
 * @returns The choices of the place.
 */
function topLevelChoicesOf(completed: readonly string[], source: string): RoomsCompletionChoice[] {
  const variables = variableNamesOf(source).map(variableChoiceOf)
  const first = completed[0]

  if (first === undefined) {
    return [...TOP_LEVEL_COMMANDS, ...variables]
  }

  if (first === 'room') {
    const second = completed[1]

    if (second === undefined) {
      return [...ROOM_COMMANDS]
    }

    if (second !== 'add' && second !== 'remove') {
      return []
    }

    if (completed.length <= 4) {
      return variables
    }

    if (completed.length === 5) {
      return [...definitionNamesOf(source).map(definitionChoiceOf), DEFAULT_DEFINITION_CHOICE, ...variables]
    }

    return [...ALIGNMENT_CHOICES, ...variables]
  }

  if (first === 'cursor') {
    const second = completed[1]

    if (second === undefined) {
      return [...CURSOR_COMMANDS]
    }

    if (second === 'restore') {
      return [...cursorNamesOf(source).map(cursorChoiceOf), ...variables]
    }

    if (second === 'move') {
      return variables
    }

    return []
  }

  if (first === 'pragma') {
    if (completed[1] === undefined) {
      return [commandChoiceOf('tile-size')]
    }

    return []
  }

  if (first === 'with') {
    if (completed[1] === undefined) {
      return [commandChoiceOf('light')]
    }

    if (completed[1] === 'light') {
      return [commandChoiceOf('dim')]
    }

    return []
  }

  return []
}

/**
 * Reads the choices the completion offers at a place of a `.rooms` source.
 *
 * @remarks
 * Inside a definition the list follows the line: the faces the definition does not write yet, then the source of the
 * face, the textures of that source and the modifiers of a texture. Outside a definition the list follows the command
 * of the line (the top level): the line starts with a command, and the command offers the words it takes. The line of
 * the place comes from the lexer of the language, so a quoted file name is one word, and the `#` comment of a line
 * hides the choices of the line.
 *
 * @param source The text of the source.
 * @param wordStart The offset where the word being typed starts (the list of the code mirror).
 * @param textures The textures the level can paint with.
 *
 * @returns The choices of the place.
 */
export function roomsCompletionChoicesAtOf(
  source: string,
  wordStart: number,
  textures: readonly RoomsCompletionTexture[],
): RoomsCompletionChoice[] {
  const line = lineAtOffsetOf(source, wordStart)

  if (line.text.trimStart().startsWith('#')) {
    return []
  }

  const lexed = lexRooms(source)
  const linesOfSource = offsetLinesOf(source)
  const completed = (
    lexed.lines.find((lexedLine) => {
      return lexedLine.line === line.index + 1
    })?.tokens ?? []
  )
    .filter((token) => {
      return line.start + token.column - 1 < wordStart
    })
    .map((token) => {
      return token.value
    })
  const braces: FoldBrace[] = []

  for (const lexedLine of lexed.lines) {
    const lineStart = linesOfSource[lexedLine.line - 1]?.start ?? 0

    for (const token of lexedLine.tokens) {
      if (token.value === '{' || token.value === '}') {
        braces.push({ offset: lineStart + token.column - 1, open: token.value === '{' })
      }
    }
  }

  const blocks = foldBlocksOf(braces, source.length)
  const block = blocks
    .filter((candidate) => {
      return candidate.openOffset < wordStart && wordStart < candidate.closeOffset
    })
    .toSorted((one, other) => {
      return other.openOffset - one.openOffset
    })[0]

  if (block === undefined) {
    return topLevelChoicesOf(completed, source)
  }

  const openingLine = lineAtOffsetOf(source, block.openOffset)

  if (!openingLine.text.trimStart().startsWith('define')) {
    return topLevelChoicesOf(completed, source)
  }

  if (line.index === openingLine.index) {
    return []
  }

  const closingLine = lineAtOffsetOf(source, block.closeOffset)
  const used = usedFacesOf(lexed.lines, openingLine.index, closingLine.index)

  return defineLineChoicesOf(completed, used, textures)
}
