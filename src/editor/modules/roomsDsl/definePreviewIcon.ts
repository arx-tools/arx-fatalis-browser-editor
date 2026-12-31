import type { Extension } from '@codemirror/state'
import {
  Decoration,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from '@codemirror/view'
import { foldedRanges } from '@codemirror/language'
import { t } from '../i18n/i18n.ts'
import { hideDefinitionPreview, showDefinitionPreviewOf } from './definitionPreview.ts'
import { roomsSymbolsOf, type RoomsSymbol } from './sourceSymbols.ts'

/**
 * The paths of the `Box` of the lucide icons, the icon the owner asked for.
 *
 * @remarks
 * The widget of the field is a plain DOM node, and the rows of the editor are built without vue: the icon is the svg of
 * the lucide set, with its own paths (2026-12-12, the owner).
 */
const BOX_PATHS: readonly string[] = [
  'M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z',
  'm3.3 7 8.7 5 8.7-5',
  'M12 22V12',
]

/**
 * The icon of the preview of a definition: a `Box` in the line of the `define`, after the name of it.
 */
class DefinePreviewIcon extends WidgetType {
  /**
   * The name of the definition the icon belongs to.
   */
  private readonly name: string

  /**
   * The source of the field, read when the pointer stands on the icon.
   */
  private readonly source: () => string

  /**
   * Builds the icon of a definition.
   *
   * @param name The name of the definition.
   * @param source The source of the field of the moment.
   */
  constructor(name: string, source: () => string) {
    super()
    this.name = name
    this.source = source
  }

  /**
   * Whether another icon stands for the same definition: the editor keeps the DOM of the old one then.
   *
   * @param other The widget to compare.
   *
   * @returns Whether the two icons stand for the same name.
   */
  override eq(other: DefinePreviewIcon): boolean {
    return other.name === this.name
  }

  /**
   * The editor keeps its own handling of the events of the widget: a press on the icon does not move the caret.
   *
   * @returns True, so the code mirror ignores the events of the icon.
   */
  override ignoreEvent(): boolean {
    return true
  }

  /**
   * Builds the button of the icon.
   *
   * @returns The button, with the hook of the preview.
   */
  override toDOM(): HTMLElement {
    const button = document.createElement('button')
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')

    button.type = 'button'
    button.className = 'rooms-define-preview-icon'
    button.setAttribute('aria-label', t('roomsDsl.previewRoom', { name: this.name }))
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('width', '14')
    svg.setAttribute('height', '14')
    svg.setAttribute('fill', 'none')
    svg.setAttribute('stroke', 'currentColor')
    svg.setAttribute('stroke-width', '2')
    svg.setAttribute('stroke-linecap', 'round')
    svg.setAttribute('stroke-linejoin', 'round')
    svg.setAttribute('aria-hidden', 'true')

    for (const path of BOX_PATHS) {
      const element = document.createElementNS('http://www.w3.org/2000/svg', 'path')

      element.setAttribute('d', path)
      svg.append(element)
    }

    button.append(svg)

    button.addEventListener('mouseenter', () => {
      showDefinitionPreviewOf(this.source(), this.name, button.getBoundingClientRect())
    })
    button.addEventListener('mouseleave', () => {
      hideDefinitionPreview()
    })
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
      event.stopPropagation()
    })

    return button
  }
}

/**
 * The icon of the room preview after the name of every `define` of the source.
 *
 * @remarks
 * The icon stands between the name and the `{` of the block, the place the owner asked for: a hover opens the turning
 * room of the definition (2026-12-12, 444). The places come from the names of the source, so a word of a comment or a
 * broken `define` line has no icon.
 *
 * @returns The extension of the editor.
 */
export function definePreviewIconsOf(): Extension {
  return ViewPlugin.fromClass(
    class {
      /**
       * The icons of the lines of the view.
       */
      decorations: DecorationSet

      /**
       * The view of the plugin, for the source the icons read of the moment.
       */
      private readonly view: EditorView

      /**
       * Builds the icons of the source of the view.
       *
       * @param view The view of the editor.
       */
      constructor(view: EditorView) {
        this.view = view
        this.decorations = this.build()
      }

      /**
       * Rebuilds the icons when the text of the source changes.
       *
       * @param update The update of the view.
       */
      update(update: ViewUpdate): void {
        const foldsChanged = foldedRanges(update.state) !== foldedRanges(update.startState)

        if (foldsChanged || update.docChanged) {
          this.decorations = this.build()
        }
      }

      /**
       * The icons of the definitions of the text.
       *
       * @returns The icons, after the names of the definitions.
       */
      build(): DecorationSet {
        const folded = foldedRanges(this.view.state)
        const source = this.view.state.doc.toString()

        const icons = roomsSymbolsOf(source).symbols.filter((symbol) => {
          if (symbol.kind !== 'definition') {
            return false
          }

          let hidden = false

          folded.between(symbol.to, symbol.to, () => {
            hidden = true
          })

          return !hidden
        })

        return Decoration.set(
          icons.map((symbol: RoomsSymbol) => {
            return Decoration.widget({
              widget: new DefinePreviewIcon(symbol.name, (): string => {
                return this.view.state.doc.toString()
              }),
              side: 1,
            }).range(symbol.to)
          }),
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
