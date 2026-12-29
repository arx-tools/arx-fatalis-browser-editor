import type { Extension } from '@codemirror/state'
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view'
import { entityReferenceAtOf } from './entityReferences.ts'
import {
  aslSymbolsOf,
  jumpTargetAt,
  occurrencesOf,
  symbolAt,
  type AslSymbol,
  type AslSymbols,
} from './sourceSymbols.ts'

/**
 * The class of the other places of the name the caret stands on.
 */
export const OCCURRENCE_CLASS = 'asl-occurrence'

/**
 * The class of the place the caret itself stands on, which is a step stronger than the rest.
 */
export const CURRENT_OCCURRENCE_CLASS = 'asl-occurrence-current'

/**
 * The class of a name the control key turns into a link, under the pointer.
 */
export const JUMP_TARGET_CLASS = 'asl-jump-target'

/**
 * The range of a name the control key turns into a link.
 */
type JumpTargetRange = {
  /**
   * The first character of the name.
   */
  readonly from: number
  /**
   * The character after the name.
   */
  readonly to: number
}

/**
 * Reads the name the caret stands on.
 *
 * @remarks
 * The caret at the end of a name is on the name too, the way the VS Code marks the occurrences there as well.
 *
 * @param symbols The names of the script.
 * @param offset The offset of the caret, from the start of the source.
 *
 * @returns The name at the caret, or `undefined` when it stands between the names.
 */
function symbolOfCaret(symbols: AslSymbols, offset: number): AslSymbol | undefined {
  const atCaret = symbolAt(symbols, offset)

  if (atCaret !== undefined) {
    return atCaret
  }

  if (offset === 0) {
    return undefined
  }

  return symbolAt(symbols, offset - 1)
}

/**
 * The boxes of the other places of the name the caret stands on.
 *
 * @remarks
 * The occurrences of a variable and of a label are marked while the caret is on the name: the highlight of the word of
 * the VS Code, over the names of a script (2026-12-14, the owner). The place under the caret is always marked; the
 * other places show when the name stands more than once.
 *
 * @returns The extension of the editor.
 */
export function occurrenceHighlightsOf(): Extension {
  return ViewPlugin.fromClass(
    class {
      /**
       * The boxes of the places of the name of the caret.
       */
      decorations: DecorationSet

      /**
       * The view of the plugin, so the boxes follow the caret.
       */
      private readonly view: EditorView

      /**
       * Builds the boxes of the name the caret stands on.
       *
       * @param view The view of the editor.
       */
      constructor(view: EditorView) {
        this.view = view
        this.decorations = this.build()
      }

      /**
       * Follows the caret and the text.
       *
       * @param update The update of the view.
       */
      update(update: ViewUpdate): void {
        if (update.docChanged || update.selectionSet) {
          this.decorations = this.build()
        }
      }

      /**
       * The boxes of the places of the name.
       *
       * @returns The marks of the places, from the source.
       */
      build(): DecorationSet {
        const symbols = aslSymbolsOf(this.view.state.doc.toString())
        const symbol = symbolOfCaret(symbols, this.view.state.selection.main.head)

        if (symbol === undefined) {
          return Decoration.none
        }

        const places = occurrencesOf(symbols, symbol)

        return Decoration.set(
          places.map((place) => {
            let className = OCCURRENCE_CLASS

            if (place.from === symbol.from) {
              className = `${OCCURRENCE_CLASS} ${CURRENT_OCCURRENCE_CLASS}`
            }

            return Decoration.mark({ class: className }).range(place.from, place.to)
          }),
          true,
        )
      }
    },
    {
      decorations: (plugin) => {
        return plugin.decorations
      },
    },
  )
}

/**
 * The underline of a name the control key turns into a link, under the pointer.
 *
 * @remarks
 * A `Ctrl` (or `Cmd`) click jumps to the assignment above a variable and to the label of a `goto` or `gosub`, and the
 * editor says which names are links while the key is held: the name under the pointer takes an underline, the way the
 * VS Code shows a link (2026-12-14, the owner). The plugin follows the key on the window, because the pointer may
 * stand over the field while the keyboard is elsewhere, and it marks the name under the pointer only. A panel that has
 * no definition of its own asks the other panel of the dialog: the instance script of an entity can use the names the
 * main script defines.
 *
 * @param otherTargetOf Reads the definition of a name in the other panel, when the field has one.
 * @param entityTargetOf Reads the entity reference of a plain word, when the level has one.
 *
 * @returns The extension of the editor.
 */
export function jumpTargetHighlightsOf(
  otherTargetOf?: (symbol: AslSymbol) => AslSymbol | undefined,
  entityTargetOf?: (name: string) => unknown,
): Extension {
  return ViewPlugin.fromClass(
    class {
      /**
       * The underline of the name under the pointer, while the key is held.
       */
      decorations: DecorationSet = Decoration.none

      /**
       * The view of the plugin, so the name under the pointer is read from the editor of the moment.
       */
      private readonly view: EditorView

      /**
       * Whether the control key is held.
       */
      private held = false

      /**
       * The last place of the pointer over the field, on the screen.
       */
      private pointer: { readonly x: number; readonly y: number } | undefined

      /**
       * The name under the pointer, while it has the underline.
       */
      private underlined: JumpTargetRange | undefined

      /**
       * Follows the control key while the pointer stands on the field.
       */
      private readonly onKeyDown: (event: KeyboardEvent) => void

      /**
       * Drops the underline when the control key goes up.
       */
      private readonly onKeyUp: (event: KeyboardEvent) => void

      /**
       * Drops the underline when the window loses the focus: the key up of a window that is gone never comes.
       */
      private readonly onBlur: () => void

      /**
       * Follows the pointer over the field.
       */
      private readonly onMouseMove: (event: MouseEvent) => void

      /**
       * Drops the underline when the pointer leaves the field.
       */
      private readonly onMouseLeave: () => void

      /**
       * Builds the underline of the field.
       *
       * @param view The view of the editor.
       */
      constructor(view: EditorView) {
        this.view = view
        this.onKeyDown = (event: KeyboardEvent): void => {
          if (event.key === 'Control' || event.key === 'Meta') {
            this.setHeld(true)
          }
        }

        this.onKeyUp = (event: KeyboardEvent): void => {
          if (event.key === 'Control' || event.key === 'Meta') {
            this.setHeld(false)
          }
        }

        this.onBlur = (): void => {
          this.setHeld(false)
        }

        this.onMouseMove = (event: MouseEvent): void => {
          this.pointer = { x: event.clientX, y: event.clientY }

          if (this.held) {
            this.refresh()
          }
        }

        this.onMouseLeave = (): void => {
          this.pointer = undefined

          if (this.held) {
            this.refresh()
          }
        }

        globalThis.addEventListener('keydown', this.onKeyDown)
        globalThis.addEventListener('keyup', this.onKeyUp)
        globalThis.addEventListener('blur', this.onBlur)
        view.contentDOM.addEventListener('mousemove', this.onMouseMove)
        view.contentDOM.addEventListener('mouseleave', this.onMouseLeave)
      }

      /**
       * Reads the name under the pointer again when the text moves under it.
       *
       * @param update The update of the view.
       */
      update(update: ViewUpdate): void {
        if (this.held && (update.docChanged || update.viewportChanged)) {
          this.draw(this.targetOfPointer())
        }
      }

      /**
       * Stops the listeners when the plugin goes.
       */
      destroy(): void {
        globalThis.removeEventListener('keydown', this.onKeyDown)
        globalThis.removeEventListener('keyup', this.onKeyUp)
        globalThis.removeEventListener('blur', this.onBlur)
        this.view.contentDOM.removeEventListener('mousemove', this.onMouseMove)
        this.view.contentDOM.removeEventListener('mouseleave', this.onMouseLeave)
      }

      /**
       * Puts the underline of the pointer on the field, or takes it off.
       *
       * @param value Whether the control key is held.
       */
      setHeld(value: boolean): void {
        if (this.held === value) {
          return
        }

        this.held = value
        this.refresh()
      }

      /**
       * Reads the name under the pointer and redraws the underline.
       */
      refresh(): void {
        const symbol = this.targetOfPointer()

        if (symbol?.from === this.underlined?.from && symbol?.to === this.underlined?.to) {
          return
        }

        this.draw(symbol)
        this.view.dispatch({})
      }

      /**
       * Puts the underline on a name, or drops it.
       *
       * @param target The name under the pointer, when the pointer stands on a link.
       */
      draw(target: JumpTargetRange | undefined): void {
        this.underlined = target

        if (target === undefined) {
          this.decorations = Decoration.none

          return
        }

        this.decorations = Decoration.set([Decoration.mark({ class: JUMP_TARGET_CLASS }).range(target.from, target.to)])
      }

      /**
       * Reads the name under the pointer.
       *
       * @returns The name the control click would jump from, or `undefined` when the pointer is not on one.
       */
      targetOfPointer(): JumpTargetRange | undefined {
        if (!this.held || this.pointer === undefined) {
          return undefined
        }

        const place = this.view.posAtCoords(this.pointer)

        if (place === null) {
          return undefined
        }

        const text = this.view.state.doc.toString()
        const symbols = aslSymbolsOf(text)
        const target = jumpTargetAt(symbols, place)

        if (target !== undefined) {
          return target.symbol
        }

        if (otherTargetOf !== undefined) {
          const symbol = symbolAt(symbols, place)

          if (symbol !== undefined && otherTargetOf(symbol) !== undefined) {
            return symbol
          }
        }

        if (entityTargetOf !== undefined) {
          const reference = entityReferenceAtOf(text, place)

          if (reference !== undefined && entityTargetOf(reference.name) !== undefined) {
            return reference
          }
        }

        return undefined
      }
    },
    {
      decorations: (plugin) => {
        return plugin.decorations
      },
    },
  )
}
