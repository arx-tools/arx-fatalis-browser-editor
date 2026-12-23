import type { AslToken } from '../../../asl/tokens.ts'
import { systemVariableOf } from '../../../asl/systemVariables.ts'
import {
  asciiLowerCaseOf,
  objectTypeFlagOf,
  type AppearanceSystemValue,
  type AppearanceWorld,
} from './appearanceWorld.ts'
import { entityIdOf, resolveEntityOf, type AppearanceEntity } from './appearanceLookup.ts'

/**
 * The script state the variable, operator and state commands read and write.
 */
export type AppearanceScriptState = {
  /**
   * The entity whose scripts run.
   */
  readonly entity: AppearanceEntity
  /**
   * The world of the level, when the caller gave one.
   */
  readonly world: AppearanceWorld | undefined
  /**
   * The variables the scripts set, by their name including the sigil.
   */
  readonly variables: Map<string, string | number>
  /**
   * The deterministic random generator of the entity.
   */
  readonly random: () => number
  /**
   * The groups the entity has, by their lower case name.
   */
  readonly groups: Set<string>
  /**
   * The object type flags of the entity.
   */
  typeFlags: number
  /**
   * The current target of the entity: `none`, `player` or an entity id.
   */
  target: string
  /**
   * The sender of the events, as `^SENDER` reads it.
   */
  readonly sender: string
  /**
   * The parameters of the events, as `^$PARAM1`, `^&PARAM1` and `^#PARAM1` read them.
   */
  readonly parameters: readonly string[]
  /**
   * The scale of the entity.
   */
  scale: number
}

/**
 * The operators that compare text.
 */
const TEXT_OPERATORS = new Set(['!isgroup', 'isclass', 'iselement', 'isgroup', 'isin', 'istype'])

/**
 * The operators the engine knows.
 */
const KNOWN_OPERATORS = new Set(['!=', '<=', '<', '==', '>=', '>', ...TEXT_OPERATORS])

/**
 * The sigils of the numeric variables and literals.
 */
const NUMBER_SIGILS = new Set(['#', '§', '&', '@'])

/**
 * The sigils of the text variables and literals.
 */
const TEXT_SIGILS = new Set(['$', '£'])

/**
 * Reads an integer variable.
 *
 * @param state The state of the script.
 * @param name The name of the variable, including the sigil.
 *
 * @returns The value of the variable, or zero when it was not set.
 */
function integerVariableOf(state: AppearanceScriptState, name: string): number {
  const value = state.variables.get(name)

  if (typeof value !== 'number') {
    return 0
  }

  return Math.trunc(value)
}

/**
 * Reads a floating point variable.
 *
 * @param state The state of the script.
 * @param name The name of the variable, including the sigil.
 *
 * @returns The value of the variable, or zero when it was not set.
 */
function floatVariableOf(state: AppearanceScriptState, name: string): number {
  const value = state.variables.get(name)

  if (typeof value !== 'number') {
    return 0
  }

  return value
}

/**
 * Reads a text variable.
 *
 * @param state The state of the script.
 * @param name The name of the variable, including the sigil.
 *
 * @returns The value of the variable, or `void` when it was not set.
 */
function textVariableOf(state: AppearanceScriptState, name: string): string {
  const value = state.variables.get(name)

  if (typeof value !== 'string') {
    return 'void'
  }

  return value
}

/**
 * Reads one of the three parameter system variables: `^$PARAM1`, `^&PARAM2` or `^#PARAM3`.
 *
 * @param state The state of the script.
 * @param key The lower case name of the variable, without the leading `^`.
 *
 * @returns The typed value, or `undefined` when the name is not a parameter variable.
 */
function parameterSystemValueOf(state: AppearanceScriptState, key: string): AppearanceSystemValue | undefined {
  const sign = key.charAt(0)

  if (sign !== '$' && sign !== '&' && sign !== '#') {
    return undefined
  }

  if (!key.startsWith(`${sign}param`)) {
    return undefined
  }

  const indexText = key.slice(6)

  if (!/^[1-3]$/u.test(indexText)) {
    return undefined
  }

  const parameter = state.parameters[Number(indexText) - 1] ?? ''

  if (sign === '$') {
    return { type: 'text', value: parameter }
  }

  if (sign === '&') {
    const parsed = Number.parseFloat(parameter)

    if (!Number.isFinite(parsed)) {
      return { type: 'number', value: 0 }
    }

    return { type: 'number', value: parsed }
  }

  const parsed = Number.parseInt(parameter, 10)

  if (!Number.isFinite(parsed)) {
    return { type: 'number', value: 0, integer: true }
  }

  return { type: 'number', value: parsed, integer: true }
}

/**
 * Reads a system variable the appearance keeps in its own state.
 *
 * @param state The state of the script.
 * @param key The lower case name of the variable, without the leading `^`.
 *
 * @returns The value and its type, or `undefined` when the appearance does not keep the variable.
 */
function ownSystemValueOf(state: AppearanceScriptState, key: string): AppearanceSystemValue | undefined {
  if (key.startsWith('scale')) {
    return { type: 'number', value: state.scale * 100 }
  }

  if (key === 'gore') {
    return { type: 'number', value: 1, integer: true }
  }

  if (key.startsWith('demo')) {
    return { type: 'number', value: 0, integer: true }
  }

  if (key.startsWith('rnd_')) {
    const max = Number.parseFloat(key.slice('rnd_'.length))

    if (!Number.isFinite(max)) {
      return { type: 'number', value: 0 }
    }

    return { type: 'number', value: state.random() * max }
  }

  const parameter = parameterSystemValueOf(state, key)

  if (parameter !== undefined) {
    return parameter
  }

  if (key.startsWith('target')) {
    return { type: 'text', value: state.target }
  }

  if (key.startsWith('sender')) {
    return { type: 'text', value: state.sender }
  }

  if (key.startsWith('me')) {
    const id = entityIdOf(state.entity)

    if (id === 'player') {
      return { type: 'text', value: 'player' }
    }

    return { type: 'text', value: id }
  }

  return undefined
}

/**
 * Reads a system variable the appearance does not keep in its state.
 *
 * @remarks
 * The optional provider of the world is asked first. The engine knows only the three parameter names, so another
 * `$paramN` is an unknown name and gives the zero long. A known name takes the default of its type from the table of the
 * engine; an unknown name is the zero long the engine returns.
 *
 * @param state The state of the script.
 * @param key The lower case name of the variable, without the leading `^`.
 *
 * @returns The value and its type.
 */
function fallbackSystemValueOf(state: AppearanceScriptState, key: string): AppearanceSystemValue {
  const provided = state.world?.systemVariableOf?.(key)

  if (provided !== undefined) {
    return provided
  }

  if (/^[#$&]param\d+$/u.test(key)) {
    return { type: 'number', value: 0, integer: true }
  }

  const info = systemVariableOf(key)

  if (info?.type === 'string') {
    return { type: 'text', value: '' }
  }

  if (info?.type === 'int') {
    return { type: 'number', value: 0, integer: true }
  }

  if (info?.type === 'number') {
    return { type: 'number', value: 0 }
  }

  return { type: 'number', value: 0, integer: true }
}

/**
 * Reads a system variable with its engine type.
 *
 * @remarks
 * The named event variables (`^TARGET`, `^SENDER`, the parameters), the appearance values (`^SCALE`, `^GORE`, `^DEMO`,
 * `^RND_*`), the target, the sender and `^ME` are read from the state. A variable outside these is read from the
 * optional provider of the world, then from the table of the engine.
 *
 * @param state The state of the script.
 * @param name The name of the system variable, including the leading `^`.
 *
 * @returns The value and its type.
 */
function systemValueOf(state: AppearanceScriptState, name: string): AppearanceSystemValue {
  const key = asciiLowerCaseOf(name).slice(1)
  const own = ownSystemValueOf(state, key)

  if (own !== undefined) {
    return own
  }

  return fallbackSystemValueOf(state, key)
}

/**
 * Reads a system value as text, the way the string context of the engine does.
 *
 * @param value The typed value.
 *
 * @returns The text the string context of the engine sees, like `100` or `2.5`.
 */
function systemValueAsTextOf(value: AppearanceSystemValue): string {
  if (value.type === 'text') {
    return value.value
  }

  if (value.integer === true) {
    return Math.trunc(value.value).toString()
  }

  return value.value.toString()
}

/**
 * Reads a system value as a number, the way the numeric context of the engine does.
 *
 * @param value The typed value.
 *
 * @returns The number the numeric context of the engine sees; a text value is parsed like `atof`.
 */
function systemValueAsNumberOf(value: AppearanceSystemValue): number {
  if (value.type === 'number') {
    return value.value
  }

  const parsed = Number.parseFloat(value.value)

  if (!Number.isFinite(parsed)) {
    return 0
  }

  return parsed
}

/**
 * Reads a variable or a literal as text.
 *
 * @param state The state of the script.
 * @param word The word of the script.
 *
 * @returns The text value.
 */
export function stringValueOf(state: AppearanceScriptState, word: string): string {
  const first = word.charAt(0)

  if (first === '^') {
    return systemValueAsTextOf(systemValueOf(state, word))
  }

  if (first === '#' || first === '§') {
    return integerVariableOf(state, word).toString()
  }

  if (first === '&' || first === '@') {
    return floatVariableOf(state, word).toString()
  }

  if (first === '$' || first === '£') {
    return textVariableOf(state, word)
  }

  return word
}

/**
 * Reads a variable or a literal as a number.
 *
 * @param state The state of the script.
 * @param word The word of the script.
 *
 * @returns The numeric value.
 */
export function numberValueOf(state: AppearanceScriptState, word: string): number {
  if (word === '') {
    return 0
  }

  const first = word.charAt(0)

  if (first === '^') {
    return systemValueAsNumberOf(systemValueOf(state, word))
  }

  if (first === '#' || first === '§') {
    return integerVariableOf(state, word)
  }

  if (first === '&' || first === '@') {
    return floatVariableOf(state, word)
  }

  const parsed = Number.parseFloat(word)

  if (!Number.isFinite(parsed)) {
    return 0
  }

  return parsed
}

/**
 * Expands the `~variable~` interpolations of a word.
 *
 * @param state The state of the script.
 * @param text The word to expand.
 *
 * @returns The word with every interpolation resolved.
 */
function expandInterpolationsOf(state: AppearanceScriptState, text: string): string {
  let result = ''
  let index = 0

  while (index < text.length) {
    const start = text.indexOf('~', index)

    if (start === -1) {
      result = result + text.slice(index)
      break
    }

    const end = text.indexOf('~', start + 1)

    if (end === -1) {
      result = result + text.slice(index)
      break
    }

    result = result + text.slice(index, start)
    result = result + stringValueOf(state, asciiLowerCaseOf(text.slice(start + 1, end)))
    index = end + 1
  }

  return result
}

/**
 * Reads the word a token stands for, with quotes and interpolations resolved.
 *
 * @param state The state of the script.
 * @param token The token that holds the word.
 *
 * @returns The word in the lower case form of the engine, or `undefined` when the token is empty.
 */
export function wordOfToken(state: AppearanceScriptState, token: AslToken | undefined): string | undefined {
  if (token === undefined) {
    return undefined
  }

  let { text } = token

  if (token.kind === 'string' && text.startsWith('"') && text.endsWith('"')) {
    text = text.slice(1, -1)
  }

  const expanded = expandInterpolationsOf(state, text)

  if (expanded === '') {
    return ''
  }

  return asciiLowerCaseOf(expanded)
}

/**
 * Reads a boolean from the words the engine accepts.
 *
 * @param word The word of the script.
 *
 * @returns True when the word is `on` or `yes`.
 */
export function booleanOf(word: string): boolean {
  return word === 'on' || word === 'yes'
}

/**
 * Reads the value of a comparison operand.
 *
 * @param state The state of the script.
 * @param word The script word to evaluate.
 * @param expected The type the operator expects when the word is not a variable.
 *
 * @returns The value and its type.
 */
function operandOf(
  state: AppearanceScriptState,
  word: string,
  expected: 'number' | 'text',
): { readonly type: 'number'; readonly value: number } | { readonly type: 'text'; readonly value: string } {
  const first = word.charAt(0)

  if (first === '^') {
    const value = systemValueOf(state, word)

    if (value.type === 'text') {
      return { type: 'text', value: value.value }
    }

    return { type: 'number', value: value.value }
  }

  if (NUMBER_SIGILS.has(first)) {
    return { type: 'number', value: numberValueOf(state, word) }
  }

  if (TEXT_SIGILS.has(first)) {
    return { type: 'text', value: textVariableOf(state, word) }
  }

  if (expected === 'text') {
    return { type: 'text', value: word }
  }

  return { type: 'number', value: numberValueOf(state, word) }
}

/**
 * Evaluates the text operators that compare the values directly.
 *
 * @param name The lower case operator.
 * @param left The text of the left operand.
 * @param right The text of the right operand.
 *
 * @returns The result, or `undefined` when the operator is not a direct text comparison.
 */
function directTextComparisonOf(name: string, left: string, right: string): boolean | undefined {
  if (name === 'isclass') {
    return left.includes(right) || right.includes(left)
  }

  if (name === 'isin') {
    return right.includes(left)
  }

  if (name === 'iselement') {
    return right.split(' ').includes(left)
  }

  if (name === '==') {
    return left === right
  }

  if (name === '!=') {
    return left !== right
  }

  return undefined
}

/**
 * Evaluates a text operator of the engine.
 *
 * @param state The state of the script.
 * @param name The lower case operator.
 * @param left The text of the left operand.
 * @param right The text of the right operand.
 *
 * @returns True when the condition holds.
 */
function textConditionOf(state: AppearanceScriptState, name: string, left: string, right: string): boolean {
  const direct = directTextComparisonOf(name, left, right)

  if (direct !== undefined) {
    return direct
  }

  if (name === '!isgroup') {
    const target = resolveEntityOf(state, left)

    if (target === undefined) {
      // the engine answers both forms false for an entity that is not there
      return false
    }

    return !target.groups.has(asciiLowerCaseOf(right))
  }

  if (name === 'isgroup') {
    const target = resolveEntityOf(state, left)

    if (target === undefined) {
      return false
    }

    return target.groups.has(asciiLowerCaseOf(right))
  }

  if (name === 'istype') {
    const flag = objectTypeFlagOf(right)

    if (flag === 0) {
      return false
    }

    const target = resolveEntityOf(state, left)

    if (target === undefined) {
      return false
    }

    return (target.typeFlags & flag) !== 0
  }

  // numeric-only operators on text warn and return false in the engine
  return false
}

/**
 * Evaluates a numeric operator of the engine.
 *
 * @remarks
 * A text-only operator called with numbers warns and returns true in the engine, like the base `Operator::number`.
 *
 * @param name The lower case operator.
 * @param left The number of the left operand.
 * @param right The number of the right operand.
 *
 * @returns True when the condition holds.
 */
function numberConditionOf(name: string, left: number, right: number): boolean {
  switch (name) {
    case '==': {
      return left === right
    }

    case '!=': {
      return left !== right
    }

    case '<=': {
      return left <= right
    }

    case '<': {
      return left < right
    }

    case '>=': {
      return left >= right
    }

    case '>': {
      return left > right
    }

    default: {
      return true
    }
  }
}

/**
 * Evaluates the condition of an `IF` command.
 *
 * @param state The state of the script.
 * @param left The left word of the comparison.
 * @param operator The operator of the comparison.
 * @param right The right word of the comparison.
 *
 * @returns True when the condition holds.
 */
export function conditionOf(state: AppearanceScriptState, left: string, operator: string, right: string): boolean {
  const name = asciiLowerCaseOf(operator)

  // the engine warns of an unknown operator and executes the block
  if (!KNOWN_OPERATORS.has(name)) {
    return true
  }

  let expected: 'number' | 'text' = 'number'

  if (TEXT_OPERATORS.has(name)) {
    expected = 'text'
  }

  const leftValue = operandOf(state, left, expected)
  const rightValue = operandOf(state, right, leftValue.type)

  if (leftValue.type !== rightValue.type) {
    return false
  }

  if (leftValue.type === 'text' && rightValue.type === 'text') {
    return textConditionOf(state, name, leftValue.value, rightValue.value)
  }

  if (leftValue.type === 'number' && rightValue.type === 'number') {
    return numberConditionOf(name, leftValue.value, rightValue.value)
  }

  return false
}

/**
 * Applies a `SETGROUP` command.
 *
 * @remarks
 * The command is `SETGROUP [-r] <group>`; the group is read through the string context, so a variable or a quoted name
 * works. The groups are lower case, like the lowercased script of the engine. The engine also sets a game flag for the
 * special `door` group; the appearance has no use for it.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The index after the command.
 */
export function setGroupCommandOf(tokens: readonly AslToken[], state: AppearanceScriptState): number {
  let index = 1
  let remove = false

  while (tokens[index]?.kind === 'flag') {
    if (tokens[index]?.text.includes('r') ?? false) {
      remove = true
    }

    index = index + 1
  }

  const groupToken = tokens[index]

  if (groupToken === undefined) {
    return tokens.length
  }

  const groupWord = wordOfToken(state, groupToken)

  if (groupWord !== undefined) {
    // SETGROUP reads the word through the string context, so `£friend` and `^$PARAM1` resolve too
    const group = asciiLowerCaseOf(stringValueOf(state, groupWord))

    if (group !== '') {
      if (remove) {
        state.groups.delete(group)
      } else {
        state.groups.add(group)
      }
    }
  }

  return index + 1
}

/**
 * Applies a `SETOBJECTTYPE` command.
 *
 * @remarks
 * The command is `SETOBJECTTYPE [-r] <type>`. The engine maps the first letter of the type to a bit of `type_flags`;
 * an unknown type leaves the flags alone, as the engine returns a failed command after reading the word.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The index after the command.
 */
export function setObjectTypeCommandOf(tokens: readonly AslToken[], state: AppearanceScriptState): number {
  let index = 1
  let remove = false

  while (tokens[index]?.kind === 'flag') {
    if (tokens[index]?.text.includes('r') ?? false) {
      remove = true
    }

    index = index + 1
  }

  const typeToken = tokens[index]

  if (typeToken === undefined) {
    return tokens.length
  }

  const typeWord = wordOfToken(state, typeToken)

  if (typeWord !== undefined) {
    const flag = objectTypeFlagOf(typeWord)

    if (flag !== 0) {
      if (remove) {
        state.typeFlags = state.typeFlags & ~flag
      } else {
        state.typeFlags = state.typeFlags | flag
      }
    }
  }

  return index + 1
}

/**
 * Applies a `SETTARGET` command.
 *
 * @remarks
 * The command is `SETTARGET [-san] [object] <target>`. The target is looked up the way the engine looks it up: `none`
 * and `path` leave `^TARGET` as `none`, `player` is the player, `self` and `me` are the current entity, and another id
 * has to exist in the world. An unknown id leaves the old target, as the engine only assigns `targetinfo` when the
 * lookup finds an entity. The pathfinding flags of the command have no part in the appearance.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The index after the command.
 */
export function setTargetCommandOf(tokens: readonly AslToken[], state: AppearanceScriptState): number {
  let index = 1

  while (tokens[index]?.kind === 'flag') {
    index = index + 1
  }

  let targetToken = tokens[index]

  if (targetToken === undefined) {
    return tokens.length
  }

  let targetWord = wordOfToken(state, targetToken)

  if (targetWord === 'object') {
    index = index + 1
    targetToken = tokens[index]
    targetWord = wordOfToken(state, targetToken)
  }

  if (targetToken === undefined || targetWord === undefined) {
    return index + 1
  }

  // SETTARGET reads the word through the string context, so `~$PLAYER~`, `^SENDER` and `$target` resolve too
  const target = asciiLowerCaseOf(stringValueOf(state, targetWord))
  const currentId = entityIdOf(state.entity)

  switch (target) {
    case 'none': {
      state.target = 'none'
      break
    }

    case 'path': {
      state.target = 'none'
      break
    }

    case 'player': {
      state.target = 'player'
      break
    }

    case 'self': {
      state.target = currentId
      break
    }

    case 'me': {
      state.target = currentId
      break
    }

    default: {
      if (target === currentId) {
        state.target = currentId
      } else if (state.world?.entityOf?.(target) !== undefined) {
        state.target = target
      }
    }
  }

  return index + 1
}
