import { ASL_COMMANDS } from './commands.ts'

/**
 * What a token of a script is, as the script viewer colors it.
 *
 * @remarks
 * The kinds follow the grammar of the ASL language of the VS Code extension (TODO 374): the commands of the engine, the
 * events of an `ON ...` block, the flow words, the variables with their sigils, the labels, the strings, the numbers, the
 * flags and the punctuation. The viewer colors them with one color each, so the author reads a script the way the
 * extension draws it, without the extension.
 */
export type AslTokenKind =
  | 'command'
  | 'comment'
  | 'event'
  | 'flag'
  | 'flow'
  | 'interpolation'
  | 'label'
  | 'number'
  | 'operator'
  | 'plain'
  | 'punctuation'
  | 'string'
  | 'variable'

/**
 * One token of a line of a script.
 */
export type AslToken = {
  /**
   * What the token is.
   */
  readonly kind: AslTokenKind
  /**
   * The text of the token, the way the script writes it.
   */
  readonly text: string
}

/**
 * The commands of the engine, keyed by the canonical form the engine compares.
 */
const COMMAND_SET = new Set(ASL_COMMANDS)

/**
 * The prefix of the timer commands, which the engine builds from the word itself.
 */
const TIMER_PREFIX = 'timer'

/**
 * The sigils of the variables: `#`, `&` and `$` are global, `§`, `@` and `£` are entity local.
 */
const VARIABLE_SIGILS = new Set(['#', '&', '$', '§', '@', '£'])

/**
 * The words of the flow, which the grammar colors apart from the commands.
 */
const FLOW_WORDS = new Set(['if', 'else', 'accept', 'refuse', 'return', 'random'])

/**
 * The words of a comparison, which read as operators.
 */
const OPERATOR_WORDS = new Set(['!isgroup', 'iselement', 'isclass', 'isgroup', 'isin', 'istype'])

/**
 * The characters that get a token of their own.
 */
const PUNCTUATION_CHARACTERS = new Set(['(', ')', '{', '}'])

/**
 * The pattern of a number.
 */
const NUMBER_PATTERN = /^-?\d+(?:\.\d+)?$/u

/**
 * The pattern of a flag (`-abc`).
 */
const FLAG_PATTERN = /^-[a-z]+$/iu

/**
 * The pattern of the ascii uppercase letters.
 */
const ASCII_UPPERCASE = /[A-Z]/gu

/**
 * The pattern of the underscores.
 */
const UNDERSCORES = /_/gu

/**
 * The pattern of the line ends, the scripts of the game use CRLF.
 */
const LINE_ENDS = /\r?\n/u

/**
 * Lowercases the ascii letters only, the way the engine does it.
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
 * Tells whether a word is a command of the engine.
 *
 * @remarks
 * The engine lowercases the word and strips the underscores before it compares it, so `PLAY_SOUND`, `play_sound` and
 * `playsound` are the same command; every `timer<name>` word is one too.
 *
 * @param text The word of the script.
 *
 * @returns True when the engine knows the word as a command.
 */
function isCommandOf(text: string): boolean {
  const normalized = asciiLowerCaseOf(text).replaceAll(UNDERSCORES, '')

  return COMMAND_SET.has(normalized) || normalized.startsWith(TIMER_PREFIX)
}

/**
 * Tells whether the character separates two tokens, the way the engine reads a script.
 *
 * @param character The character to read.
 *
 * @returns True for a whitespace, and for the parentheses and the braces, which the engine splits on as well.
 */
function isSeparator(character: string): boolean {
  return character <= ' ' || character === '(' || character === ')' || character === '{' || character === '}'
}

/**
 * Tells whether the character ends a word.
 *
 * @param character The character to read.
 *
 * @returns True when the word ends there.
 */
function isWordTerminator(character: string): boolean {
  return isSeparator(character) || character === '"'
}

/**
 * Classifies a word of a script.
 *
 * @param text The word the reader took, the way the script writes it.
 * @param previousWord The word before it, which tells the event name of an `ON` block.
 *
 * @returns The kind the viewer colors the word with.
 */
function kindOfWord(text: string, previousWord: string | undefined): AslTokenKind {
  const firstCharacter = text[0] ?? ''

  if (firstCharacter === '^' || VARIABLE_SIGILS.has(firstCharacter)) {
    return 'variable'
  }

  // the `ON` of an event block, and the name of the event after it, take the color of the events
  if (asciiLowerCaseOf(text) === 'on') {
    return 'event'
  }

  if (previousWord !== undefined && asciiLowerCaseOf(previousWord) === 'on') {
    return 'event'
  }

  if (FLOW_WORDS.has(asciiLowerCaseOf(text))) {
    return 'flow'
  }

  if (OPERATOR_WORDS.has(asciiLowerCaseOf(text))) {
    return 'operator'
  }

  if (text === '==') {
    return 'operator'
  }

  if (NUMBER_PATTERN.test(text)) {
    return 'number'
  }

  if (FLAG_PATTERN.test(text)) {
    return 'flag'
  }

  if (isCommandOf(text)) {
    return 'command'
  }

  return 'plain'
}

/**
 * The text of the line the reader is on, and what it has read so far.
 */
type LexerState = {
  readonly text: string
  index: number
  readonly tokens: AslToken[]
  /**
   * The last word the reader took, which tells the event name of an `ON` block.
   */
  previousWord: string | undefined
}

/**
 * Reads a punctuation character, which is a token of its own.
 *
 * @param state The reader.
 */
function readPunctuation(state: LexerState): void {
  state.tokens.push({ kind: 'punctuation', text: state.text[state.index] ?? '' })
  state.index = state.index + 1
  state.previousWord = undefined
}

/**
 * Reads the run of the separators, which stays in the tokens as plain text.
 *
 * @param state The reader.
 */
function readSpaces(state: LexerState): void {
  const start = state.index

  while (state.index < state.text.length) {
    const character = state.text[state.index] ?? ''

    if (!isSeparator(character) || PUNCTUATION_CHARACTERS.has(character)) {
      break
    }

    state.index = state.index + 1
  }

  state.tokens.push({ kind: 'plain', text: state.text.slice(start, state.index) })
}

/**
 * Reads the rest of the line as a comment.
 *
 * @param state The reader.
 */
function readComment(state: LexerState): void {
  state.tokens.push({ kind: 'comment', text: state.text.slice(state.index) })
  state.index = state.text.length
}

/**
 * Reads a quoted string, which ends at the closing quote or at the end of the line.
 *
 * @param state The reader.
 */
function readString(state: LexerState): void {
  const start = state.index

  state.index = state.index + 1

  while (state.index < state.text.length && state.text[state.index] !== '"') {
    state.index = state.index + 1
  }

  // the closing quote, when the line has one
  if (state.index < state.text.length) {
    state.index = state.index + 1
  }

  state.tokens.push({ kind: 'string', text: state.text.slice(start, state.index) })
  state.previousWord = undefined
}

/**
 * Reads a bare `~name~` interpolation.
 *
 * @param state The reader.
 */
function readInterpolation(state: LexerState): void {
  const start = state.index

  state.index = state.index + 1

  while (state.index < state.text.length) {
    const character = state.text[state.index] ?? ''

    if (character === '~' || isWordTerminator(character)) {
      break
    }

    state.index = state.index + 1
  }

  if (state.index < state.text.length && state.text[state.index] === '~') {
    state.index = state.index + 1
  }

  state.tokens.push({ kind: 'interpolation', text: state.text.slice(start, state.index) })
  state.previousWord = undefined
}

/**
 * Reads a `>>label`: the mark and the name of the label read apart.
 *
 * @param state The reader.
 */
function readLabel(state: LexerState): void {
  state.tokens.push({ kind: 'punctuation', text: '>>' })
  state.index = state.index + 2

  const start = state.index

  while (state.index < state.text.length && !isWordTerminator(state.text[state.index] ?? '')) {
    state.index = state.index + 1
  }

  if (state.index > start) {
    state.tokens.push({ kind: 'label', text: state.text.slice(start, state.index) })
  }

  state.previousWord = undefined
}

/**
 * Reads a word of the script.
 *
 * @param state The reader.
 */
function readWord(state: LexerState): void {
  const start = state.index

  while (state.index < state.text.length) {
    const character = state.text[state.index] ?? ''

    if (isWordTerminator(character)) {
      break
    }

    if (character === '/' && state.text[state.index + 1] === '/') {
      break
    }

    state.index = state.index + 1
  }

  if (state.index === start) {
    state.index = state.index + 1

    return
  }

  const text = state.text.slice(start, state.index)

  state.tokens.push({ kind: kindOfWord(text, state.previousWord), text })
  state.previousWord = text
}

/**
 * Reads the tokens of one line of a script.
 *
 * @remarks
 * The tokenizer follows the engine's reader (`script::Context`): every byte below or equal to a space separates the
 * tokens, `(`, `)`, `{` and `}` are tokens of their own, `//` cuts the rest of the line, a string is `"..."` without an
 * escape character, and `~` toggles an interpolation. The `>>` of a label, the variables (`^...` and the sigils), the
 * numbers and the flags come out as their own kinds, so the viewer can color them (TODO 374).
 *
 * The spaces travel as `plain` tokens: a line rendered from its tokens is the line of the script, character for
 * character.
 *
 * @param line The line to read.
 *
 * @returns The tokens of the line, in order.
 */
export function aslTokensOf(line: string): AslToken[] {
  const state: LexerState = { text: line, index: 0, tokens: [], previousWord: undefined }

  while (state.index < line.length) {
    const character = line[state.index] ?? ''
    const next = line[state.index + 1]

    if (PUNCTUATION_CHARACTERS.has(character)) {
      readPunctuation(state)
    } else if (isSeparator(character)) {
      readSpaces(state)
    } else if (character === '/' && next === '/') {
      readComment(state)
    } else if (character === '"') {
      readString(state)
    } else if (character === '~') {
      readInterpolation(state)
    } else if (character === '>' && next === '>') {
      readLabel(state)
    } else {
      readWord(state)
    }
  }

  return state.tokens
}

/**
 * Reads the lines of a script, each as its tokens.
 *
 * @remarks
 * The scripts the game ships end their last line with a break, and that break does not open a line of its own in the
 * viewer: the numbers read like the lines of the file (`wc -l`). The CRLF of the game's files is read as a line end.
 *
 * @param text The text of the script.
 *
 * @returns The tokens of every line, in order.
 */
export function aslLinesOf(text: string): AslToken[][] {
  if (text === '') {
    return []
  }

  const lines = text.split(LINE_ENDS)

  if (lines.length > 1 && lines.at(-1) === '') {
    lines.pop()
  }

  return lines.map((line) => {
    return aslTokensOf(line)
  })
}
