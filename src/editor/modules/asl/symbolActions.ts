import type { Extension } from '@codemirror/state'
import { EditorView, hoverTooltip, keymap } from '@codemirror/view'
import { t as tr } from '../i18n/i18n.ts'
import {
  aslSymbolsOf,
  describeVariableOf,
  isRenameable,
  jumpTargetAt,
  labelDefinitionOf,
  occurrencesOf,
  symbolAt,
  wordOf,
  type AslSymbol,
  type AslSymbolGroup,
  type AslSymbols,
} from './sourceSymbols.ts'
import { systemVariableOf, systemVariableTypeOf } from './systemVariables.ts'

/**
 * What the editor asks of its host when the author presses `F2` on a name.
 */
export type AslRenameRequest = {
  /**
   * The word the source writes: the variable with its sigil, or the name of a label.
   */
  readonly name: string
  /**
   * The group of the name: a variable or a label.
   */
  readonly group: AslSymbolGroup
  /**
   * How many places of the script carry the name.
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
   * Writes the new word into every place of the script, in one change of the editor.
   *
   * @param next The new word: a variable with its sigil, or the name of a label.
   */
  readonly apply: (next: string) => void
}

/**
 * Tells whether a sigil is one of the variables of the author: the six scopes, without the system variable.
 *
 * @param sigil The sigil to test.
 *
 * @returns True for the sigils of the variables the script declares by its `set`.
 */
function isVariableSigil(sigil: string): boolean {
  return ['#', '&', '$', '§', '@', '£'].includes(sigil)
}

/**
 * The word a rename writes: the sigil typed in the input, or the sigil of the name when the author left it out.
 *
 * @remarks
 * The input of the rename shows the word of the variable with its sigil, and the author may change the sigil with it:
 * the `#x` and the `$x` are two variables, and a rename that takes the sigil writes the whole word into every place of
 * the old one (2026-12-14, the owner).
 *
 * @param symbol The name the rename is of.
 * @param next The text of the input.
 *
 * @returns The word to write, or an empty string when the input names nothing.
 */
function renamedWordOf(symbol: AslSymbol, next: string): string {
  if (next === '') {
    return ''
  }

  if (symbol.group !== 'variable') {
    return next
  }

  const sigil = next[0] ?? ''

  if (sigil === '^' || isVariableSigil(sigil)) {
    if (next.length > 1) {
      return next
    }

    return ''
  }

  return `${symbol.sigil}${next}`
}

/**
 * One change of a rename: the place of a name and the word to write there.
 */
type ChangeOfRename = {
  readonly from: number
  readonly to: number
  readonly insert: string
}

/**
 * The change of the editor that writes a word into every place of a name.
 *
 * @param places The places of the name.
 * @param next The word to write.
 *
 * @returns The changes of the transaction, in the order of the source.
 */
function changesOfRename(places: readonly AslSymbol[], next: string): ChangeOfRename[] {
  return places.map((place) => {
    return { from: place.from, to: place.to, insert: next }
  })
}

/**
 * The other panel a name of the script can jump to, when the panel of the name defines it nowhere.
 *
 * @remarks
 * The dialog of the scripts shows two texts: the main script and the instance script. An instance script can use a
 * variable or jump to a label the main script defines, and the host of the editors is what reads the other text
 * (2026-12-14, the owner).
 */
export type AslCrossPanelJump = {
  /**
   * Reads the definition of a name in the other panel.
   *
   * @param symbol The name of the panel of the caret.
   *
   * @returns The name of the definition in the other panel, or `undefined` when it has none.
   */
  readonly targetOf: (symbol: AslSymbol) => AslSymbol | undefined
  /**
   * Opens the panel of the other text, on the definition.
   *
   * @param target The name of the definition in the other panel.
   */
  readonly jumpTo: (target: AslSymbol) => void
}

/**
 * The editor that jumps from a name to the place of its definition, on a `Ctrl` (or `Cmd`) click.
 *
 * @remarks
 * A variable of a script is declared by its first `set` and assigned wherever the script needs it: the click goes to
 * the **assignment above** the name, and a `goto` or `gosub` goes to its `>>label` (2026-12-14, the owner). The jump
 * puts the caret on the name and scrolls the line into the middle of the field. A panel that has no definition of its
 * own asks the other panel of the dialog: the instance script of an entity can use the names the main script defines.
 *
 * @param otherPanel The other panel of the dialog, when the field has one.
 *
 * @returns The extension of the editor.
 */
export function definitionJumpsOf(otherPanel?: AslCrossPanelJump): Extension {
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

      const symbols = aslSymbolsOf(view.state.doc.toString())
      const target = jumpTargetAt(symbols, place)

      if (target !== undefined) {
        event.preventDefault()
        view.dispatch({
          selection: { anchor: target.target.from + target.target.sigil.length },
          effects: EditorView.scrollIntoView(target.target.from, { y: 'center' }),
        })
        view.focus()

        return true
      }

      // a system variable, a name without a definition and the definition itself have no place to jump to
      if (otherPanel === undefined) {
        return false
      }

      const symbol = symbolAt(symbols, place)

      if (symbol === undefined) {
        return false
      }

      const otherTarget = otherPanel.targetOf(symbol)

      if (otherTarget === undefined) {
        return false
      }

      event.preventDefault()
      otherPanel.jumpTo(otherTarget)

      return true
    },
  })
}

/**
 * The box of the tooltip of a name.
 *
 * @param title The word of the name.
 * @param description The kind of the name: the scope and the type of a variable, or the label.
 * @param note The line of the assignment or of the label, when the script has one.
 *
 * @returns The box of the popup.
 */
function symbolPopupOf(title: string, description: string, note: string | undefined): HTMLElement {
  const dom = document.createElement('div')
  const line = document.createElement('p')
  const namePart = document.createElement('code')

  dom.className = 'asl-symbol-popup'
  line.className = 'asl-symbol-popup-value'
  namePart.textContent = title
  line.append(namePart)
  line.append(document.createTextNode(` — ${description}`))
  dom.append(line)

  if (note !== undefined) {
    const noteElement = document.createElement('p')

    noteElement.className = 'asl-symbol-popup-note'
    noteElement.textContent = note
    dom.append(noteElement)
  }

  return dom
}

/**
 * Builds the popup of a name of the script.
 *
 * @remarks
 * A system variable says its type and what the engine reads it for; a variable of the script says the scope and the
 * type of its sigil, and the line where it is first assigned.
 *
 * @param symbols The names of the script.
 * @param symbol The name under the pointer.
 *
 * @returns The box of the tooltip.
 */
function popupOf(symbols: AslSymbols, symbol: AslSymbol): HTMLElement {
  if (symbol.group === 'variable') {
    const first = symbols.assignments.get(`${symbol.sigil}${symbol.name.toLowerCase()}`)?.[0]
    let note: string | undefined

    if (symbol.sigil === '^') {
      const info = systemVariableOf(symbol.name)
      const type = info?.type ?? systemVariableTypeOf(symbol.name)
      let description = tr('ui.modules.asl.symbolActions.systemVariable')

      if (type !== undefined) {
        description = tr('ui.modules.asl.symbolActions.systemVariableP0', { p0: type })
      }

      note = info?.description ?? tr('asl.symbolRuntime')

      return symbolPopupOf(wordOf(symbol), description, note)
    }

    if (first !== undefined) {
      note = tr('ui.modules.asl.symbolActions.firstAssignedAtLineP0', { p0: first.line })
    }

    return symbolPopupOf(wordOf(symbol), describeVariableOf(symbol.sigil), note)
  }

  const definition = labelDefinitionOf(symbols, symbol)
  let note = tr('ui.modules.asl.symbolActions.theScriptHasNoSuchLabel')

  if (definition !== undefined) {
    note = tr('ui.modules.asl.symbolActions.definedAtLineP0', { p0: definition.line })
  }

  return symbolPopupOf(symbol.name, 'label', note)
}

/**
 * The tooltip of a variable or of a label, over its name.
 *
 * @remarks
 * A variable of the script says its scope and its type, which ride on its sigil, and the line of its first assignment;
 * a system variable says its type and the description the engine reads it for; a label says that it is a label and the
 * line of its `>>name` mark (2026-12-14, the owner). The popup is a body tooltip, the way the message of a problem is:
 * it stands over the widgets of the dock.
 *
 * @returns The extension of the editor.
 */
export function variableTooltipsOf(): Extension {
  return hoverTooltip((view, pos) => {
    const symbols = aslSymbolsOf(view.state.doc.toString())
    const symbol = symbolAt(symbols, pos)

    if (symbol === undefined) {
      return null
    }

    return {
      pos: symbol.from,
      end: symbol.to,
      above: true,
      create: (): { dom: HTMLElement } => {
        return { dom: popupOf(symbols, symbol) }
      },
    }
  })
}

/**
 * The editor that starts the rename of a name on `F2`.
 *
 * @remarks
 * The key reads the name the caret stands on, and gives the host the places of it: the host opens its input, and the
 * `apply` of the request writes the word into every place in one change of the source, so the undo takes the whole
 * rename back at once. A variable of another sigil is another variable, so the places are the ones of the name of the
 * caret; the input may write another sigil and take the whole word with it (2026-12-14, the owner).
 *
 * @param request The host that asks for the new name.
 *
 * @returns The extension of the editor.
 */
export function renamesOf(request: (rename: AslRenameRequest) => void): Extension {
  return keymap.of([
    {
      key: 'F2',
      run: (view: EditorView): boolean => {
        const symbols = aslSymbolsOf(view.state.doc.toString())
        const symbol = symbolAt(symbols, view.state.selection.main.head)

        // the system variables are read only: a rename of one would name nothing
        if (symbol === undefined || !isRenameable(symbol)) {
          return false
        }

        const places = occurrencesOf(symbols, symbol)
        const box = view.coordsAtPos(symbol.from)

        if (box === null) {
          return false
        }

        request({
          name: wordOf(symbol),
          group: symbol.group,
          count: places.length,
          left: box.left,
          top: box.bottom,
          apply: (next: string): void => {
            const word = renamedWordOf(symbol, next)

            if (word === '' || word === wordOf(symbol)) {
              return
            }

            view.dispatch({ changes: changesOfRename(places, word) })
            view.focus()
          },
        })

        return true
      },
    },
  ])
}
