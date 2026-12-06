import { buildRoomsLevel, type RoomsLevel, type RoomsLevelOptions } from './build.ts'
import { parseRooms } from './parse.ts'

/**
 * Reads a `.rooms` source and builds the parts of a level from it.
 *
 * @remarks
 * This is the strict entry of the format: a source with a diagnostic is **not** built, and the first problem goes into
 * the error with its place, so the author (and the editor) sees what to fix. The blank level of the editor is a source
 * of this kind, so a mistake in it is an error at the start instead of a level without a floor. The editor reads the
 * text of the author through the same entry, which is what makes a level built from a source reproducible.
 *
 * @param source The text of the source.
 * @param options Where the level stands, and how its faces are cut.
 *
 * @returns The polygons, the lights and the textures of the level.
 *
 * @throws When the source has a diagnostic, with the place and the message of the first one.
 */
export function compileRooms(source: string, options: RoomsLevelOptions): RoomsLevel {
  const { document, diagnostics } = parseRooms(source)

  if (diagnostics.length > 0) {
    const first = diagnostics[0]
    const place = `line ${first?.line ?? 0}, column ${first?.column ?? 0}`
    let rest = ''

    if (diagnostics.length > 1) {
      rest = ` (and ${diagnostics.length - 1} more)`
    }

    throw new Error(`The .rooms source is not valid at ${place}: ${first?.message ?? 'unknown problem'}${rest}`)
  }

  return buildRoomsLevel(document, options)
}
