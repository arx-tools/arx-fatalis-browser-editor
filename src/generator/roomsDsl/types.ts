/**
 * The faces a texture of a `.rooms` definition can name.
 *
 * @remarks
 * `wall` is not one of them: it is the word of a definition that sets all four sides, and the parser expands it. A face
 * that a definition does not name (or names `off`) has no polygon.
 */
export type RoomsFace = 'ceiling' | 'east' | 'floor' | 'north' | 'south' | 'west'

/**
 * The texture of one face of a room.
 *
 * @remarks
 * The filename is the one the level stores in its texture container (`jorge-[stone].jpg`), for a texture of the game
 * and for a custom one as well: the file of a custom texture sits in the same folder of the level, the way the export
 * writes it, so the source carries no folder of its own (2026-12-10, the owner). The builder of a level reads the
 * filename and hands the file over as it is, the way the generator carries its own assets.
 *
 * The three modifiers of the old format are here: `fitX` and `fitY` stretch the texture to the face (the two together
 * are the `stretch` of the source), and `scale` multiplies the size of a tiled texture. A face without a modifier is
 * tiled: the texture repeats every `100 * scale` units of the game.
 */
export type RoomsTexture = {
  readonly filename: string
  readonly source: 'arx' | 'custom'
  readonly fitX: boolean
  readonly fitY: boolean
  readonly scale: number
}

/**
 * The texture of the missing texture of the game: the face of a definition the source does not name.
 *
 * @remarks
 * The old generator started every definition from a room of the missing texture, and the lines of the definition
 * replaced the faces they named: an unnamed face of a definition is the missing texture, not a hole (2026-12-06, the
 * owner: the shared ceiling of the basketball course). The `off` word of a line is what leaves a face out.
 */
export const DEFAULT_ROOMS_TEXTURE: RoomsTexture = {
  filename: 'jorge-[stone].jpg',
  source: 'custom',
  fitX: false,
  fitY: false,
  scale: 1,
}

/**
 * The six faces of a room, in the order the source names them.
 */
export const ROOMS_FACES: readonly RoomsFace[] = ['floor', 'ceiling', 'north', 'east', 'south', 'west']

/**
 * One definition of a `.rooms` source: the name a room names, and the textures of its faces.
 */
export type RoomsDefinition = {
  readonly name: string
  readonly faces: ReadonlyMap<RoomsFace, RoomsTexture>
}

/**
 * The alignment of a room along one axis, as the source writes it.
 *
 * @remarks
 * The axis is `x`, `y` or `z`, and the alignment is the empty string (the middle of the previous room), `-` or `--`
 * (inside or outside on the negative side) and `+` or `++` (the same on the positive one).
 */
export type RoomsAlignment = `${'x' | 'y' | 'z'}${'' | '-' | '--' | '+' | '++'}`

/**
 * The size of a room, in the units of the game.
 */
export type RoomsSize = {
  readonly x: number
  readonly y: number
  readonly z: number
}

/**
 * A room of a `.rooms` source: the size, the definition, the alignments and the line it stands on.
 *
 * @remarks
 * The `line` is the line of the source the operation stands on, so a diagnostic of the builder points at the text the
 * author sees. The definition of a room is a name the parser resolves, so the builder reads the definition from the
 * document and never sees an unknown one.
 */
export type RoomsRoomOperation = {
  readonly size: RoomsSize
  readonly definition: string
  readonly alignments: readonly RoomsAlignment[]
  readonly line: number
}

/**
 * A `room add` of a `.rooms` source: a room of the level.
 */
export type RoomsAddOperation = RoomsRoomOperation & {
  readonly type: 'room'
}

/**
 * A `room remove` of a `.rooms` source: a box cut out of the room before it.
 *
 * @remarks
 * The cut is not a room of its own: its faces join the room it cuts (the one before it), and the room number of the
 * source does not step. The box is placed the way a `room add` places its room, so the alignments and the cursor move
 * the same way.
 */
export type RoomsRemoveOperation = RoomsRoomOperation & {
  readonly type: 'room-remove'
}

/**
 * The two operations that place a box of a definition: the room of the level, and the cut of a room.
 */
export type RoomsRoomCommand = RoomsAddOperation | RoomsRemoveOperation

/**
 * One operation of a `.rooms` source, in the order the source writes it.
 */
export type RoomsOperation =
  | RoomsAddOperation
  | RoomsRemoveOperation
  | {
      readonly type: 'light'
      readonly brightness: number
      readonly line: number
    }
  | {
      readonly type: 'cursor'
      readonly action: 'save' | 'restore'
      readonly name: string
      readonly line: number
    }
  | {
      readonly type: 'cursor-move'
      readonly offset: RoomsSize
      readonly line: number
    }

/**
 * The document a `.rooms` source describes.
 */
export type RoomsDocument = {
  readonly definitions: ReadonlyMap<string, RoomsDefinition>
  readonly operations: readonly RoomsOperation[]
  /**
   * The side of a square the source asks for, from its `pragma tile-size` line.
   *
   * @remarks
   * The source may carry the tile size of its build, the way the lalees file did: the editor uses it when it builds the
   * level, and the options of the build are only the fallback a source without one takes.
   */
  readonly tileSize?: number
}

/**
 * One problem of a source, with the place it was found at.
 *
 * @remarks
 * The `column` is the first column of the problem, from one. The `endColumn` is the column **after** its last character,
 * when the problem is a token of the source (an unknown command, a size that is not a number): the editor underlines the
 * text between the two. A problem of a whole line leaves it out, and the editor underlines the line.
 */
export type RoomsDiagnostic = {
  readonly message: string
  readonly severity: 'error' | 'warning'
  readonly line: number
  readonly column: number
  readonly endColumn?: number
}

/**
 * What the parser reads of a source.
 *
 * @remarks
 * A source with a diagnostic is not a level: the document is the part that could be read, and the caller decides
 * whether to build from it (the strict entry, {@link ../rooms/compile.ts}, refuses to).
 */
export type RoomsParseResult = {
  readonly document: RoomsDocument
  readonly diagnostics: readonly RoomsDiagnostic[]
}
