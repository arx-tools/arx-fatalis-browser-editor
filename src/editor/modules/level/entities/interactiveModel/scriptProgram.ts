import { aslLinesOf, type AslToken } from '../../../asl/tokens.ts'

/**
 * A node of an ASL event body.
 */
export type ScriptNode =
  | {
      /**
       * A statement line, with its braces and comments removed.
       */
      readonly kind: 'statement'
      /**
       * The tokens of the statement.
       */
      readonly tokens: readonly AslToken[]
    }
  | {
      /**
       * A brace block, the contents of which are executed when the block itself is reached.
       */
      readonly kind: 'block'
      /**
       * The statements of the block.
       */
      readonly children: readonly ScriptNode[]
    }

/**
 * The event bodies of a script, by the lower case name of the event.
 */
export type ScriptEvents = ReadonlyMap<string, readonly ScriptNode[]>

/**
 * Tells whether a token is whitespace.
 *
 * @param token The token to read.
 *
 * @returns True when the token carries no text.
 */
function isWhitespaceOf(token: AslToken): boolean {
  return token.kind === 'plain' && token.text.trim() === ''
}

/**
 * Tells whether a token is the part of a statement the engine reads.
 *
 * @remarks
 * The engine treats the parentheses as whitespace, the comments and the labels are not commands, and the whitespace only
 * separates the words. The braces are left out here because they are the nodes of the event body.
 *
 * @param token The token to read.
 *
 * @returns True when the token is not whitespace, comment, label or a round parenthesis.
 */
function isCodeOf(token: AslToken): boolean {
  if (token.kind === 'comment' || token.kind === 'label' || isWhitespaceOf(token)) {
    return false
  }

  if (token.kind === 'punctuation' && (token.text === '(' || token.text === ')')) {
    return false
  }

  return true
}

/**
 * Reads the code tokens of a line.
 *
 * @param tokens The tokens of the line.
 *
 * @returns The tokens that are not whitespace, comment, label or a round parenthesis.
 */
function codeTokensOf(tokens: readonly AslToken[]): AslToken[] {
  return tokens.filter((token) => {
    return isCodeOf(token)
  })
}

/**
 * Reads the name of the event a line starts, when it starts one.
 *
 * @param tokens The tokens of the line.
 *
 * @returns The lower case name of the event, or `undefined` when the line is not an `ON` header.
 */
function eventNameOf(tokens: readonly AslToken[]): string | undefined {
  const code = codeTokensOf(tokens)

  if (code[0]?.kind !== 'event' || code[0].text.toLowerCase() !== 'on') {
    return undefined
  }

  const name = code[1]?.text.toLowerCase()

  if (name === undefined || name === '') {
    return undefined
  }

  return name
}

/**
 * Builds the tree of one event body from the token lines inside its block.
 */
class EventBuilder {
  /**
   * The statements of the event.
   */
  readonly nodes: ScriptNode[] = []

  /**
   * Whether the event block has closed.
   */
  closed = false

  /**
   * The statement lists of the blocks that are open.
   */
  private readonly stack: ScriptNode[][] = [this.nodes]

  /**
   * The tokens of the statement that is being read.
   */
  private segment: AslToken[] = []

  /**
   * Adds the tokens of one line to the event body.
   *
   * @param tokens The tokens of the line, after the opening brace of the event.
   */
  addTokens(tokens: readonly AslToken[]): void {
    for (const token of tokens) {
      if (token.kind === 'comment' || token.kind === 'label' || isWhitespaceOf(token)) {
        continue
      }

      if (token.kind === 'punctuation' && (token.text === '(' || token.text === ')')) {
        continue
      }

      if (token.kind === 'punctuation' && token.text === '{') {
        this.flushSegment()
        this.openBlock()
        continue
      }

      if (token.kind === 'punctuation' && token.text === '}') {
        this.flushSegment()

        if (this.stack.length === 1) {
          this.closed = true

          return
        }

        this.stack.pop()
        continue
      }

      this.segment.push(token)
    }

    this.flushSegment()
  }

  /**
   * Opens a block in the current statement list.
   */
  private openBlock(): void {
    const current = this.stack.at(-1)

    if (current === undefined) {
      return
    }

    const children: ScriptNode[] = []
    const block: ScriptNode = { kind: 'block', children }

    current.push(block)
    this.stack.push(children)
  }

  /**
   * Pushes the statement that the current segment holds.
   */
  private flushSegment(): void {
    const current = this.stack.at(-1)

    if (current === undefined || this.segment.length === 0) {
      return
    }

    current.push({ kind: 'statement', tokens: this.segment })
    this.segment = []
  }
}

/**
 * Finds the opening brace of an event block.
 *
 * @remarks
 * The brace may stand on the event header line or on the first line after it, with comments and blank lines between
 * the two. The engine skips the newlines and comments before the brace, so a script writes both shapes.
 *
 * @param lines The token lines of the script.
 * @param headerLine The line of the `on` header.
 *
 * @returns The line and token index of the opening brace, or `undefined` when the block has none.
 */
function openingBraceOf(
  lines: ReadonlyArray<readonly AslToken[]>,
  headerLine: number,
): { readonly line: number; readonly token: number } | undefined {
  const header = lines[headerLine]
  const onHeader = header?.findIndex((token) => {
    return token.kind === 'punctuation' && token.text === '{'
  })

  if (onHeader !== undefined && onHeader !== -1) {
    return { line: headerLine, token: onHeader }
  }

  for (let next = headerLine + 1; next < lines.length; next++) {
    const code = codeTokensOf(lines[next] ?? [])
    const first = code[0]

    if (first === undefined) {
      continue
    }

    if (first.kind !== 'punctuation' || first.text !== '{') {
      return undefined
    }

    const index = lines[next]?.findIndex((token) => {
      return token.kind === 'punctuation' && token.text === '{'
    })

    if (index !== undefined && index !== -1) {
      return { line: next, token: index }
    }

    return undefined
  }

  return undefined
}

/**
 * Reads the event bodies of a script.
 *
 * @remarks
 * The engine only uses the first `on <name>` block of every event, so a later block of the same name is left out. A
 * statement ends at the line end, except where a brace opens or closes a block, which is the shape the script editor of
 * the game also writes.
 *
 * @param text The text of the ASL script.
 *
 * @returns The event bodies, by the lower case name of the event.
 */
export function scriptEventsOf(text: string): ScriptEvents {
  const lines = aslLinesOf(text)
  const programs = new Map<string, readonly ScriptNode[]>()

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const name = eventNameOf(lines[lineIndex])

    if (name === undefined || programs.has(name)) {
      continue
    }

    const opening = openingBraceOf(lines, lineIndex)

    if (opening === undefined) {
      continue
    }

    const builder = new EventBuilder()

    builder.addTokens(lines[opening.line].slice(opening.token + 1))

    let endLine = opening.line

    if (!builder.closed) {
      for (let next = opening.line + 1; next < lines.length; next++) {
        builder.addTokens(lines[next])
        endLine = next

        if (builder.closed) {
          break
        }
      }
    }

    if (!builder.closed) {
      continue
    }

    programs.set(name, builder.nodes)
    lineIndex = endLine
  }

  return programs
}
