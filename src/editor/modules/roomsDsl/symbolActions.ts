import type { Extension } from '@codemirror/state'
import { EditorView, hoverTooltip, keymap } from '@codemirror/view'
import {
  declarationOf,
  jumpTargetAt,
  occurrencesOf,
  roomsSymbolsOf,
  symbolAt,
  type RoomsSymbol,
  type RoomsSymbolGroup,
} from './sourceSymbols.ts'

/**
 * What the editor asks of its host when the author presses `F2` on a name.
 */
export type RoomsRenameRequest = {
  /**
   * The name the author wants to rename, without the `$` of a variable and without the quotes of a quoted word.
   */
  readonly name: string
  /**
   * The group of the name: a definition, a variable or a cursor.
   */
  readonly group: RoomsSymbolGroup
  /**
   * How many places of the source carry the name.
   */
  readonly count: number
  /**
   * The left side of the box of the name, on the screen.
   */
  readonly left: number
  /**
   * The bottom of the box of the name, on the screen.
   */
  readonly top: number
  /**
   * Writes the new name into every place of the source, in one change of the editor.
   *
   * @param next The new name, without the `$` of a variable.
   */
  readonly apply: (next: string) => void
}

/**
 * The word a rename writes in the place of a name.
 *
 * @remarks
 * A name between quotes keeps its quotes: the quotes are the way the source says that the name has a space in it, and a
 * rename that dropped them would break the line.
 *
 * @param symbol The place of the name.
 * @param next The new name.
 *
 * @returns The text to write in the place.
 */
function writtenNameOf(symbol: RoomsSymbol, next: string): string {
  if (!symbol.quoted) {
    return next
  }

  return `"${next.replaceAll('"', '\\"')}"`
}

/**
 * The change of the editor that writes a name into every place of it.
 *
 * @param symbols The places of the name.
 * @param next The new name.
 *
 * @returns The changes of the transaction, in the order of the source.
 */
function changesOfRename(
  symbols: readonly RoomsSymbol[],
  next: string,
): Array<{ readonly from: number; readonly to: number; readonly insert: string }> {
  return symbols.map((symbol) => {
    if (symbol.quoted) {
      return { from: symbol.from, to: symbol.to, insert: writtenNameOf(symbol, next) }
    }

    // the sigil of a variable stays: the rename writes the name, and the `$` is the way the source reads it
    return { from: symbol.from + symbol.sigil.length, to: symbol.to, insert: next }
  })
}

/**
 * The editor that jumps from the name of a definition or of a variable to the line that declares it, on a `Ctrl` (or
 * `Cmd`) click.
 *
 * @remarks
 * The rooms of a `.rooms` source name a definition (`room add 500 350 500 room-with-tiles`), and a source of a few
 * thousand lines hides the block far from the line the author reads; a `$variable` is the same. The jump puts the caret
 * on the name of the declaration and scrolls the line into the middle of the field (2026-12-12, the owner: 445 and 446).
 *
 * @returns The extension of the editor.
 */
export function definitionJumpsOf(): Extension {
  return EditorView.domEventHandlers({
    mousedown(event, view) {
      // the `Mod` of the editor: the control on a window, the command on a mac
      if (!event.ctrlKey && !event.metaKey) {
        return false
      }

      const place = view.posAtCoords({ x: event.clientX, y: event.clientY })

      if (place === null) {
        return false
      }

      const target = jumpTargetAt(roomsSymbolsOf(view.state.doc.toString()), place)

      // a cursor name, the built-in `default` and a declaration itself have no line to jump to
      if (target === undefined) {
        return false
      }

      event.preventDefault()
      view.dispatch({
        selection: { anchor: target.declaration.from + target.declaration.sigil.length },
        effects: EditorView.scrollIntoView(target.declaration.from, { y: 'center' }),
      })
      view.focus()

      return true
    },
  })
}

/**
 * Builds the popup of the value of a variable.
 *
 * @param name The name of the variable, without the `$`.
 * @param value The value of the definition, the way the author wrote it.
 * @param resolved The value with the variables before it expanded, when it differs from the written one.
 *
 * @returns The box of the popup.
 */
function variablePopupOf(name: string, value: string, resolved: string | undefined): HTMLElement {
  const dom = document.createElement('div')
  const line = document.createElement('p')

  const namePart = document.createElement('code')

  dom.className = 'rooms-variable-popup'
  line.className = 'rooms-variable-popup-value'
  namePart.textContent = `$${name}`
  line.append(namePart)
  line.append(document.createTextNode(` = ${value}`))

  if (resolved !== undefined) {
    const expanded = document.createElement('p')

    expanded.className = 'rooms-variable-popup-resolved'
    expanded.textContent = `= ${resolved}`
    dom.append(line, expanded)

    return dom
  }

  dom.append(line)

  return dom
}

/**
 * The tooltip of the value of a `$variable`, over the name of it.
 *
 * @remarks
 * The source of a level is written with variables for the sizes of the rooms (`$corridorHeight = 400`), and the value of
 * one is far above the line it stands on. The tooltip reads the value from the variables of the source and shows it over
 * the name (2026-12-12, the owner). The popup is a body tooltip, the way the message of a problem is: it stands over the
 * widgets of the dock.
 *
 * @returns The extension of the editor.
 */
export function variableTooltipsOf(): Extension {
  return hoverTooltip((view, pos) => {
    const symbols = roomsSymbolsOf(view.state.doc.toString())
    const symbol = symbolAt(symbols, pos)

    if (symbol?.group !== 'variable') {
      return null
    }

    const value = symbols.variables.get(symbol.name)

    if (value === undefined) {
      return null
    }

    return {
      pos: symbol.from,
      end: symbol.to,
      above: true,
      create: (): { dom: HTMLElement } => {
        let resolved: string | undefined

        if (value.resolved !== value.value) {
          resolved = value.resolved
        }

        return { dom: variablePopupOf(symbol.name, value.value, resolved) }
      },
    }
  })
}

/**
 * The editor that starts the rename of a name on `F2`.
 *
 * @remarks
 * The key reads the name the caret stands on, and gives the host the places of it: the host opens its input, and the
 * `apply` of the request writes the name into every place in one change of the source, so the undo takes the whole
 * rename back at once (2026-12-12, the owner).
 *
 * @param request The host that asks for the new name.
 *
 * @returns The extension of the editor.
 */
export function renamesOf(request: (rename: RoomsRenameRequest) => void): Extension {
  return keymap.of([
    {
      key: 'F2',
      run: (view: EditorView): boolean => {
        const symbols = roomsSymbolsOf(view.state.doc.toString())
        const symbol = symbolAt(symbols, view.state.selection.main.head)

        if (symbol === undefined) {
          return false
        }

        const declaration = declarationOf(symbols, symbol)

        // a name the source does not declare (`default`, a use of a variable before its line) has no place to rename
        if (declaration === undefined) {
          return false
        }

        const places = occurrencesOf(symbols, symbol)
        const box = view.coordsAtPos(symbol.from)

        if (box === null) {
          return false
        }

        request({
          name: symbol.name,
          group: symbol.group,
          count: places.length,
          left: box.left,
          top: box.bottom,
          apply: (next: string): void => {
            if (next === '' || next === symbol.name) {
              return
            }

            view.dispatch({ changes: changesOfRename(places, next) })
            view.focus()
          },
        })

        return true
      },
    },
  ])
}
