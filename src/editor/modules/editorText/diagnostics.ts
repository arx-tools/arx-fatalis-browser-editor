import { offsetLinesOf } from './lines.ts'

/**
 * One problem of a source, as the editor reads it.
 *
 * @remarks
 * The shape is the one of the parser of a `.rooms` source (`RoomsDiagnostic`): a line and a column from one, and the
 * column after the last character of the problem when the problem is a token. A problem of a whole line leaves the
 * `endColumn` out, and the editor underlines the line.
 */
export type CodeDiagnostic = {
  readonly message: string
  /**
   * The kind of the problem: an error breaks the geometry (a missing brace, a size, an unknown definition), a warning is
   * a mistake the level can be built around (a duplicate definition, an unknown cursor, a second modifier).
   */
  readonly severity: 'error' | 'warning'
  readonly line: number
  readonly column: number
  readonly endColumn?: number
}

/**
 * The width of the lane of the diagnostics, in pixels.
 *
 * @remarks
 * The gutter keeps a fixed lane at the left of the numbers, the way the editors of the trade do: the marks of the lines
 * stand in it, and the numbers start after it, whatever the source has a diagnostic or not. The lane has room for the
 * dot and the air after it, so a mark never touches a number. The rooms editor adds the lane to the width it measures
 * for its gutter.
 */
export const DIAGNOSTIC_LANE_WIDTH = 14

/**
 * A range of a text, as offsets from its first character.
 */
export type DiagnosticRange = {
  readonly start: number
  readonly end: number
  readonly message: string
  readonly severity: 'error' | 'warning'
}

/**
 * Reads the offsets of the text a diagnostic covers.
 *
 * @remarks
 * The end of a token is its `endColumn`; a diagnostic of a whole line covers the line. A diagnostic of a line the text
 * does not have, or of a place without a character, covers nothing.
 *
 * @param text The text of the source.
 * @param diagnostics The problems of the source.
 *
 * @returns The ranges of the text, in the order of the diagnostics.
 */
export function diagnosticRangesOf(text: string, diagnostics: readonly CodeDiagnostic[]): DiagnosticRange[] {
  const lines = offsetLinesOf(text)
  const ranges: DiagnosticRange[] = []

  for (const diagnostic of diagnostics) {
    const line = lines[diagnostic.line - 1]

    if (line === undefined) {
      continue
    }

    const lineStart = line.start
    const lineEnd = lineStart + line.text.length
    const start = lineStart + Math.max(diagnostic.column - 1, 0)
    let end = lineEnd

    if (diagnostic.endColumn !== undefined) {
      end = lineStart + Math.max(diagnostic.endColumn - 1, diagnostic.column)
    }

    end = Math.min(end, lineEnd)

    if (end <= start) {
      continue
    }

    ranges.push({ start, end, message: diagnostic.message, severity: diagnostic.severity })
  }

  return ranges
}
