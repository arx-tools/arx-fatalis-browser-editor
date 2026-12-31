import type { CodeDiagnostic } from '../editorText/diagnostics.ts'
import { t as tr } from '../i18n/i18n.ts'
import { iso885915ByteOf } from './scriptEncoding.ts'
import { aslSymbolsOf, wordOf } from './sourceSymbols.ts'
import { aslLinesOf, type AslToken } from './tokens.ts'

/**
 * One token with the line and column it starts at.
 */
type PositionedToken = {
  readonly token: AslToken
  readonly line: number
  readonly column: number
}

/**
 * The positioned tokens of every line of a script.
 */
type PositionedLines = ReadonlyArray<readonly PositionedToken[]>

/**
 * The sigils of the integer variables: global and local.
 */
const INTEGER_SIGILS = new Set(['#', '§'])

/**
 * Tells whether a token is only whitespace or NUL.
 *
 * @param token The token to read.
 *
 * @returns True when the token carries no text.
 */
function isBlankToken(token: AslToken): boolean {
  return token.kind === 'plain' && token.text.replaceAll('\u{0}', '').trim() === ''
}

/**
 * Tells whether a token is one of the parentheses the engine reads as whitespace.
 *
 * @param token The token to read.
 *
 * @returns True when the token is an opening or a closing parenthesis.
 */
function isParenthesisOf(token: AslToken): boolean {
  return token.kind === 'punctuation' && (token.text === '(' || token.text === ')')
}

/**
 * Reads the command key of a token: lower case, without the underscores.
 *
 * @param token The token to read.
 *
 * @returns The key the engine compares.
 */
function commandKeyOf(token: AslToken): string {
  return token.text.toLowerCase().replaceAll('_', '')
}

/**
 * Reads the tokens of a script with their line and column.
 *
 * @param text The script to read.
 *
 * @returns The positioned tokens of every line.
 */
function positionedLinesOf(text: string): PositionedToken[][] {
  return aslLinesOf(text).map((tokens, lineIndex) => {
    let column = 1

    return tokens.map((token) => {
      const positioned = { token, line: lineIndex + 1, column }

      column = column + token.text.length

      return positioned
    })
  })
}

/**
 * Builds a diagnostic that marks a token.
 *
 * @param positioned The token to mark.
 * @param message The explanation of the problem.
 *
 * @returns The diagnostic over the token.
 */
function diagnosticAtTokenOf(positioned: PositionedToken, message: string): CodeDiagnostic {
  return {
    severity: 'error',
    line: positioned.line,
    column: positioned.column,
    endColumn: positioned.column + positioned.token.text.length,
    message,
  }
}

/**
 * Finds the next token that can open the block of an event.
 *
 * @param lines The positioned tokens of the script.
 * @param lineIndex The line the event name is on.
 * @param tokenIndex The index of the event name in its line.
 *
 * @returns The next token the engine reads, or `undefined` at the end of the script.
 */
function nextEventTokenOf(lines: PositionedLines, lineIndex: number, tokenIndex: number): PositionedToken | undefined {
  for (let line = lineIndex; line < lines.length; line = line + 1) {
    const tokens = lines[line]

    if (tokens === undefined) {
      continue
    }

    let start = 0

    if (line === lineIndex) {
      start = tokenIndex + 1
    }

    for (let index = start; index < tokens.length; index = index + 1) {
      const positioned = tokens[index]

      if (positioned === undefined) {
        continue
      }

      const { token } = positioned

      if (isBlankToken(token) || token.kind === 'comment' || isParenthesisOf(token)) {
        continue
      }

      return positioned
    }
  }

  return undefined
}

/**
 * Finds the next operand of a command on its line.
 *
 * @remarks
 * The engine reads the parentheses as whitespace, so the command reads past them.
 *
 * @param tokens The positioned tokens of the line.
 * @param startIndex The index to read after.
 *
 * @returns The index of the next operand, or `undefined` at the end of the line.
 */
function nextOperandIndexOf(tokens: readonly PositionedToken[], startIndex: number): number | undefined {
  for (let index = startIndex + 1; index < tokens.length; index = index + 1) {
    const positioned = tokens[index]

    if (positioned === undefined) {
      continue
    }

    if (isBlankToken(positioned.token) || isParenthesisOf(positioned.token)) {
      continue
    }

    return index
  }

  return undefined
}

/**
 * Reads the event headers of the script.
 *
 * @remarks
 * The engine finds an event with `FindScriptPos("on " + name)`, and that search needs a whitespace after the event
 * name. A brace directly after the name does not find the event. The parentheses are whitespace for the engine, so they
 * are skipped before the opening brace. A missing opening brace is the problem of the event header; `IF` does not
 * require braces.
 *
 * @param lines The positioned tokens of the script.
 *
 * @returns The problems of the event headers.
 */
function eventHeaderDiagnosticsOf(lines: PositionedLines): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = []

  for (const [lineIndex, tokens] of lines.entries()) {
    let start = 0

    while (start < tokens.length) {
      const positioned = tokens[start]

      if (positioned === undefined || !isBlankToken(positioned.token)) {
        break
      }

      start = start + 1
    }

    const first = tokens[start]

    if (first?.token.kind !== 'event' || first.token.text.toLowerCase() !== 'on') {
      continue
    }

    let nameIndex = start + 1

    while (nameIndex < tokens.length) {
      const positioned = tokens[nameIndex]

      if (positioned === undefined || !isBlankToken(positioned.token)) {
        break
      }

      nameIndex = nameIndex + 1
    }

    const name = tokens[nameIndex]

    if (name?.token.kind !== 'event') {
      continue
    }

    const afterName = tokens[nameIndex + 1]

    if (afterName !== undefined && !isBlankToken(afterName.token)) {
      let message = tr('ui.modules.asl.aslDiagnostics.theEventNameMustBeFollowedByASpace')

      if (afterName.token.kind === 'punctuation' && afterName.token.text === '{') {
        message = tr('ui.modules.asl.aslDiagnostics.theEventNameAndTheOpeningBraceNeedASpaceBetweenThem')
      }

      diagnostics.push(diagnosticAtTokenOf(name, message))
    }

    const next = nextEventTokenOf(lines, lineIndex, nameIndex)

    if (next?.token.kind !== 'punctuation' || next.token.text !== '{') {
      diagnostics.push(diagnosticAtTokenOf(name, tr('ui.modules.asl.aslDiagnostics.missingOpeningAfterTheEvent')))
    }
  }

  return diagnostics
}

/**
 * Reads the unmatched parentheses and braces of the script.
 *
 * @remarks
 * The engine reads `(` and `)` as whitespace, so missing spaces around them are not syntax errors, and `IF` works
 * without braces. The delimiters that are written still need a pair: a missing close is marked on its opening token.
 *
 * @param lines The positioned tokens of the script.
 *
 * @returns The problems of the bracket pairs.
 */
function bracketDiagnosticsOf(lines: PositionedLines): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = []
  const braces: PositionedToken[] = []
  const parentheses: PositionedToken[] = []

  for (const tokens of lines) {
    for (const positioned of tokens) {
      const { token } = positioned

      if (token.kind !== 'punctuation') {
        continue
      }

      switch (token.text) {
        case '{': {
          braces.push(positioned)
          break
        }

        case '}': {
          braces.pop()

          break
        }

        case '(': {
          parentheses.push(positioned)
          break
        }

        case ')': {
          parentheses.pop()

          break
        }

        default: {
          break
        }
      }
    }
  }

  for (const brace of braces) {
    diagnostics.push(diagnosticAtTokenOf(brace, tr('ui.modules.asl.aslDiagnostics.missingClosing')))
  }

  for (const parenthesis of parentheses) {
    diagnostics.push(
      diagnosticAtTokenOf(
        parenthesis,
        tr('ui.modules.asl.aslDiagnostics.missingClosingTheArxEngineTreatsParenthesesAsWhitespaceSoItCanHandleTh'),
      ),
    )
  }

  return diagnostics
}

/**
 * Reads the decimal values that a `SET` writes into an integer variable.
 *
 * @remarks
 * The engine sets the integer variables with a long conversion: a decimal value is truncated. The check marks the
 * decimal value, the place the author has to change.
 *
 * @param lines The positioned tokens of the script.
 *
 * @returns The problems of the integer assignments.
 */
function assignmentDiagnosticsOf(lines: PositionedLines): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = []

  for (const tokens of lines) {
    for (let index = 0; index < tokens.length; index = index + 1) {
      const positioned = tokens[index]

      if (positioned === undefined) {
        continue
      }

      if (positioned.token.kind !== 'command' || commandKeyOf(positioned.token) !== 'set') {
        continue
      }

      const targetIndex = nextOperandIndexOf(tokens, index)

      if (targetIndex === undefined) {
        continue
      }

      const target = tokens[targetIndex]

      if (target?.token.kind !== 'variable') {
        continue
      }

      if (!INTEGER_SIGILS.has(target.token.text[0] ?? '')) {
        continue
      }

      const valueIndex = nextOperandIndexOf(tokens, targetIndex)

      if (valueIndex === undefined) {
        continue
      }

      const value = tokens[valueIndex]

      if (value?.token.kind !== 'number' || !value.token.text.includes('.')) {
        continue
      }

      diagnostics.push(
        diagnosticAtTokenOf(
          value,
          tr('ui.modules.asl.aslDiagnostics.theIntegerVariableP0TruncatesTheDecimalValueP1', {
            p0: target.token.text,
            p1: value.token.text,
          }),
        ),
      )
    }
  }

  return diagnostics
}

/**
 * Reads the random system variables whose maximum is not a positive number.
 *
 * @remarks
 * The engine reads the number after `^rnd_` with `atof` and asks `Random::getf` for a value from zero to that maximum.
 * The upper bound is exclusive, and before Arx Libertatis 1.3 a zero maximum made the generator loop forever. The
 * smallest valid integer maximum is 1.
 *
 * @param text The text of the script.
 *
 * @returns The problems of the random variables.
 */
function randomVariableDiagnosticsOf(text: string): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = []

  for (const symbol of aslSymbolsOf(text).symbols) {
    if (symbol.group !== 'variable' || symbol.sigil !== '^') {
      continue
    }

    const name = symbol.name.toLowerCase()

    if (!name.startsWith('rnd_')) {
      continue
    }

    const maximumText = name.slice('rnd_'.length)

    if (maximumText === '') {
      continue
    }

    const maximum = Number.parseFloat(maximumText)

    if (Number.isFinite(maximum) && maximum > 0) {
      continue
    }

    diagnostics.push({
      severity: 'error',
      line: symbol.line,
      column: symbol.column,
      endColumn: symbol.column + (symbol.to - symbol.from),
      get message(): string {
        return tr(
          'ui.modules.asl.aslDiagnostics.theMaximumOfP0MustBeGreaterThanZeroAZeroMaximumCausesAnInfiniteLoopInA',
          { p0: wordOf(symbol) },
        )
      },
    })
  }

  return diagnostics
}

/**
 * Reads the event headers, the bracket balance and the integer assignments of a script.
 *
 * @param text The script to read.
 *
 * @returns The syntax problems of the script.
 */
function syntaxDiagnosticsOf(text: string): CodeDiagnostic[] {
  const lines = positionedLinesOf(text)

  return [...eventHeaderDiagnosticsOf(lines), ...bracketDiagnosticsOf(lines), ...assignmentDiagnosticsOf(lines)]
}

/**
 * Reads the leading commands of the script that the engine does not know.
 *
 * @remarks
 * The first token of a line is the command of the line, except for a known command, an `ON` block, a flow word, a label,
 * a comment or a brace. A plain word in that place is an unknown command.
 *
 * @param text The script to read.
 *
 * @returns The problems of the leading commands.
 */
function unknownCommandDiagnosticsOf(text: string): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = []

  for (const [lineIndex, tokens] of aslLinesOf(text).entries()) {
    let column = 1
    let start = 0

    while (start < tokens.length) {
      const token = tokens[start]

      if (token === undefined || !isBlankToken(token)) {
        break
      }

      column = column + token.text.length
      start = start + 1
    }

    const first = tokens[start]

    if (first?.kind !== 'plain') {
      continue
    }

    diagnostics.push({
      severity: 'error',
      line: lineIndex + 1,
      column,
      endColumn: column + first.text.length,
      get message(): string {
        return tr('ui.modules.asl.aslDiagnostics.unknownCommandP0', { p0: first.text })
      },
    })
  }

  return diagnostics
}

/**
 * Reads the characters of a script that ISO 8859-15 has no letter for.
 *
 * @param text The script to read.
 *
 * @returns The problems of the characters, at their line and column.
 */
export function aslDiagnosticsOf(text: string): CodeDiagnostic[] {
  const diagnostics: CodeDiagnostic[] = [
    ...unknownCommandDiagnosticsOf(text),
    ...syntaxDiagnosticsOf(text),
    ...randomVariableDiagnosticsOf(text),
  ]
  let line = 1
  let column = 1
  let index = 0

  while (index < text.length) {
    const codePoint = text.codePointAt(index)

    if (codePoint === undefined) {
      break
    }

    const character = String.fromCodePoint(codePoint)
    const { length } = character

    if (iso885915ByteOf(character) === undefined) {
      diagnostics.push({
        severity: 'error',
        line,
        column,
        endColumn: column + length,
        get message(): string {
          return tr('ui.modules.asl.aslDiagnostics.theCharacterP0IsNotInIso885915AndIsLeftOutAtExport', {
            p0: JSON.stringify(character),
          })
        },
      })
    }

    if (character === '\n') {
      line = line + 1
      column = 1
    } else {
      column = column + length
    }

    index = index + length
  }

  return diagnostics.toSorted((left, right) => {
    const byLine = left.line - right.line

    if (byLine !== 0) {
      return byLine
    }

    return left.column - right.column
  })
}
