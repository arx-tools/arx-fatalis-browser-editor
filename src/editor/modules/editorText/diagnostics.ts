import { offsetLinesOf } from './lines.ts'

/**
 * A piece of the source, with the kind of its color.
 */
export type ColoredSegment = {
  readonly kind: string
  readonly text: string
}

/**
 * A piece of the source with its color, and whether a diagnostic marks it.
 */
export type DiagnosticSegment = ColoredSegment & {
  /**
   * Whether the piece is inside a diagnostic, so the editor underlines it.
   */
  readonly error: boolean
  /**
   * The message of the diagnostic of the piece, when it is underlined.
   */
  readonly message?: string
}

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

    ranges.push({ start, end, message: diagnostic.message })
  }

  return ranges
}

/**
 * The ranges the text is cut at, within a segment.
 *
 * @param segmentStart The offset the segment starts at.
 * @param segmentEnd The offset after its last character.
 * @param ranges The ranges of the diagnostics.
 *
 * @returns The offsets the segment is split at, in order.
 */
function cutPointsOf(segmentStart: number, segmentEnd: number, ranges: readonly DiagnosticRange[]): number[] {
  const cuts = new Set<number>([segmentStart, segmentEnd])

  for (const range of ranges) {
    if (range.end <= segmentStart || range.start >= segmentEnd) {
      continue
    }

    cuts.add(Math.max(range.start, segmentStart))
    cuts.add(Math.min(range.end, segmentEnd))
  }

  return [...cuts].toSorted((one, other) => {
    return one - other
  })
}

/**
 * Splits the pieces of a source at the diagnostics, so every piece says whether it is underlined.
 *
 * @remarks
 * The layer of the colors draws the pieces under the field, and the pieces have to cover the text without a gap: a
 * diagnostic that starts in the middle of one splits it into the part before it, the underlined part and the rest.
 *
 * @param segments The pieces of the source, in the order of the text.
 * @param text The text of the source.
 * @param diagnostics The problems of the source.
 *
 * @returns The pieces, cut at the diagnostics, with the error flag of each.
 */
export function segmentsWithDiagnosticsOf(
  segments: readonly ColoredSegment[],
  text: string,
  diagnostics: readonly CodeDiagnostic[],
): DiagnosticSegment[] {
  const ranges = diagnosticRangesOf(text, diagnostics)
  const result: DiagnosticSegment[] = []
  let offset = 0

  for (const segment of segments) {
    const segmentStart = offset
    const segmentEnd = offset + segment.text.length

    offset = segmentEnd

    const points = cutPointsOf(segmentStart, segmentEnd, ranges)

    for (let index = 0; index < points.length - 1; index = index + 1) {
      const from = points[index] ?? segmentStart
      const to = points[index + 1] ?? segmentEnd

      const text = segment.text.slice(from - segmentStart, to - segmentStart)
      const marked = ranges.find((range) => {
        return range.start < to && range.end > from
      })

      if (marked === undefined) {
        result.push({ kind: segment.kind, text, error: false })
      } else {
        result.push({ kind: segment.kind, text, error: true, message: marked.message })
      }
    }
  }

  return result
}

/**
 * Reads the lines a diagnostic marks, without a duplicate and in order.
 *
 * @param diagnostics The problems of a source.
 *
 * @returns The line numbers, from the smallest.
 */
export function diagnosticLinesOf(diagnostics: readonly CodeDiagnostic[]): number[] {
  const lines = new Set<number>()

  for (const diagnostic of diagnostics) {
    lines.add(diagnostic.line)
  }

  return [...lines].toSorted((one, other) => {
    return one - other
  })
}
