import type { Range } from '@codemirror/state'
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view'
import { INDENT_SIZE } from '../../modules/editorText/indent.ts'

/**
 * The guides of the indentation, drawn at the tabs of a line.
 *
 * @param editor The editor to read.
 *
 * @returns The decoration of every visible line that has an indentation.
 */
function guidesOf(editor: EditorView): DecorationSet {
  const ranges: Array<Range<Decoration>> = []

  for (const { from, to } of editor.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = editor.state.doc.lineAt(pos)
      let columns = 0

      for (const character of line.text) {
        if (character === ' ') {
          columns = columns + 1

          continue
        }

        if (character === '\t') {
          columns = columns + INDENT_SIZE

          continue
        }

        break
      }

      // the guide of a tab stop below the indentation: one space of a two space level still starts a guide (the rule of the
      // field before the code mirror, 2026-12-04)
      const guides = Math.ceil(columns / INDENT_SIZE)

      if (guides > 0) {
        ranges.push(Decoration.line({ attributes: { style: `--guides: ${guides}` } }).range(line.from))
      }

      pos = line.to + 1
    }
  }

  return Decoration.set(ranges, true)
}

/**
 * The layer of the guides of the indentation, which follows the lines on the screen.
 */
export const guidesLayer = ViewPlugin.fromClass(
  class {
    /**
     * The guides of the lines the view shows.
     */
    decorations: DecorationSet

    constructor(editor: EditorView) {
      this.decorations = guidesOf(editor)
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = guidesOf(update.view)
      }
    }
  },
  {
    decorations: (plugin) => {
      return plugin.decorations
    },
  },
)
