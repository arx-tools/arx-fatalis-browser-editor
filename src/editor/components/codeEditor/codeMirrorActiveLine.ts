import { ViewPlugin, type EditorView, type ViewUpdate } from '@codemirror/view'

/**
 * The place the faint lines of the row of the caret start at: the end of the text of the line.
 *
 * @remarks
 * The field marks the row of the caret with a faint line at its top and its bottom, from the end of the text of the
 * row to the end of the field, the way the editors of the trade show where the caret stands. The code mirror draws the
 * class of the row, but its box starts at the left of the content; the plugin measures the end of the text and passes
 * it to the CSS (2026-12-09, the owner).
 */
export const activeLineMeasure = ViewPlugin.fromClass(
  class {
    /**
     * The editor the plugin measures.
     */
    private readonly editor: EditorView
    /**
     * Whether the next frame is already asked for.
     */
    private scheduled = false
    /**
     * Whether the plugin is gone: the frame it asked for says nothing any more.
     */
    private gone = false
    /**
     * The measure of the row, bound for the listener of the scroll.
     */
    private readonly measure: () => void

    constructor(editor: EditorView) {
      this.editor = editor
      this.measure = (): void => {
        this.schedule()
      }

      editor.scrollDOM.addEventListener('scroll', this.measure)
      // the plugins are built before the view has its document, and a measure of a row is not allowed during an update:
      // the field measures itself on the frame after the change (2026-12-09)
      this.schedule()
    }

    update(update: ViewUpdate): void {
      // a decoration can replace the row of the caret without changing the selection or the document: the diagnostics
      // arrive after the script opens, so the place of the markers is measured again after every transaction
      if (
        update.selectionSet ||
        update.docChanged ||
        update.geometryChanged ||
        update.viewportChanged ||
        update.transactions.length > 0
      ) {
        this.schedule()
      }
    }

    destroy(): void {
      this.gone = true
      this.editor.scrollDOM.removeEventListener('scroll', this.measure)
    }

    /**
     * Asks for a measure on the next frame, once, however many changes come in one.
     */
    schedule(): void {
      if (this.scheduled) {
        return
      }

      this.scheduled = true
      requestAnimationFrame(() => {
        this.scheduled = false

        if (!this.gone) {
          this.mark(this.editor)
        }
      })
    }

    /**
     * Puts the place of the end of the text of the row of the caret on the element of the row.
     *
     * @param editor The editor to measure.
     */
    mark(editor: EditorView): void {
      const line = editor.state.doc.lineAt(editor.state.selection.main.head)
      const { node } = editor.domAtPos(line.from)
      let start = node.parentElement

      if (node.nodeType === Node.ELEMENT_NODE) {
        start = node as HTMLElement
      }

      const dom = start?.closest<HTMLElement>('.cm-line')

      if (dom === null || dom === undefined) {
        return
      }

      const end = editor.coordsAtPos(line.to)

      if (end === null) {
        return
      }

      const rect = dom.getBoundingClientRect()
      const offset = Math.max(0, Math.round(end.left - rect.left))

      dom.style.setProperty('--active-line-from', `${offset.toString()}px`)
    }
  },
)
