import { offsetLinesOf } from '../editorText/lines.ts'
import { t as tr } from '../i18n/i18n.ts'
import { aslTokensOf, type AslToken } from './tokens.ts'

/**
 * The sigils of the variables: the first three are global, the next three are local, and the `^` marks a system
 * variable of the engine.
 *
 * @remarks
 * The type of a variable comes from its sigil, the way the engine reads it: there is no declaration, the first `set`
 * creates the variable, and every use reads the type of the sigil (2026-12-14, the owner: the tooltip shows the scope
 * and the type).
 */
const VARIABLE_SIGILS = new Set(['#', '&', '$', '§', '@', '£'])

/**
 * The sigil of a system variable.
 */
const SYSTEM_SIGIL = '^'

/**
 * The sigils of the names an interpolation may hold: the six of the variables and the `^` of the system variables.
 */
const INTERPOLATION_SIGILS = new Set([...VARIABLE_SIGILS, SYSTEM_SIGIL])

/**
 * The commands that jump to a label.
 */
const REFERENCE_COMMANDS = new Set(['goto', 'gosub'])

/**
 * The command that assigns a variable.
 */
const SET_COMMAND = 'set'

/**
 * What a name of a script is at the place it stands on.
 */
export type AslSymbolKind = 'variable-assignment' | 'variable' | 'label-definition' | 'label-reference'

/**
 * The group of a name: the places of the same name are of the same group.
 */
export type AslSymbolGroup = 'variable' | 'label'

/**
 * A name of a script, with the place it stands on.
 */
export type AslSymbol = {
  /**
   * What the name is at the place it stands on.
   */
  readonly kind: AslSymbolKind
  /**
   * The group of the name: the key of the other places of it.
   */
  readonly group: AslSymbolGroup
  /**
   * The name, without the sigil of a variable.
   */
  readonly name: string
  /**
   * The sigil of the variable, or an empty string for a label.
   *
   * @remarks
   * The sigil is the type and the scope of the variable, so a name with another sigil is another variable: the `#x`
   * and the `$x` are two of them, and a rename writes the places of one of them.
   */
  readonly sigil: string
  /**
   * The first character of the name, from the start of the source.
   *
   * @remarks
   * A variable keeps its sigil in the range of its word, so a pointer anywhere on `$height` reads the variable. The
   * name of an interpolation keeps its place inside the tildes: the range covers the name and not the marks.
   */
  readonly from: number
  /**
   * The character after the name of the source.
   */
  readonly to: number
  /**
   * The line of the script the name stands on, from one.
   */
  readonly line: number
  /**
   * The column of the first character of the name, from one.
   */
  readonly column: number
}

/**
 * The key of a name: the sigil and the lowercase name.
 *
 * @remarks
 * The engine lowercases a word before it compares it, so the `$Player` and the `$player` are the same variable; the
 * sigil is the type and the scope, so the `$player` and the `§player` are not.
 *
 * @param symbol The name of the source.
 *
 * @returns The key of the group of names.
 */
function keyOf(symbol: AslSymbol): string {
  return `${symbol.sigil}${symbol.name.toLowerCase()}`
}

/**
 * The names of a script, with the places of them.
 */
export type AslSymbols = {
  /**
   * Every name of the script, in the order of the text.
   */
  readonly symbols: readonly AslSymbol[]
  /**
   * The assignments of the variables, by the key of the name, in the order of the text.
   */
  readonly assignments: ReadonlyMap<string, readonly AslSymbol[]>
}

/**
 * Tells whether the word of a line is a command, by the way the engine compares it.
 *
 * @param token The token of the line.
 * @param command The command, lowercase and without underscores.
 *
 * @returns True when the token is the command.
 */
function isCommandOf(token: AslToken, command: string): boolean {
  if (token.kind !== 'command') {
    return false
  }

  return token.text.toLowerCase().replaceAll('_', '') === command
}

/**
 * Tells whether the text of a token is a space between two words.
 *
 * @param token The token of the line.
 *
 * @returns True for a run of the separators.
 */
function isSpaceOf(token: AslToken): boolean {
  return token.kind === 'plain' && token.text.trim() === ''
}

/**
 * Tells whether the token can be the name of a label after a jump.
 *
 * @remarks
 * A number, a string or a variable after a `goto` is a target the engine resolves at runtime, and not the mark of a
 * label the script can be read for; the names of the labels are words, the way the marks of the script write them.
 *
 * @param token The token of the target.
 *
 * @returns True when the token is a word of the script.
 */
function isWordToken(token: AslToken): boolean {
  return ['plain', 'command', 'flow', 'event', 'operator', 'flag'].includes(token.kind) && !isSpaceOf(token)
}

/**
 * The tokens of a line with the offset of each.
 */
type PlacedToken = {
  readonly token: AslToken
  readonly from: number
  readonly to: number
}

/**
 * Reads the tokens of a line, with the place of each.
 *
 * @param lineText The line of the script.
 * @param lineStart The offset the line starts at, from the start of the source.
 *
 * @returns The tokens of the line, in order.
 */
function placedTokensOf(lineText: string, lineStart: number): PlacedToken[] {
  const placed: PlacedToken[] = []
  let offset = lineStart

  for (const token of aslTokensOf(lineText)) {
    placed.push({ token, from: offset, to: offset + token.text.length })
    offset = offset + token.text.length
  }

  return placed
}

/**
 * The place of a name in the source of a script.
 */
type SymbolPlace = {
  readonly from: number
  readonly to: number
  readonly line: number
  readonly lineStart: number
}

/**
 * Builds a name of the source.
 *
 * @param kind What the name is at its place.
 * @param name The name, without the sigil.
 * @param sigil The sigil of the variable, or an empty string.
 * @param place The place of the name in the source.
 *
 * @returns The name, with the place of it.
 */
function symbolOf(kind: AslSymbolKind, name: string, sigil: string, place: SymbolPlace): AslSymbol {
  const { from, to, line, lineStart } = place
  let group: AslSymbolGroup = 'variable'

  if (kind.startsWith('label')) {
    group = 'label'
  }

  return {
    kind,
    group,
    name,
    sigil,
    from,
    to,
    line,
    column: from - lineStart + 1,
  }
}

/**
 * The command a token of a script writes, lowercase and without underscores, or an empty string.
 *
 * @param token The token of the script.
 *
 * @returns The name the engine compares.
 */
function normalizeCommandOf(token: AslToken): string {
  return token.text.toLowerCase().replaceAll('_', '')
}

/**
 * Tells whether a token assigns its variable: the token after a `set` command.
 *
 * @param placed The tokens of the line, with their places.
 * @param at The place of the token in them.
 *
 * @returns True when the token is the target of the `set` of the line.
 */
function assignmentAt(placed: readonly PlacedToken[], at: number): boolean {
  for (let before = at - 1; before >= 0; before--) {
    const entry = placed[before]

    if (entry === undefined || isSpaceOf(entry.token)) {
      continue
    }

    // another word of the line stands between the `set` and the token: the token is not its target. A `set` takes its
    // target right after it
    return entry.token.kind === 'command' && normalizeCommandOf(entry.token) === SET_COMMAND
  }

  return false
}

/**
 * The first operand after a token of the line: the word, the variable, the number or the string the command reads.
 *
 * @param placed The tokens of the line, with their places.
 * @param at The place of the token in them.
 *
 * @returns The operand after the token, or `undefined` when the line has none.
 */
function operandAfterOf(placed: readonly PlacedToken[], at: number): PlacedToken | undefined {
  for (let next = at + 1; next < placed.length; next++) {
    const entry = placed[next]

    if (entry === undefined || isSpaceOf(entry.token) || entry.token.kind === 'punctuation') {
      continue
    }

    return entry
  }

  return undefined
}

/**
 * Adds a place a `set` writes a variable to the assignments of the script.
 *
 * @param assignments The map of the variables and their assignments.
 * @param symbol The place of the `set` that writes the variable.
 */
function pushAssignmentOf(assignments: Map<string, AslSymbol[]>, symbol: AslSymbol): void {
  const key = keyOf(symbol)
  const places = assignments.get(key)

  if (places === undefined) {
    assignments.set(key, [symbol])

    return
  }

  places.push(symbol)
}

/**
 * The contents of the `~...~` interpolations of a text, with the place of each.
 *
 * @remarks
 * The tokenizer of the script keeps a quoted string as one token and a `~...~` as one token of its own, and the name
 * of a variable inside either is an interpolation the editor reads: `~§is_active~` inside a `HEROSAY` is a use of the
 * variable (2026-12-14, the owner).
 *
 * @param text The text of the token.
 *
 * @returns The places of the contents, without the tildes.
 */
function interpolationContentsOf(text: string): Array<{ readonly from: number; readonly to: number }> {
  const contents: Array<{ readonly from: number; readonly to: number }> = []
  let at = text.indexOf('~')

  while (at !== -1) {
    const from = at + 1
    const close = text.indexOf('~', from)
    let to = text.length

    if (close !== -1) {
      to = close
    }

    contents.push({ from, to })

    if (close === -1) {
      break
    }

    at = text.indexOf('~', close + 1)
  }

  return contents
}

/**
 * Reads the variables an interpolation names, and the place of each.
 *
 * @param token The token of the script, a string or an interpolation.
 * @param from The offset of the token, from the start of the source.
 * @param lineNumber The line of the token, from one.
 * @param lineStart The offset the line starts at, from the start of the source.
 *
 * @returns The names of the variables the interpolations of the token write.
 */
function interpolationSymbolsOf(token: AslToken, from: number, lineNumber: number, lineStart: number): AslSymbol[] {
  const symbols: AslSymbol[] = []

  for (const content of interpolationContentsOf(token.text)) {
    const inner = token.text.slice(content.from, content.to)
    const sigil = inner[0] ?? ''
    const name = inner.slice(1)

    if (name === '' || !INTERPOLATION_SIGILS.has(sigil)) {
      continue
    }

    symbols.push(
      symbolOf('variable', name, sigil, {
        from: from + content.from,
        to: from + content.to,
        line: lineNumber,
        lineStart,
      }),
    )
  }

  return symbols
}

/**
 * Reads the names of a script, with the place of each.
 *
 * @remarks
 * The names are the variables of the sigils (`#`, `&`, `$`, `§`, `@`, `£`, and the `^` of the system variables), the
 * names inside the interpolations (`~§is_active~`), the labels (`>>name`) and the targets of the `goto` and `gosub`
 * commands. The variables are the names the engine owns: a `set` writes one, a use reads one, and the type and the
 * scope ride on the sigil, so the table is the reading of the editor's jump (the assignment above), tooltip (the scope
 * and the type), highlight (the places of a name) and rename (the places of a name in one change) — 2026-12-14, the
 * owner.
 *
 * @param text The text of the script.
 *
 * @returns The names of the script, and the assignments of its variables.
 */
export function aslSymbolsOf(text: string): AslSymbols {
  const symbols: AslSymbol[] = []
  const assignments = new Map<string, AslSymbol[]>()

  for (const [index, line] of offsetLinesOf(text).entries()) {
    const lineNumber = index + 1
    const placed = placedTokensOf(line.text, line.start)

    for (const [at, entry] of placed.entries()) {
      const { token, from, to } = entry

      if (token.kind === 'variable') {
        const sigil = token.text[0] ?? ''
        const name = token.text.slice(1)

        if (name === '') {
          continue
        }

        const assignment = assignmentAt(placed, at)

        // the boolean of `assignmentAt` says whether the token is the target of a `set`: a `!== undefined` here read
        // every use as an assignment, and the use had no assignment to jump to (2026-12-14, the owner: a plain use of
        // a variable in the ratman script took no underline with the control key)
        if (assignment) {
          const symbol = symbolOf('variable-assignment', name, sigil, {
            from,
            to,
            line: lineNumber,
            lineStart: line.start,
          })

          symbols.push(symbol)
          pushAssignmentOf(assignments, symbol)

          continue
        }

        symbols.push(
          symbolOf('variable', name, sigil, {
            from,
            to,
            line: lineNumber,
            lineStart: line.start,
          }),
        )

        continue
      }

      if (token.kind === 'interpolation' || token.kind === 'string') {
        // the name inside the tildes: a variable with its sigil, or a system variable the engine resolves at runtime
        symbols.push(...interpolationSymbolsOf(token, from, lineNumber, line.start))

        continue
      }

      if (token.kind === 'label') {
        symbols.push(
          symbolOf('label-definition', token.text, '', {
            from,
            to,
            line: lineNumber,
            lineStart: line.start,
          }),
        )

        continue
      }

      if (isCommandOf(token, SET_COMMAND) || REFERENCE_COMMANDS.has(normalizeCommandOf(token))) {
        const target = operandAfterOf(placed, at)

        if (target === undefined) {
          continue
        }

        // a `goto` to a variable or an interpolation is a target the engine resolves at runtime: it is no mark of a
        // label the script can be read for
        if (REFERENCE_COMMANDS.has(normalizeCommandOf(token)) && isWordToken(target.token)) {
          symbols.push(
            symbolOf('label-reference', target.token.text, '', {
              from: target.from,
              to: target.to,
              line: lineNumber,
              lineStart: line.start,
            }),
          )
        }
      }
    }
  }

  return {
    symbols: symbols.toSorted((one, other) => {
      return one.from - other.from
    }),
    assignments,
  }
}

/**
 * Describes the scope and the type a sigil of a variable stands for.
 *
 * @remarks
 * The language has no declaration: the type and the scope of a variable are the sigil it is written with, and the
 * tooltip says both (2026-12-14, the owner: global or local, and int, number or string).
 *
 * @param sigil The sign the variable is written with.
 *
 * @returns The description of the variable.
 */
export function describeVariableOf(sigil: string): string {
  if (sigil === '#') {
    return tr('ui.modules.asl.sourceSymbols.globalIntegerVariable')
  }

  if (sigil === '&') {
    return tr('ui.modules.asl.sourceSymbols.globalNumberVariable')
  }

  if (sigil === '$') {
    return tr('ui.modules.asl.sourceSymbols.globalStringVariable')
  }

  if (sigil === '§') {
    return tr('ui.modules.asl.sourceSymbols.localIntegerVariable')
  }

  if (sigil === '@') {
    return tr('ui.modules.asl.sourceSymbols.localNumberVariable')
  }

  if (sigil === '£') {
    return tr('ui.modules.asl.sourceSymbols.localStringVariable')
  }

  return tr('ui.modules.asl.sourceSymbols.systemVariable')
}

/**
 * Reads the name at a place of the script.
 *
 * @param symbols The names of the script.
 * @param offset The offset from the start of the source.
 *
 * @returns The name the offset stands on, or `undefined` when it stands on a word that is not one.
 */
export function symbolAt(symbols: AslSymbols, offset: number): AslSymbol | undefined {
  return symbols.symbols.find((symbol) => {
    return offset >= symbol.from && offset < symbol.to
  })
}

/**
 * Reads every place a name stands on in the script.
 *
 * @param symbols The names of the script.
 * @param symbol The name whose places are wanted.
 *
 * @returns The places of the name, in the order of the text.
 */
export function occurrencesOf(symbols: AslSymbols, symbol: AslSymbol): readonly AslSymbol[] {
  const key = keyOf(symbol)

  return symbols.symbols.filter((candidate) => {
    return candidate.group === symbol.group && keyOf(candidate) === key
  })
}

/**
 * The place of the label a name defines.
 *
 * @param symbols The names of the script.
 * @param symbol The name whose label is wanted.
 *
 * @returns The `>>name` mark of the label, or `undefined` when the script has no such label.
 */
export function labelDefinitionOf(symbols: AslSymbols, symbol: AslSymbol): AslSymbol | undefined {
  const key = keyOf(symbol)

  return symbols.symbols.find((candidate) => {
    return candidate.kind === 'label-definition' && keyOf(candidate) === key
  })
}

/**
 * The assignment a variable of the script jumps to from a place of it.
 *
 * @remarks
 * The language has no declaration: the first `set` creates the variable, and the author reads an `ON` block with a use
 * of it and a `set` above the use. The jump goes to the **nearest assignment above** the use; a use the script has no
 * assignment above goes to the first assignment of the file (2026-12-14, the owner).
 *
 * @param symbols The names of the script.
 * @param symbol The name the author points at.
 *
 * @returns The assignment to jump to, or `undefined` when the script assigns the variable nowhere, or the name is an
 * assignment itself.
 */
export function assignmentTargetOf(symbols: AslSymbols, symbol: AslSymbol): AslSymbol | undefined {
  if (symbol.group !== 'variable' || symbol.sigil === SYSTEM_SIGIL) {
    return undefined
  }

  if (symbol.kind === 'variable-assignment') {
    return undefined
  }

  const places = symbols.assignments.get(keyOf(symbol)) ?? []

  if (places.length === 0) {
    return undefined
  }

  const above = places.findLast((candidate) => {
    return candidate.from < symbol.from
  })

  if (above !== undefined) {
    return above
  }

  return places[0]
}

/**
 * Reads the definition of a name in another script: the first assignment of a variable, or the `>>name` mark of a label.
 *
 * @remarks
 * The two panels of the script dialog are two texts: an instance script can use a variable or jump to a label the main
 * script defines. The jump inside the panel is the assignment above the name; the definition in the other panel is the
 * first assignment of the variable, because the names of the two scripts are not in one order (2026-12-14, the owner).
 *
 * @param symbols The names of the other script.
 * @param symbol The name of the script of the caret.
 *
 * @returns The place the other script defines the name at, or `undefined` when it defines it nowhere.
 */
export function definitionInOf(symbols: AslSymbols, symbol: AslSymbol): AslSymbol | undefined {
  if (symbol.group === 'label') {
    if (symbol.kind !== 'label-reference') {
      return undefined
    }

    return labelDefinitionOf(symbols, symbol)
  }

  if (symbol.sigil === SYSTEM_SIGIL || symbol.kind === 'variable-assignment') {
    return undefined
  }

  return symbols.assignments.get(keyOf(symbol))?.[0]
}

/**
 * Reads the place a name at a place of the script jumps to, when the editor makes a link of it.
 *
 * @param symbols The names of the script.
 * @param offset The offset of the pointer or of the caret, from the start of the source.
 *
 * @returns The name at the offset and the place it jumps to, or `undefined` when the name has no link.
 */
export function jumpTargetAt(
  symbols: AslSymbols,
  offset: number,
): { readonly symbol: AslSymbol; readonly target: AslSymbol } | undefined {
  const symbol = symbolAt(symbols, offset)

  if (symbol === undefined) {
    return undefined
  }

  if (symbol.group === 'label') {
    if (symbol.kind !== 'label-reference') {
      return undefined
    }

    const target = labelDefinitionOf(symbols, symbol)

    if (target === undefined || target.from === symbol.from) {
      return undefined
    }

    return { symbol, target }
  }

  const target = assignmentTargetOf(symbols, symbol)

  if (target === undefined || target.from === symbol.from) {
    return undefined
  }

  return { symbol, target }
}

/**
 * Tells whether a name can be renamed.
 *
 * @remarks
 * The system variables of the engine are read only: a rename of one would name nothing. A variable and a label are the
 * names the author owns.
 *
 * @param symbol The name of the script.
 *
 * @returns True when the rename writes the places of the name.
 */
export function isRenameable(symbol: AslSymbol): boolean {
  return symbol.sigil !== SYSTEM_SIGIL
}

/**
 * The word a variable name stands with: the sigil and the name.
 *
 * @param symbol The name of the script.
 *
 * @returns The word the source writes.
 */
export function wordOf(symbol: AslSymbol): string {
  return `${symbol.sigil}${symbol.name}`
}
