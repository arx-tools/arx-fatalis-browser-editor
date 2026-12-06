import { guideRunsOf, type WhitespaceLine } from './marks.ts'

/**
 * The measures of the text of a field, which place the guides.
 */
export type TextMetrics = {
  /**
   * The width of one character of the font, in pixels.
   */
  readonly charWidth: number
  /**
   * The height of one line, in pixels.
   */
  readonly lineHeight: number
  readonly paddingTop: number
  readonly paddingLeft: number
}

/**
 * How far the field is scrolled, and how tall its window is.
 */
export type GuideScroll = {
  readonly top: number
  readonly height: number
}

/**
 * A line of a guide of the indentation, as the layer of the guides draws it.
 */
export type GuideSpan = {
  readonly key: string
  readonly style: {
    readonly left: string
    readonly top: string
    readonly height: string
  }
}

/**
 * How many lines the guides are read beyond the window.
 *
 * @remarks
 * The window is read at the scroll of the field, and a line that comes in from under the edge gets its guide before it
 * is on the screen.
 */
export const GUIDE_BUFFER_LINES = 2

/**
 * Reads the first and the last line of the window the guides are drawn for.
 *
 * @remarks
 * The top of the text is the padding of the field, so the lines above it are cut by the scroll; the window is the lines
 * between the padding and the bottom of the field, with {@link GUIDE_BUFFER_LINES} lines on both sides. The last line is
 * the last line of the text, and a scroll under the text leaves no line: the caller drops the window when the first
 * line is past the last one.
 *
 * @param lineCount The number of the lines of the text.
 * @param metrics The measures of the text of the field.
 * @param scroll How far the field is scrolled down, and how tall its window is.
 * @param bufferLines How many lines the window reaches beyond its edges.
 *
 * @returns The first and the last line of the window, as indices of the lines of the text.
 */
export function guideLineWindowOf(
  lineCount: number,
  metrics: TextMetrics,
  scroll: GuideScroll,
  bufferLines: number = GUIDE_BUFFER_LINES,
): { readonly first: number; readonly last: number } {
  if (lineCount <= 0) {
    return { first: 0, last: -1 }
  }

  const first = Math.max(Math.floor((scroll.top - metrics.paddingTop) / metrics.lineHeight) - bufferLines, 0)
  const last = Math.min(
    Math.ceil((scroll.top + scroll.height - metrics.paddingTop) / metrics.lineHeight) + bufferLines,
    lineCount - 1,
  )

  return { first, last }
}

/**
 * Reads the guides of the indentation of the window the field shows.
 *
 * @remarks
 * A guide is a line of a pixel at a tab stop below the indentation of a line, and a block of lines shares one: the layer
 * gets one span for a block, for the lines of the window. The spans stand in the coordinates of the whole text (the
 * padding of the field included), and the scroll of the field moves them with it.
 *
 * @param lines The lines of the marks of the field.
 * @param metrics The measures of the text of the field.
 * @param scroll How far the field is scrolled down, and how tall its window is.
 * @param bufferLines How many lines the window reaches beyond its edges.
 *
 * @returns The spans of the guides, in the order of their column, and then of their line.
 */
export function guideSpansOf(
  lines: readonly WhitespaceLine[],
  metrics: TextMetrics,
  scroll: GuideScroll,
  bufferLines: number = GUIDE_BUFFER_LINES,
): GuideSpan[] {
  const { first, last } = guideLineWindowOf(lines.length, metrics, scroll, bufferLines)

  if (first > last) {
    return []
  }

  return guideRunsOf(lines, first, last).map((run) => {
    const columnOffset = run.column * metrics.charWidth
    const lineOffset = run.firstLine * metrics.lineHeight
    const runLines = run.lastLine - run.firstLine + 1

    return {
      key: `${run.column}:${run.firstLine}:${run.lastLine}`,
      style: {
        left: `${Math.round(metrics.paddingLeft + columnOffset)}px`,
        top: `${Math.round(metrics.paddingTop + lineOffset)}px`,
        height: `${Math.round(runLines * metrics.lineHeight)}px`,
      },
    }
  })
}
