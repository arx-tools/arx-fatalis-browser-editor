import { aslLinesOf, type AslToken } from '../../../asl/tokens.ts'

/**
 * A node of the script tree.
 *
 * @remarks
 * The tree keeps every statement and every brace block of the **whole** script, not only of the events: the labels of
 * the top level and of the repeated event blocks are jump targets as well.
 */
export type ScriptNode =
  | {
      /**
       * A statement line, with its braces, comments and labels removed.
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
       * The nodes of the block.
       */
      readonly children: readonly ScriptNode[]
    }
  | {
      /**
       * A `>>label` mark, the target of a `GOTO` or a `GOSUB`.
       */
      readonly kind: 'label'
      /**
       * The lower case name of the label, without the `>>`.
       */
      readonly name: string
    }

/**
 * One instruction of the flat program the interpreter runs.
 */
export type ScriptInstruction =
  | {
      /**
       * A statement, possibly holding more than one command on its line.
       */
      readonly kind: 'statement'
      /**
       * The tokens of the statement.
       */
      readonly tokens: readonly AslToken[]
    }
  | {
      /**
       * A conditional command: `IF`, `RANDOM`, `IFVISIBLE` or `IFEXISTINTERNAL`.
       */
      readonly kind: 'conditional'
      /**
       * The tokens of the conditional, including the inline statement when the script writes one.
       */
      readonly tokens: readonly AslToken[]
      /**
       * The instruction to continue at when the condition does not hold.
       */
      readonly falseTarget: number
    }
  | {
      /**
       * An `ELSE` command: when reached normally it skips the body of the branch.
       */
      readonly kind: 'else'
      /**
       * The instruction after the body of the branch.
       */
      readonly skipTarget: number
    }

/**
 * The start and the instruction after the body of an event.
 */
export type ScriptEventRange = {
  /**
   * The first instruction of the event body.
   */
  readonly start: number
  /**
   * The first instruction after the event body.
   */
  readonly end: number
}

/**
 * A script as one flat program, with its labels and the first block of every event.
 *
 * @remarks
 * The engine reads a script with a position and a stack, not as an event tree: a `GOTO` can jump into another event
 * block or to the top level, and after a jump the closing brace of the event no longer ends the event. The flat
 * instructions and the labels give the interpreter the same two pieces of state; the ranges of the events give the
 * normal start and the normal end of an event that was not jumped in.
 */
export type ScriptProgram = {
  /**
   * The statements and the control instructions, in the order of the script.
   */
  readonly instructions: readonly ScriptInstruction[]
  /**
   * The position of every label, by its lower case name. The first mark of a name wins.
   */
  readonly labels: ReadonlyMap<string, number>
  /**
   * The body of every event, by its lower case name. The first block of a name wins.
   */
  readonly events: ReadonlyMap<string, ScriptEventRange>
}

/**
 * The pattern of the ascii uppercase letters.
 */
const ASCII_UPPERCASE = /[A-Z]/gu

/**
 * The conditional commands the compiler turns into jump targets.
 */
const CONDITIONAL_COMMANDS = new Set(['if', 'random', 'ifvisible', 'ifexistinternal'])

/**
 * The number of tokens a conditional command takes before its inline statement.
 */
const CONDITIONAL_OPERAND_COUNTS: Readonly<Record<string, number>> = {
  if: 4,
  random: 2,
  ifvisible: 2,
  ifexistinternal: 2,
}

/**
 * Lowercases the ascii letters only, the way the engine lowercases the script.
 *
 * @param text The text to read.
 *
 * @returns The text with its ascii uppercase letters lowered.
 */
function asciiLowerCaseOf(text: string): string {
  return text.replaceAll(ASCII_UPPERCASE, (character) => {
    return String.fromCodePoint((character.codePointAt(0) ?? 0) + 32)
  })
}

/**
 * Turns a command name into the name the engine compares.
 *
 * @param text The command as the script writes it.
 *
 * @returns The name of the command without underscores and in lower case.
 */
export function commandNameOf(text: string): string {
  return asciiLowerCaseOf(text).replaceAll('_', '')
}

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
 * Adds a label node to the list of the current block.
 *
 * @param tokens The tokens of the line.
 * @param index The index of the `>>` token.
 * @param add The callback that adds the node and returns whether the label was taken.
 */
function labelAtOf(tokens: readonly AslToken[], index: number, add: (name: string) => void): boolean {
  const token = tokens[index]

  if (token?.kind !== 'punctuation' || token.text !== '>>') {
    return false
  }

  const nameToken = tokens[index + 1]

  if (nameToken?.kind !== 'label' || nameToken.text === '') {
    return false
  }

  add(asciiLowerCaseOf(nameToken.text))

  return true
}

/**
 * Builds the tree of the whole script.
 *
 * @remarks
 * Every line is a statement, except where a brace opens or closes a block, a `>>label` starts a label, and an `ON`
 * header and its block form an event. A label may stand on a line of its own or before a statement; the label node keeps
 * its place, so a jump can target it anywhere in the script.
 */
class ScriptNodeBuilder {
  /**
   * The parsed nodes, in source order.
   */
  readonly nodes: ScriptNode[] = []

  /**
   * The statement lists of the blocks that are open. The first list is the root of the script.
   */
  private readonly stack: ScriptNode[][] = [this.nodes]

  /**
   * The tokens of the statement that is being read.
   */
  private segment: AslToken[] = []

  /**
   * Adds the tokens of one line to the script.
   *
   * @param tokens The tokens of the line.
   */
  addTokens(tokens: readonly AslToken[]): void {
    for (let index = 0; index < tokens.length; index = index + 1) {
      const token = tokens[index]

      if (token === undefined || token.kind === 'comment' || isWhitespaceOf(token)) {
        continue
      }

      if (token.kind === 'punctuation' && (token.text === '(' || token.text === ')')) {
        continue
      }

      if (token.kind === 'punctuation' && token.text === '>>') {
        this.flushSegment()
        labelAtOf(tokens, index, (name) => {
          this.current.push({ kind: 'label', name })
        })
        index = index + 1
        continue
      }

      // a label token without its mark is not a command of the engine, so it does not start a label here
      if (token.kind === 'label') {
        continue
      }

      if (token.kind === 'punctuation' && token.text === '{') {
        this.flushSegment()
        this.openBlock()
        continue
      }

      if (token.kind === 'punctuation' && token.text === '}') {
        this.flushSegment()
        this.closeBlock()
        continue
      }

      this.segment.push(token)
    }

    this.flushSegment()
  }

  /**
   * The statement list that receives the next node.
   */
  private get current(): ScriptNode[] {
    return this.stack.at(-1) ?? this.nodes
  }

  /**
   * Opens a block in the current statement list.
   */
  private openBlock(): void {
    const children: ScriptNode[] = []

    this.current.push({ kind: 'block', children })
    this.stack.push(children)
  }

  /**
   * Closes the block of the current statement list.
   *
   * @remarks
   * A closing brace without an opening brace is ignored: the script stays readable and the engine's own parser would
   * read it as an unknown command.
   */
  private closeBlock(): void {
    if (this.stack.length > 1) {
      this.stack.pop()
    }
  }

  /**
   * Pushes the statement that the current segment holds.
   */
  private flushSegment(): void {
    if (this.segment.length === 0) {
      return
    }

    this.current.push({ kind: 'statement', tokens: this.segment })
    this.segment = []
  }
}

/**
 * Reads the tree of the whole script.
 *
 * @param text The text of the ASL script.
 *
 * @returns The nodes of the script, in source order.
 */
export function scriptNodesOf(text: string): readonly ScriptNode[] {
  const builder = new ScriptNodeBuilder()

  for (const line of aslLinesOf(text)) {
    builder.addTokens(line)
  }

  return builder.nodes
}

/**
 * Reads the name of the event a statement starts, when it starts one.
 *
 * @param tokens The tokens of the statement.
 *
 * @returns The lower case name of the event, or `undefined` when the statement is not an `ON` header.
 */
function eventNameOf(tokens: readonly AslToken[]): string | undefined {
  const first = tokens[0]
  const nameToken = tokens[1]

  if (first?.kind !== 'event' || asciiLowerCaseOf(first.text) !== 'on') {
    return undefined
  }

  if (nameToken === undefined) {
    return undefined
  }

  const name = asciiLowerCaseOf(nameToken.text)

  if (name === '') {
    return undefined
  }

  return name
}

/**
 * Reads the inline statement of a conditional, when the line has one.
 *
 * @param command The normalized name of the conditional command.
 * @param tokens The tokens of the statement.
 *
 * @returns The inline tokens, or `undefined` when the statement ends at the condition.
 */
function inlineTokensOf(command: string, tokens: readonly AslToken[]): readonly AslToken[] | undefined {
  const count = CONDITIONAL_OPERAND_COUNTS[command]

  if (count === undefined || tokens.length <= count) {
    return undefined
  }

  return tokens.slice(count)
}

/**
 * A conditional instruction that is still being laid out.
 */
type MutableConditional = {
  readonly kind: 'conditional'
  readonly tokens: readonly AslToken[]
  falseTarget: number
}

/**
 * An `ELSE` instruction that is still being laid out.
 */
type MutableElse = {
  readonly kind: 'else'
  skipTarget: number
}

/**
 * An instruction that is still being laid out.
 */
type MutableInstruction =
  | MutableConditional
  | MutableElse
  | {
      readonly kind: 'statement'
      readonly tokens: readonly AslToken[]
    }

/**
 * Lays the tree out as one flat program.
 *
 * @remarks
 * The braces are removed from the instruction stream, and the conditionals become jumps that match the block they
 * govern. The labels keep their source order, so the first mark of a name wins. An `IF` whose condition holds and an
 * `ELSE` that is reached normally fall through to an instruction that skips the branch, the same way the engine's
 * `skipBlock` skips the block, the line, or the `ELSE` body.
 */
class ScriptCompiler {
  /**
   * The instructions built so far.
   */
  private readonly instructions: MutableInstruction[] = []

  /**
   * The position of the labels built so far.
   */
  private readonly labels = new Map<string, number>()

  /**
   * The ranges of the first event blocks built so far.
   */
  private readonly events = new Map<string, ScriptEventRange>()

  /**
   * Lays the root of a script out.
   *
   * @param nodes The root nodes of the script.
   *
   * @returns The flat program.
   */
  compile(nodes: readonly ScriptNode[]): ScriptProgram {
    this.compileNodes(nodes, true)

    return {
      instructions: this.instructions,
      labels: this.labels,
      events: this.events,
    }
  }

  /**
   * Records a label at the current position.
   *
   * @param name The lower case name of the label.
   */
  private recordLabel(name: string): void {
    if (!this.labels.has(name)) {
      this.labels.set(name, this.instructions.length)
    }
  }

  /**
   * Records the labels that stand before the next executable node.
   *
   * @param nodes The statement list.
   * @param index The index to start at.
   *
   * @returns The index of the first node that is not a label.
   */
  private advanceLabels(nodes: readonly ScriptNode[], index: number): number {
    let cursor = index

    for (;;) {
      const node = nodes[cursor]

      if (node?.kind !== 'label') {
        return cursor
      }

      this.recordLabel(node.name)
      cursor = cursor + 1
    }
  }

  /**
   * Emits the instructions of a list of nodes.
   *
   * @param nodes The nodes to compile.
   * @param root Whether the list is the root of the script, where the event headers stand.
   */
  private compileNodes(nodes: readonly ScriptNode[], root: boolean): void {
    let index = 0

    while (index < nodes.length) {
      index = this.advanceLabels(nodes, index)

      const node = nodes[index]

      if (node === undefined) {
        return
      }

      if (node.kind === 'label') {
        index = index + 1
        continue
      }

      if (node.kind === 'block') {
        this.compileNodes(node.children, false)
        index = index + 1
        continue
      }

      if (root) {
        const eventName = eventNameOf(node.tokens)
        const nextNode = nodes[index + 1]

        if (eventName !== undefined && nextNode?.kind === 'block') {
          const start = this.instructions.length

          this.compileNodes(nextNode.children, false)

          const end = this.instructions.length

          if (!this.events.has(eventName)) {
            this.events.set(eventName, { start, end })
          }

          index = index + 2
          continue
        }
      }

      const first = node.tokens[0]
      let command = ''

      if (first !== undefined) {
        command = commandNameOf(first.text)
      }

      if (CONDITIONAL_COMMANDS.has(command)) {
        index = this.compileConditional(nodes, index, node.tokens, command)
        continue
      }

      if (command === 'else') {
        index = this.compileStandaloneElse(nodes, index)
        continue
      }

      this.instructions.push({ kind: 'statement', tokens: node.tokens })
      index = index + 1
    }
  }

  /**
   * Emits the instructions of a conditional statement and its branches.
   *
   * @param nodes The statement list the conditional stands in.
   * @param index Where the conditional stands in the list.
   * @param tokens The conditional and its inline statement.
   * @param command The normalized name of the command.
   *
   * @returns The index after the conditional and its branches.
   */
  private compileConditional(
    nodes: readonly ScriptNode[],
    index: number,
    tokens: readonly AslToken[],
    command: string,
  ): number {
    const inlineTokens = inlineTokensOf(command, tokens)
    const control: MutableConditional = { kind: 'conditional', tokens, falseTarget: 0 }

    this.instructions.push(control)

    let cursor = index + 1

    if (inlineTokens !== undefined) {
      this.instructions.push({ kind: 'statement', tokens: inlineTokens })
      cursor = this.advanceLabels(nodes, cursor)

      const elsePart = this.compileElsePart(nodes, cursor)

      if (elsePart !== undefined) {
        control.falseTarget = elsePart.bodyStart
        return elsePart.nextIndex
      }

      control.falseTarget = this.instructions.length
      return cursor
    }

    cursor = this.advanceLabels(nodes, cursor)

    const bodyNode = nodes[cursor]

    if (bodyNode !== undefined && bodyNode.kind !== 'label') {
      this.compileBodyNode(bodyNode)
      cursor = cursor + 1
    }

    cursor = this.advanceLabels(nodes, cursor)

    const elsePart = this.compileElsePart(nodes, cursor)

    if (elsePart !== undefined) {
      control.falseTarget = elsePart.bodyStart
      return elsePart.nextIndex
    }

    control.falseTarget = this.instructions.length

    return cursor
  }

  /**
   * Emits a standalone `ELSE` statement.
   *
   * @param nodes The statement list the `ELSE` stands in.
   * @param index Where the `ELSE` stands in the list.
   *
   * @returns The index after the `ELSE` body.
   */
  private compileStandaloneElse(nodes: readonly ScriptNode[], index: number): number {
    const part = this.compileElsePart(nodes, index)

    if (part === undefined) {
      return index + 1
    }

    return part.nextIndex
  }

  /**
   * Emits an `ELSE` statement and its branch, when the node at the index is one.
   *
   * @param nodes The statement list.
   * @param index The index of the possible `ELSE`.
   *
   * @returns The start of the else body and the index after it, or `undefined` when the node is not an `ELSE`.
   */
  private compileElsePart(
    nodes: readonly ScriptNode[],
    index: number,
  ): { readonly bodyStart: number; readonly nextIndex: number } | undefined {
    const node = nodes[index]

    if (node?.kind !== 'statement') {
      return undefined
    }

    const first = node.tokens[0]

    if (first === undefined || commandNameOf(first.text) !== 'else') {
      return undefined
    }

    const inlineTokens = node.tokens.slice(1)
    const instruction: MutableElse = { kind: 'else', skipTarget: 0 }

    this.instructions.push(instruction)

    let next = index + 1

    if (inlineTokens.length > 0) {
      const bodyStart = this.instructions.length

      this.instructions.push({ kind: 'statement', tokens: inlineTokens })
      next = this.advanceLabels(nodes, next)
      instruction.skipTarget = this.instructions.length

      return { bodyStart, nextIndex: next }
    }

    next = this.advanceLabels(nodes, next)

    const bodyStart = this.instructions.length
    const bodyNode = nodes[next]

    if (bodyNode !== undefined && bodyNode.kind !== 'label') {
      this.compileBodyNode(bodyNode)
      next = next + 1
    }

    instruction.skipTarget = this.instructions.length

    return { bodyStart, nextIndex: next }
  }

  /**
   * Emits the body node of a branch.
   *
   * @param node The block or statement of the branch.
   */
  private compileBodyNode(node: ScriptNode): void {
    if (node.kind === 'block') {
      this.compileNodes(node.children, false)
      return
    }

    if (node.kind === 'statement') {
      this.instructions.push({ kind: 'statement', tokens: node.tokens })
    }
  }
}

/**
 * Reads a script as one flat program.
 *
 * @remarks
 * The parser reads the whole script: the events, the top-level code, the labels of every block and the repeated event
 * blocks. The program keeps the first event block of every name as the normal event, and every label as a jump target.
 *
 * @param text The text of the ASL script.
 *
 * @returns The flat program.
 */
export function scriptProgramOf(text: string): ScriptProgram {
  return new ScriptCompiler().compile(scriptNodesOf(text))
}
