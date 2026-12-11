import { buildRoomsLevel, type RoomsLevel, type RoomsLevelOptions } from './build.ts'
import { parseRooms } from './parse.ts'
import type { RoomsDiagnostic } from './types.ts'

/**
 * The error of a source that has an error.
 *
 * @remarks
 * The strict entry refuses to build a source with an error, and the error carries **every** error of it: the editor
 * underlines the words of the text with them, and the message of the first one is what the field says. A plain `Error`
 * would lose the places of the problems. A warning (a duplicate definition, an unknown cursor, a second modifier) does
 * not stop the build (2026-12-10, the owner).
 */
export class RoomsDiagnosticError extends Error {
  /**
   * The problems of the source, in the order the parser found them.
   */
  readonly diagnostics: readonly RoomsDiagnostic[]

  /**
   * Builds the error of a source with its problems.
   *
   * @param diagnostics The problems of the source.
   */
  constructor(diagnostics: readonly RoomsDiagnostic[]) {
    const first = diagnostics[0]
    const place = `line ${first?.line ?? 0}, column ${first?.column ?? 0}`
    let rest = ''

    if (diagnostics.length > 1) {
      rest = ` (and ${diagnostics.length - 1} more)`
    }

    super(`The .rooms source is not valid at ${place}: ${first?.message ?? 'unknown problem'}${rest}`)
    this.name = 'RoomsDiagnosticError'
    this.diagnostics = diagnostics
  }
}

/**
 * Reads a `.rooms` source and builds the parts of a level from it.
 *
 * @remarks
 * This is the strict entry of the format: a source with an **error** is not built, and the first error goes into the
 * error with its place, so the author (and the editor) sees what to fix. The warnings do not stop the build. The blank level of the editor is a source
 * of this kind, so a mistake in it is an error at the start instead of a level without a floor. The editor reads the
 * text of the author through the same entry, which is what makes a level built from a source reproducible.
 *
 * @param source The text of the source.
 * @param options Where the level stands, and how its faces are cut.
 *
 * @returns The polygons, the lights and the textures of the level.
 *
 * @throws When the source has an error, with the place and the message of the first one.
 */
export function compileRooms(source: string, options: RoomsLevelOptions): RoomsLevel {
  const { document, diagnostics } = parseRooms(source)
  const errors = diagnostics.filter((diagnostic) => {
    return diagnostic.severity === 'error'
  })

  if (errors.length > 0) {
    throw new RoomsDiagnosticError(errors)
  }

  return buildRoomsLevel(document, options)
}
