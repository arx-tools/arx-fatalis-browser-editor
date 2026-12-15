import type { Completion, CompletionContext, CompletionResult, CompletionSource } from '@codemirror/autocomplete'
import type { Extension } from '@codemirror/state'
import { hoverTooltip } from '@codemirror/view'
import { ASL_COMMANDS } from './commands.ts'
import {
  COMMAND_WIKI_URL,
  commandOperandValuesOf,
  commandSubcommandsOf,
  commandSummaryOf,
  normalizeCommandOf,
} from './commandDocs.ts'
import { aslTokensOf, type AslToken } from './tokens.ts'

/**
 * The word the completion of a script is about: the letters, the digits and the underscores of a command or one of its
 * operands.
 */
const WORD_PATTERN = /\w*/u

/**
 * The pattern of one character of a word.
 */
const WORD_CHARACTER = /\w/u

/**
 * The pattern of the start of a statement: nothing, or a label mark and its name.
 *
 * @remarks
 * A command can follow a `>>label` on the same line. The label itself is not a statement: the pattern asks for the space
 * after the label, so the completion of a label name does not show the commands (2026-12-14, the owner).
 */
const STATEMENT_START_PATTERN = /^\s*(?:>>\S+\s+)?$/u

/**
 * Reads the place a word ends at in a text.
 *
 * @param text The text to read.
 *
 * @returns The offset of the first character of the last word, from the start of the text.
 */
function lastWordStartOf(text: string): number {
  let index = text.length

  while (index > 0) {
    const character = text[index - 1] ?? ''

    if (!WORD_CHARACTER.test(character)) {
      break
    }

    index = index - 1
  }

  return index
}

/**
 * A choice of the completion of a script.
 */
export type AslCompletionChoice = {
  /**
   * The text the list shows.
   */
  readonly label: string
  /**
   * The text the choice writes.
   */
  readonly insertText: string
  /**
   * What the choice is: a command, a subcommand or a fixed value of an operand.
   */
  readonly kind: 'command' | 'subcommand' | 'value'
  /**
   * The kind of the choice at the right edge of the list.
   */
  readonly detail: string
}

/**
 * The choices of a completion of a script, with the place they replace.
 */
export type AslCompletionResult = {
  /**
   * The offset the choice starts at, from the start of the source.
   */
  readonly from: number
  /**
   * The choices, in the order of the list.
   */
  readonly options: readonly AslCompletionChoice[]
}

/**
 * Tells whether a token is a space between two words.
 *
 * @param token The token to test.
 *
 * @returns True for a run of spaces, which is a `plain` token too.
 */
function isSpaceOf(token: AslToken): boolean {
  return token.kind === 'plain' && token.text.trim() === ''
}

/**
 * Reads the tokens of the text before the word of the completion, without the spaces of the line.
 *
 * @param text The text before the word of the completion.
 *
 * @returns The tokens of the text, in order.
 */
function tokensOf(text: string): AslToken[] {
  return aslTokensOf(text).filter((token) => {
    return !isSpaceOf(token) && token.kind !== 'punctuation'
  })
}

/**
 * Reads the first command of a line with its tokens.
 *
 * @param tokens The tokens of the line, without its spaces and punctuation.
 *
 * @returns The index of the command, or `-1` when the line has no command before the word of the completion.
 */
function firstCommandIndexOf(tokens: readonly AslToken[]): number {
  for (const [index, token] of tokens.entries()) {
    if (token.kind === 'command' || token.kind === 'flow') {
      return index
    }
  }

  return -1
}

/**
 * Counts the operands a command has before the word of the completion.
 *
 * @remarks
 * The flags of a command are not operands: the `-m` of `objecthide -m target yes` picks a mode, and the `yes` is the
 * second operand after the target. The spaces and the punctuation of the line do not count either.
 *
 * @param tokens The tokens of the line, without its spaces and punctuation.
 * @param commandIndex The index of the command in the tokens.
 *
 * @returns The number of the operands after the command.
 */
function operandCountOf(tokens: readonly AslToken[], commandIndex: number): number {
  let count = 0

  for (const token of tokens.slice(commandIndex + 1)) {
    if (token.kind === 'flag') {
      continue
    }

    count = count + 1
  }

  return count
}

/**
 * Tells whether the letters of a word are all uppercase, the way the author wrote them.
 *
 * @remarks
 * The engine lowercases the script, so the case of a word says nothing about the command. The completion follows the
 * case of the word the author is typing: a word of capital letters offers capital letters, and a word of small letters
 * offers small letters (2026-12-14, the owner).
 *
 * @param text The word to read.
 *
 * @returns True when the word has no small letters.
 */
function isUppercaseOf(text: string): boolean {
  return text === text.toUpperCase()
}

/**
 * Reads the command choices of a prefix.
 *
 * @remarks
 * The engine strips the underscores from a command, so the author can put one anywhere in the word (`SET_SHOP`,
 * `setshop`, `s_e_t_s_h_o_p`). The label carries the typed prefix and the rest of the canonical command, so a `set_s`
 * offers `set_shop`: the suggestion follows the variant the author writes (2026-12-14, the owner).
 *
 * @param prefix The word the author is typing.
 *
 * @returns The commands that start with the normalized prefix, in the order of the command list.
 */
function commandChoicesOf(prefix: string): AslCompletionChoice[] {
  const normalized = normalizeCommandOf(prefix)
  const uppercase = isUppercaseOf(prefix)
  const options: AslCompletionChoice[] = []

  for (const command of ASL_COMMANDS) {
    if (!command.startsWith(normalized)) {
      continue
    }

    const rest = command.slice(normalized.length)
    let label = `${prefix}${rest}`

    if (uppercase) {
      label = `${prefix}${rest.toUpperCase()}`
    }

    // the word the author already wrote is not a completion: the list of a full command would offer the same word
    if (label === prefix) {
      continue
    }

    options.push({ label, insertText: label, kind: 'command', detail: 'command' })
  }

  return options
}

/**
 * Reads the choices of a list of fixed values or subcommands.
 *
 * @param values The texts the command reads.
 * @param prefix The word the author is typing.
 * @param kind What the choice is.
 * @param detail The kind of the choice at the right edge of the list.
 *
 * @returns The choices that start with the prefix, in the order of the list.
 */
function choicesOf(
  values: readonly string[],
  prefix: string,
  kind: 'subcommand' | 'value',
  detail: string,
): AslCompletionChoice[] {
  const normalized = normalizeCommandOf(prefix)
  const uppercase = isUppercaseOf(prefix)
  const options: AslCompletionChoice[] = []

  for (const value of values) {
    if (!normalizeCommandOf(value).startsWith(normalized)) {
      continue
    }

    let label = value.toLowerCase()

    if (uppercase) {
      label = value.toUpperCase()
    }

    if (label === prefix) {
      continue
    }

    options.push({ label, insertText: label, kind, detail })
  }

  return options
}

/**
 * Reads the operands a command can write at a place of its line.
 *
 * @param command The canonical form of the command.
 * @param position The place of the operand after the command.
 * @param prefix The word the author is typing.
 *
 * @returns The choices of the operand, or `undefined` when the operand is free.
 */
function operandChoicesOf(command: string, position: number, prefix: string): AslCompletionChoice[] | undefined {
  const values = commandOperandValuesOf(command, position)

  if (values !== undefined) {
    return choicesOf(values, prefix, 'value', 'value')
  }

  if (position === 0) {
    const subcommands = commandSubcommandsOf(command)

    if (subcommands.length > 0) {
      return choicesOf(subcommands, prefix, 'subcommand', `${command} subcommand`)
    }
  }

  return undefined
}

/**
 * Reads the choices of the completion of a script at a place of it.
 *
 * @remarks
 * A statement starts with a command, and a command with a fixed operand offers its values: `set_shop` has `yes` and
 * `no`, `setevent` has them after the event name, and `inventory` has its subcommands (2026-12-14, the owner). The
 * flags of a command do not count as operands.
 *
 * @param text The text of the script.
 * @param offset The offset of the caret, from the start of the source.
 *
 * @returns The choices with the place they replace, or `undefined` when the place has none.
 */
export function aslCompletionsOf(text: string, offset: number): AslCompletionResult | undefined {
  const lineStart = text.lastIndexOf('\n', Math.max(0, offset - 1)) + 1
  const lineBefore = text.slice(lineStart, offset)
  const wordStart = lastWordStartOf(lineBefore)
  const wordText = lineBefore.slice(wordStart)
  const beforeWord = lineBefore.slice(0, wordStart)
  const from = lineStart + wordStart

  if (STATEMENT_START_PATTERN.test(beforeWord)) {
    const options = commandChoicesOf(wordText)

    if (options.length === 0) {
      return undefined
    }

    return { from, options }
  }

  const tokens = tokensOf(beforeWord)
  const last = tokens.at(-1)

  // a word in a comment is not a command or an operand: the rest of the line is the text of the comment
  if (last?.kind === 'comment') {
    return undefined
  }

  const commandIndex = firstCommandIndexOf(tokens)

  if (commandIndex === -1) {
    return undefined
  }

  const commandToken = tokens[commandIndex]

  if (commandToken === undefined) {
    return undefined
  }

  const command = normalizeCommandOf(commandToken.text)
  const position = operandCountOf(tokens, commandIndex)
  const options = operandChoicesOf(command, position, wordText)

  if (options === undefined || options.length === 0) {
    return undefined
  }

  return { from, options }
}

/**
 * Builds the source of the completion of a script.
 *
 * @remarks
 * The source runs again on every keystroke: the labels follow the underscores and the case of the word, so a typed
 * `set_` offers `set_shop` and not the canonical `setshop` (2026-12-14, the owner).
 *
 * @returns The source the field asks for the choices of the script at the caret.
 */
export function aslCompletionSourceOf(): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(WORD_PATTERN)

    // an empty word is an explicit request (the keys of the completion): a space that follows a command opens no list of
    // its own
    if (word === null || (word.from === word.to && !context.explicit)) {
      return null
    }

    const result = aslCompletionsOf(context.state.doc.toString(), context.pos)

    if (result === undefined) {
      return null
    }

    const options: Completion[] = result.options.map((choice) => {
      return { label: choice.label, detail: choice.detail, type: choice.kind }
    })

    return { from: result.from, options }
  }
}

/**
 * The command at a place of the script.
 *
 * @param text The text of the script.
 * @param offset The offset of the pointer, from the start of the source.
 *
 * @returns The token of the command, with its place, or `undefined` when the place is not on a command.
 */
function commandTokenAtOf(
  text: string,
  offset: number,
): { readonly token: AslToken; readonly from: number; readonly to: number } | undefined {
  const lineStart = text.lastIndexOf('\n', Math.max(0, offset - 1)) + 1
  const newline = text.indexOf('\n', offset)
  let lineEnd = text.length

  if (newline !== -1) {
    lineEnd = newline
  }

  const lineText = text.slice(lineStart, lineEnd)
  let at = 0

  for (const token of aslTokensOf(lineText)) {
    const from = lineStart + at
    const to = from + token.text.length

    at = at + token.text.length

    if (offset >= from && offset < to) {
      return { token, from, to }
    }
  }

  return undefined
}

/**
 * Writes a text of a command into a box, with the backtick-delimited words as code and the markdown links as links.
 *
 * @param parent The box that takes the text.
 * @param text The text of the description.
 */
function appendMarkedTextOf(parent: HTMLElement, text: string): void {
  let at = 0

  while (at < text.length) {
    const codeStart = text.indexOf('`', at)
    const linkStart = text.indexOf('[', at)
    let next = -1

    if (codeStart === -1) {
      next = linkStart
    } else if (linkStart === -1) {
      next = codeStart
    } else {
      next = Math.min(codeStart, linkStart)
    }

    if (next === -1) {
      parent.append(document.createTextNode(text.slice(at)))

      return
    }

    if (next > at) {
      parent.append(document.createTextNode(text.slice(at, next)))
    }

    if (text[next] === '`') {
      const close = text.indexOf('`', next + 1)

      if (close === -1) {
        parent.append(document.createTextNode(text.slice(next)))

        return
      }

      const code = document.createElement('code')

      code.textContent = text.slice(next + 1, close)
      parent.append(code)
      at = close + 1

      continue
    }

    const labelEnd = text.indexOf(']', next + 1)

    if (labelEnd === -1) {
      parent.append(document.createTextNode('['))
      at = next + 1

      continue
    }

    const urlStart = labelEnd + 1

    if (text[urlStart] !== '(') {
      parent.append(document.createTextNode('['))
      at = next + 1

      continue
    }

    const urlEnd = text.indexOf(')', urlStart + 1)

    if (urlEnd === -1) {
      parent.append(document.createTextNode('['))
      at = next + 1

      continue
    }

    const label = text.slice(next + 1, labelEnd)
    const url = text.slice(urlStart + 1, urlEnd)

    if (!url.startsWith('https://')) {
      parent.append(document.createTextNode(`[${label}](${url})`))
      at = urlEnd + 1

      continue
    }

    const link = document.createElement('a')

    link.href = url
    link.textContent = label
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    parent.append(link)
    at = urlEnd + 1
  }
}

/**
 * The box of the tooltip of a command.
 *
 * @param word The word of the command, the way the script writes it.
 * @param summary The description of the command, when it has one.
 *
 * @returns The box of the popup.
 */
function commandPopupOf(word: string, summary: string | undefined): HTMLElement {
  const dom = document.createElement('div')
  const line = document.createElement('p')
  const namePart = document.createElement('code')

  dom.className = 'asl-symbol-popup asl-command-popup'
  line.className = 'asl-symbol-popup-value'
  namePart.textContent = word
  line.append(namePart)
  line.append(document.createTextNode(' — command'))
  dom.append(line)

  if (summary !== undefined) {
    const description = document.createElement('p')

    description.className = 'asl-command-popup-summary'
    appendMarkedTextOf(description, summary)
    dom.append(description)
  }

  const linkLine = document.createElement('p')
  const link = document.createElement('a')

  linkLine.className = 'asl-command-popup-link-line'
  link.href = COMMAND_WIKI_URL
  link.textContent = 'Command catalogue'
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  linkLine.append(link)
  dom.append(linkLine)

  return dom
}

/**
 * The tooltip of a command, over its word.
 *
 * @remarks
 * The tooltip says what the command does and links the wiki catalogue of the commands, the way the VS Code extension
 * shows it (2026-12-14, the owner).
 *
 * @returns The extension of the editor.
 */
export function commandTooltipsOf(): Extension {
  return hoverTooltip((view, pos) => {
    const found = commandTokenAtOf(view.state.doc.toString(), pos)

    if (found === undefined) {
      return null
    }

    const { token, from, to } = found

    if (token.kind !== 'command' && token.kind !== 'flow') {
      return null
    }

    const summary = commandSummaryOf(normalizeCommandOf(token.text))

    return {
      pos: from,
      end: to,
      above: true,
      create: (): { dom: HTMLElement } => {
        return { dom: commandPopupOf(token.text, summary) }
      },
    }
  })
}
