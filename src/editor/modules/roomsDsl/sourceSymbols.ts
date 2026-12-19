import { offsetLinesOf } from '../editorText/lines.ts'
import { wordsOfLine, type LineWord } from './textureTokens.ts'

/**
 * The groups of the names of a `.rooms` source: a name of one group is never a name of another.
 *
 * @remarks
 * The editor reads a name at the pointer through {@link RoomsSymbol} and finds the other places of it by the group: a
 * definition, its references, a variable and its uses, and the names of a saved cursor.
 */
export type RoomsSymbolGroup = 'definition' | 'variable' | 'cursor'

/**
 * What a name of a `.rooms` source is at the place it stands on.
 *
 * @remarks
 * A definition is declared once (`define <name> {`) and referenced by the rooms (`room add ... <name>`); a variable is
 * declared once (`$<name> = <value>`) and used everywhere after it; a cursor name is written by `cursor save` and read by
 * `cursor restore`.
 */
export type RoomsSymbolKind =
  'definition' | 'definition-reference' | 'variable-definition' | 'variable' | 'cursor-save' | 'cursor-restore'

/**
 * A name of a `.rooms` source, with the place it stands on.
 */
export type RoomsSymbol = {
  /**
   * What the name is at the place it stands on.
   */
  readonly kind: RoomsSymbolKind
  /**
   * The group of the name: the other places of the same name are of the same group.
   */
  readonly group: RoomsSymbolGroup
  /**
   * The name, without the `$` of a variable and without the quotes of a quoted word.
   */
  readonly name: string
  /**
   * The first character of the word of the name, from the start of the source.
   *
   * @remarks
   * The word is the whole token: a variable keeps its `$`, so a pointer anywhere on `$height` reads the variable.
   */
  readonly from: number
  /**
   * The character after the word of the name.
   */
  readonly to: number
  /**
   * The sign the source writes in front of the name: the `$` of a variable, or an empty string.
   */
  readonly sigil: string
  /**
   * Whether the author wrote the name between quotes.
   *
   * @remarks
   * A quoted name may hold a space, so the rename of it has to write the quotes back (`"my room"`); the width of the
   * word of a quoted name is not the width of its value.
   */
  readonly quoted: boolean
  /**
   * The line of the source the name stands on, from one.
   */
  readonly line: number
  /**
   * The column of the first character of the word, from one.
   */
  readonly column: number
}

/**
 * The value of a variable of a `.rooms` source.
 */
export type RoomsVariableValue = {
  /**
   * The words of the definition, the way the author wrote them, without the variables they stand for.
   */
  readonly value: string
  /**
   * The words of the definition, with the variables of the source before the definition expanded.
   */
  readonly resolved: string
  /**
   * The line of the definition, from one.
   */
  readonly line: number
}

/**
 * The names of a `.rooms` source, and the values of its variables.
 */
export type RoomsSymbols = {
  /**
   * Every name of the source, in the order of the text.
   */
  readonly symbols: readonly RoomsSymbol[]
  /**
   * The values of the variables, by their name, without the `$`.
   */
  readonly variables: ReadonlyMap<string, RoomsVariableValue>
}

/**
 * The groups of the kinds of the names.
 */
const GROUPS: Readonly<Record<RoomsSymbolKind, RoomsSymbolGroup>> = {
  definition: 'definition',
  'definition-reference': 'definition',
  'variable-definition': 'variable',
  variable: 'variable',
  'cursor-save': 'cursor',
  'cursor-restore': 'cursor',
}

/**
 * The braces of a `define` block: the reader of the words of a line keeps them, and they are not names of the source.
 */
const BLOCK_WORDS = new Set(['{', '}'])

/**
 * The name a word of the source carries.
 *
 * @param word The word of the source.
 *
 * @returns The name without the sigil, and the sigil itself.
 */
function nameOfWord(word: LineWord): { readonly name: string; readonly sigil: string } {
  if (word.value.startsWith('$')) {
    return { name: word.value.slice(1), sigil: '$' }
  }

  return { name: word.value, sigil: '' }
}

/**
 * Builds a name of the source from a word of a line.
 *
 * @param kind What the name is at its place.
 * @param word The word of the source.
 * @param lineStart The offset the line starts at.
 * @param lineNumber The number of the line, from one.
 *
 * @returns The name, with the place of its word.
 */
function symbolOf(kind: RoomsSymbolKind, word: LineWord, lineStart: number, lineNumber: number): RoomsSymbol {
  const { name, sigil } = nameOfWord(word)

  return {
    kind,
    group: GROUPS[kind],
    name,
    from: lineStart + word.from,
    to: lineStart + word.to,
    sigil,
    quoted: word.quoted,
    line: lineNumber,
    column: word.from + 1,
  }
}

/**
 * The words of a value of a variable, with the variables of the source before it expanded.
 *
 * @param words The words of the variable definition after the `=`, in order.
 * @param variables The words of the variables of the source so far, by their name.
 *
 * @returns The words of the value and the words it resolves to.
 */
function valueOfWords(
  words: readonly LineWord[],
  variables: ReadonlyMap<string, readonly string[]>,
): { readonly value: string; readonly resolved: string } {
  const resolved: string[] = []

  for (const word of words) {
    if (!word.value.startsWith('$')) {
      resolved.push(word.value)

      continue
    }

    const parts = variables.get(word.value.slice(1))

    if (parts === undefined) {
      resolved.push(word.value)

      continue
    }

    resolved.push(...parts)
  }

  return {
    value: words
      .map((word) => {
        return word.value
      })
      .join(' '),
    resolved: resolved.join(' '),
  }
}

/**
 * A word of a line with the sign whether it was written or came from a variable.
 */
type ExpandedWord = {
  readonly word: LineWord
  readonly literal: boolean
}

/**
 * Reads the words of a line the way the parser reads them: a variable stands for the words of its value.
 *
 * @param words The words of the line.
 * @param variables The words of the variables of the source so far, by their name.
 *
 * @returns The words of the line, with the place of each and the sign whether it was written.
 */
function expandedWordsOf(
  words: readonly LineWord[],
  variables: ReadonlyMap<string, readonly string[]>,
): ExpandedWord[] {
  const expanded: ExpandedWord[] = []

  for (const word of words) {
    if (!word.value.startsWith('$')) {
      expanded.push({ word, literal: true })

      continue
    }

    const parts = variables.get(word.value.slice(1))

    if (parts === undefined) {
      expanded.push({ word, literal: false })

      continue
    }

    for (const part of parts) {
      expanded.push({ word: { ...word, value: part }, literal: false })
    }
  }

  return expanded
}

/**
 * Reads the name a line of the source defines as a variable.
 *
 * @param words The words of the line of the source, the name and the value together.
 *
 * @returns The name without the `$`, or `undefined` when the line is not a variable definition.
 */
function variableNameOfLine(words: readonly LineWord[]): string | undefined {
  const name = words[0]
  const equals = words[1]

  if (name === undefined || equals?.value !== '=') {
    return undefined
  }

  if (!name.value.startsWith('$') || name.value.length < 2) {
    return undefined
  }

  return name.value.slice(1)
}

/**
 * The symbols of one line of the source, with the place it starts at and its number.
 */
type RoomsSymbolPlace = {
  readonly start: number
  readonly number: number
  readonly symbols: RoomsSymbol[]
}

/**
 * Reads the uses of variables in the words of a line.
 *
 * @param words The words of the line.
 * @param definition The declaration of the line, when it declares a variable.
 * @param place The place and the symbols of the line.
 */
function variableUseSymbolsOf(
  words: readonly LineWord[],
  definition: RoomsSymbol | undefined,
  place: RoomsSymbolPlace,
): void {
  for (const word of words) {
    if (!word.value.startsWith('$') || word.value.length < 2) {
      continue
    }

    const use = symbolOf('variable', word, place.start, place.number)

    if (definition?.from === use.from) {
      continue
    }

    place.symbols.push(use)
  }
}

/**
 * Reads the definition, room and cursor names of a line.
 *
 * @param first The first word of the line.
 * @param words The words of the line.
 * @param expanded The words with the variables of the source expanded.
 * @param place The place and the symbols of the line.
 */
function commandSymbolsOf(
  first: LineWord,
  words: readonly LineWord[],
  expanded: readonly ExpandedWord[],
  place: RoomsSymbolPlace,
): void {
  if (first.value === 'define') {
    const name = words[1]

    if (name !== undefined) {
      place.symbols.push(symbolOf('definition', name, place.start, place.number))
    }

    return
  }

  if (first.value === 'room') {
    // `room add <x> <y> <z> <definition> [alignments...]`: the fifth word the parser reads is the definition, and a
    // variable of the sizes steps the words in front of it. A definition the author writes with a variable of a name
    // is a use of that variable, and its place is the word of the variable
    const reference = expanded[5]

    if (reference?.literal) {
      place.symbols.push(symbolOf('definition-reference', reference.word, place.start, place.number))
    }

    return
  }

  if (first.value !== 'cursor') {
    return
  }

  const action = expanded[1]
  const name = expanded[2]

  if (!name?.literal) {
    return
  }

  if (action?.word.value === 'save') {
    place.symbols.push(symbolOf('cursor-save', name.word, place.start, place.number))
  } else if (action?.word.value === 'restore') {
    place.symbols.push(symbolOf('cursor-restore', name.word, place.start, place.number))
  }
}

/**
 * Reads the names a `.rooms` source writes, with the place of each.
 *
 * @remarks
 * The `.rooms` editor answers the pointer about a name from this table: the jump of a `define` and of a `$variable` (445,
 * 446), the tooltip of a variable value (446) and the rename of a name (447) all read the places here. The words come
 * from the reader of the texture names, so a word of a comment is not a name, the words inside quotes are one word, and
 * the place of a quoted word keeps its quotes.
 *
 * @param source The text of the source.
 *
 * @returns The names of the source, and the values of its variables.
 */
export function roomsSymbolsOf(source: string): RoomsSymbols {
  const symbols: RoomsSymbol[] = []
  const variables = new Map<string, RoomsVariableValue>()
  const wordsOfVariables = new Map<string, readonly string[]>()

  for (const [index, line] of offsetLinesOf(source).entries()) {
    const lineNumber = index + 1
    const words = wordsOfLine(line.text).filter((word) => {
      return !BLOCK_WORDS.has(word.value)
    })
    const first = words[0]

    if (first === undefined) {
      continue
    }

    const variableName = variableNameOfLine(words)
    const expanded = expandedWordsOf(words, wordsOfVariables)
    const place: RoomsSymbolPlace = { start: line.start, number: lineNumber, symbols }
    let definition: RoomsSymbol | undefined

    if (variableName !== undefined) {
      definition = symbolOf('variable-definition', first, line.start, lineNumber)
    }

    // the word of every `$name` is a use of the variable: the declaration of the line excepted, which is not a use
    variableUseSymbolsOf(words, definition, place)

    if (definition !== undefined && variableName !== undefined) {
      const valueWords = words.slice(2)
      const value = valueOfWords(valueWords, wordsOfVariables)

      symbols.push(definition)
      variables.set(variableName, { value: value.value, resolved: value.resolved, line: lineNumber })
      wordsOfVariables.set(
        variableName,
        valueWords.map((word) => {
          return word.value
        }),
      )

      continue
    }

    commandSymbolsOf(first, words, expanded, place)
  }

  return {
    // the places are read line by line, and the uses of a line may come before its declaration in the list: the rename
    // writes the names in one change of the source, and a change of the code mirror is ordered by its places
    symbols: symbols.toSorted((one, other) => {
      return one.from - other.from
    }),
    variables,
  }
}

/**
 * Reads the name at a place of the source.
 *
 * @param symbols The names of the source.
 * @param offset The offset from the start of the source.
 *
 * @returns The name the offset stands on, or `undefined` when it stands on a word that is not one.
 */
export function symbolAt(symbols: RoomsSymbols, offset: number): RoomsSymbol | undefined {
  return symbols.symbols.find((symbol) => {
    return offset >= symbol.from && offset < symbol.to
  })
}

/**
 * Tells whether a name declares the one it carries.
 *
 * @param symbol The name to read.
 *
 * @returns True for the `define` of a definition, the `=` line of a variable and the `save` of a cursor.
 */
function isDeclaration(symbol: RoomsSymbol): boolean {
  return ['definition', 'variable-definition', 'cursor-save'].includes(symbol.kind)
}

/**
 * Reads the declaration of a name: the `define` line of a definition, the `$name =` line of a variable.
 *
 * @param symbols The names of the source.
 * @param symbol The name whose declaration is wanted.
 *
 * @returns The declaration, or `undefined` when the source does not declare the name (the built-in `default`, a use
 * before the declaration of a variable).
 */
export function declarationOf(symbols: RoomsSymbols, symbol: RoomsSymbol): RoomsSymbol | undefined {
  if (isDeclaration(symbol)) {
    return symbol
  }

  return symbols.symbols.find((candidate) => {
    return candidate.group === symbol.group && candidate.name === symbol.name && isDeclaration(candidate)
  })
}

/**
 * Reads the declaration a name at a place of the source jumps to, when the editor makes a link of it.
 *
 * @remarks
 * The jump of the editor (445) and the underline of the name while the control key is held read the same rule: a name of
 * a definition or of a variable is a link, the cursor names are not, and the declaration itself has no place to jump to
 * (the caret stands there).
 *
 * @param symbols The names of the source.
 * @param offset The offset of the pointer or of the caret, from the start of the source.
 *
 * @returns The name at the offset and its declaration, or `undefined` when the name is not one the editor jumps from.
 */
export function jumpTargetAt(
  symbols: RoomsSymbols,
  offset: number,
): { readonly symbol: RoomsSymbol; readonly declaration: RoomsSymbol } | undefined {
  const symbol = symbolAt(symbols, offset)

  if (symbol === undefined || (symbol.group !== 'definition' && symbol.group !== 'variable')) {
    return undefined
  }

  const declaration = declarationOf(symbols, symbol)

  if (declaration === undefined || declaration.from === symbol.from) {
    return undefined
  }

  return { symbol, declaration }
}

/**
 * Reads every place a name stands on in the source.
 *
 * @remarks
 * The rename of a name (447) writes every one of them in one change of the source: the declaration, every reference of
 * a definition, every use of a variable, and both lines of a saved cursor.
 *
 * @param symbols The names of the source.
 * @param symbol The name whose places are wanted.
 *
 * @returns The places of the name, in the order of the text.
 */
export function occurrencesOf(symbols: RoomsSymbols, symbol: RoomsSymbol): readonly RoomsSymbol[] {
  return symbols.symbols.filter((candidate) => {
    return candidate.group === symbol.group && candidate.name === symbol.name
  })
}
