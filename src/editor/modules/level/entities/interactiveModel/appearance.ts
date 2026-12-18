import type { ArxInteractiveObject } from 'arx-convert/types'
import seedrandom from 'seedrandom'
import { entityNameOf } from '../../../../../generator/arxMap/entityNames.ts'
import { normalizeScriptTextOf, scriptEditKeyOf, scriptEditStore } from '../../../asl/scriptEdits.ts'
import type { AslToken } from '../../../asl/tokens.ts'
import { readDataFile } from '../../source/dataDir.ts'
import type { ZipFiles } from '../../source/zipFiles.ts'
import type { BodyPart, PartialTweak } from './meshTweak.ts'
import { baseModelPathOf, entityScriptPathsOf, modelPathOfUseMeshOf } from './paths.ts'
import { type ScriptEvents, type ScriptNode, scriptEventsOf } from './scriptProgram.ts'

/**
 * The text of the scripts of an entity, when the source has them.
 */
export type EntityScriptTexts = {
  /**
   * The text of the main (class) script.
   */
  readonly main?: string
  /**
   * The text of the instance script.
   */
  readonly instance?: string
}

/**
 * Where the scripts of an entity are read from.
 */
export type EntityScriptSource = {
  /**
   * The fetch to read the data directory with.
   */
  readonly fetchImpl: typeof fetch
  /**
   * The files of the zip the level came from, when it came from one.
   */
  readonly zipFiles: ZipFiles | undefined
  /**
   * The fingerprint of the level, whose edits of the scripts are keyed by the path.
   */
  readonly levelFingerprint: string | undefined
}

/**
 * The fields of an interactive object the appearance needs.
 */
type AppearanceEntity = Pick<ArxInteractiveObject, 'identifier' | 'name'>

/**
 * What the scripts of an entity make it look like after the load of the level.
 */
export type EntityAppearance = {
  /**
   * The path of the model the entity shows.
   */
  readonly modelPath: string
  /**
   * The partial `TWEAK` commands applied to the model, in the order of the script.
   */
  readonly partialTweaks: readonly PartialTweak[]
  /**
   * The texture names the scripts swap, keyed by the stem of the old texture.
   *
   * @remarks
   * A `TWEAK SKIN` names textures without their extension, while an FTL container keeps the extension it was written
   * with (`npc_human_villager_female_anon1.bmp`). The key is the stem both names share, and the value is the new name
   * without its extension.
   */
  readonly textureReplacements: ReadonlyMap<string, string>
  /**
   * The scale of the entity.
   */
  readonly scale: number
  /**
   * The opacity the `SETTRANSPARENCY` command leaves: one is fully opaque, zero is fully transparent.
   */
  readonly opacity: number
  /**
   * Whether `OBJECT_HIDE` hid the entity during the first-load events.
   */
  readonly hidden: boolean
}

/**
 * The event bodies of an entity's scripts.
 */
type EntityScriptEvents = {
  /**
   * The events of the main (class) script.
   */
  readonly main?: ScriptEvents
  /**
   * The events of the instance script.
   */
  readonly instance?: ScriptEvents
}

/**
 * The result of a script event, as far as the next script and the appearance care.
 */
type EventResult = 'accept' | 'refuse' | 'return'

/**
 * What the execution of a sequence of statements does after the current statement.
 */
type ScriptFlow = 'continue' | EventResult

/**
 * The result of executing one command of a statement.
 */
type CommandResult = {
  /**
   * The token index after the command.
   */
  readonly nextIndex: number
  /**
   * What the event does after the command.
   */
  readonly flow: ScriptFlow
}

/**
 * The condition of a control command and the inline statement after it.
 */
type ScriptControl = {
  /**
   * Whether the block or the inline statement runs.
   */
  readonly condition: boolean
  /**
   * The inline statement after the condition, when the script writes one.
   */
  readonly inline: readonly AslToken[] | undefined
}

/**
 * The flow of a conditional statement and the index of the node after it.
 */
type ControlResult = {
  /**
   * What the event does after the conditional statement.
   */
  readonly flow: ScriptFlow
  /**
   * The index of the node after the conditional statement.
   */
  readonly nextIndex: number
}

/**
 * The state of the appearance while the scripts of an entity run.
 */
type ScriptState = {
  /**
   * The entity whose scripts run.
   */
  readonly entity: AppearanceEntity
  /**
   * The variables the scripts set, by their name including the sigil.
   */
  readonly variables: Map<string, string | number>
  /**
   * The deterministic random generator of the entity.
   */
  readonly random: () => number
  /**
   * The partial `TWEAK` commands in the order they run.
   */
  readonly partialTweaks: PartialTweak[]
  /**
   * The texture swaps the scripts ask for.
   */
  readonly textureReplacements: Map<string, string>
  /**
   * The current full model path.
   */
  modelPath: string
  /**
   * The model a `USE_MESH` selected, when one ran.
   */
  usemeshPath: string | undefined
  /**
   * The scale of the entity.
   */
  scale: number
  /**
   * The opacity of the entity; one is fully opaque, zero is fully transparent.
   */
  opacity: number
  /**
   * Whether `OBJECT_HIDE` hides the entity.
   */
  hidden: boolean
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
const NUMBER_SIGILS = new Set(['^', '#', '§', '&', '@'])

/**
 * The sigils of the text variables and literals.
 */
const TEXT_SIGILS = new Set(['$', '£'])

/**
 * The body parts a `TWEAK` subcommand replaces.
 */
const BODY_TWEAK_PARTS: Readonly<Record<string, readonly BodyPart[]>> = {
  head: ['head'],
  torso: ['torso'],
  legs: ['legs'],
  upper: ['head', 'torso'],
  lower: ['torso', 'legs'],
  up_lo: ['head', 'legs'],
}

/**
 * The pattern of the ascii uppercase letters.
 */
const ASCII_UPPERCASE = /[A-Z]/gu

/**
 * The pattern of a texture extension.
 */
const TEXTURE_EXTENSION_END = /\.(?:jpe?g|bmp|png|tga)$/iu

/**
 * The pattern of a model extension.
 */
const MODEL_EXTENSION_END = /\.(?:teo|ftl)$/iu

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
function commandNameOf(text: string): string {
  return asciiLowerCaseOf(text).replaceAll('_', '')
}

/**
 * Reads the name of a texture without its extension, as the engine compares it.
 *
 * @param name The name from a script or from an FTL container.
 *
 * @returns The lower case name without its image extension.
 */
function textureStemOf(name: string): string {
  return asciiLowerCaseOf(name.replaceAll('\\', '/').replace(TEXTURE_EXTENSION_END, ''))
}

/**
 * Reads the name of a model without its extension, with the separators of the editor.
 *
 * @param name The name from a `TWEAK` command.
 *
 * @returns The name with its slashes normalized, without empty segments and without a model extension.
 */
function modelNameOf(name: string): string {
  return name
    .replaceAll('\\', '/')
    .replace(MODEL_EXTENSION_END, '')
    .split('/')
    .filter((part) => {
      return part !== ''
    })
    .join('/')
    .toLowerCase()
}

/**
 * Reads the random generator of an entity.
 *
 * @param entity The entity whose scripts run.
 *
 * @returns A deterministic generator seeded by the identity of the entity.
 */
function createRandomOf(entity: AppearanceEntity): () => number {
  return seedrandom(`${entity.name}:${entity.identifier}`)
}

/**
 * Reads the path of a body-part `TWEAK` FTL.
 *
 * @param state The appearance state of the moment.
 * @param name The name the `TWEAK` names.
 *
 * @returns The path of the tweak FTL.
 */
function tweakPathOf(state: ScriptState, name: string): string {
  const anchor = state.usemeshPath ?? baseModelPathOf(state.entity)
  const folder = anchor.slice(0, anchor.lastIndexOf('/'))

  return `${folder}/tweaks/${modelNameOf(name)}.ftl`
}

/**
 * Reads an integer variable.
 *
 * @param state The state of the script.
 * @param name The name of the variable, including the sigil.
 *
 * @returns The value of the variable, or zero when it was not set.
 */
function integerVariableOf(state: ScriptState, name: string): number {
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
function floatVariableOf(state: ScriptState, name: string): number {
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
function textVariableOf(state: ScriptState, name: string): string {
  const value = state.variables.get(name)

  if (typeof value !== 'string') {
    return 'void'
  }

  return value
}

/**
 * Reads a system variable as a number.
 *
 * @param state The state of the script.
 * @param name The name of the system variable, including the leading `^`.
 *
 * @returns The value of the variable, or zero when the variable is not known.
 */
function systemNumberVariableOf(state: ScriptState, name: string): number {
  if (name.startsWith('^scale')) {
    return state.scale * 100
  }

  if (name.startsWith('^gore')) {
    return 1
  }

  if (name.startsWith('^demo')) {
    return 0
  }

  if (!name.startsWith('^rnd_')) {
    return 0
  }

  const maxText = name.slice('^rnd_'.length)
  const max = Number.parseFloat(maxText)

  if (!Number.isFinite(max)) {
    return 0
  }

  return state.random() * max
}

/**
 * Reads a variable or a literal as text.
 *
 * @param state The state of the script.
 * @param word The word of the script.
 *
 * @returns The text value.
 */
function stringValueOf(state: ScriptState, word: string): string {
  const first = word.charAt(0)

  if (first === '^') {
    return systemNumberVariableOf(state, word).toString()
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
function numberValueOf(state: ScriptState, word: string): number {
  if (word === '') {
    return 0
  }

  const first = word.charAt(0)

  if (first === '^') {
    return systemNumberVariableOf(state, word)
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
function expandInterpolationsOf(state: ScriptState, text: string): string {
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
function wordOfToken(state: ScriptState, token: AslToken | undefined): string | undefined {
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
function booleanOf(word: string): boolean {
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
  state: ScriptState,
  word: string,
  expected: 'number' | 'text',
): { readonly type: 'number'; readonly value: number } | { readonly type: 'text'; readonly value: string } {
  const first = word.charAt(0)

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
 * Evaluates the condition of an `IF` command.
 *
 * @param state The state of the script.
 * @param left The left word of the comparison.
 * @param operator The operator of the comparison.
 * @param right The right word of the comparison.
 *
 * @returns True when the condition holds.
 */
function conditionOf(state: ScriptState, left: string, operator: string, right: string): boolean {
  const name = asciiLowerCaseOf(operator)

  // the engine warns of an unknown operator and executes the block
  if (!KNOWN_OPERATORS.has(name)) {
    return true
  }

  let expected: 'number' | 'text'

  if (TEXT_OPERATORS.has(name)) {
    expected = 'text'
  } else {
    expected = 'number'
  }

  const leftValue = operandOf(state, left, expected)
  const rightValue = operandOf(state, right, leftValue.type)

  if (leftValue.type !== rightValue.type) {
    return false
  }

  if (leftValue.type === 'text' && rightValue.type === 'text') {
    if (name === 'isclass') {
      return leftValue.value.includes(rightValue.value) || rightValue.value.includes(leftValue.value)
    }

    if (name === 'isin') {
      return rightValue.value.includes(leftValue.value)
    }

    if (name === 'iselement') {
      return rightValue.value.split(' ').includes(leftValue.value)
    }

    if (name === '==') {
      return leftValue.value === rightValue.value
    }

    if (name === '!=') {
      return leftValue.value !== rightValue.value
    }

    // the group and type operators need the entities of the level, which the appearance by path does not read
    return false
  }

  if (leftValue.type === 'number' && rightValue.type === 'number') {
    if (name === '==') {
      return leftValue.value === rightValue.value
    }

    if (name === '!=') {
      return leftValue.value !== rightValue.value
    }

    if (name === '<=') {
      return leftValue.value <= rightValue.value
    }

    if (name === '<') {
      return leftValue.value < rightValue.value
    }

    if (name === '>=') {
      return leftValue.value >= rightValue.value
    }

    if (name === '>') {
      return leftValue.value > rightValue.value
    }
  }

  return false
}

/**
 * Applies a `SET` command.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The index after the command.
 */
function setCommandOf(tokens: readonly AslToken[], state: ScriptState): number {
  const variableToken = tokens[1]
  const valueToken = tokens[2]

  if (variableToken === undefined || valueToken === undefined) {
    return tokens.length
  }

  const variable = wordOfToken(state, variableToken)
  const value = wordOfToken(state, valueToken)

  if (variable === undefined || value === undefined) {
    return tokens.length
  }

  const first = variable.charAt(0)

  switch (first) {
    case '$':
    case '£': {
      state.variables.set(variable, stringValueOf(state, value))
      break
    }

    case '#':
    case '§': {
      state.variables.set(variable, Math.trunc(numberValueOf(state, value)))
      break
    }

    case '&':
    case '@': {
      state.variables.set(variable, numberValueOf(state, value))
      break
    }

    default: {
      break
    }
  }

  return 3
}

/**
 * Applies one arithmetic command to a variable.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 * @param operator The operation the command applies to the variable.
 *
 * @returns The index after the command.
 */
function arithmeticCommandOf(
  tokens: readonly AslToken[],
  state: ScriptState,
  operator: 'add' | 'subtract' | 'multiply' | 'divide',
): number {
  const variableToken = tokens[1]
  const valueToken = tokens[2]

  if (variableToken === undefined || valueToken === undefined) {
    return tokens.length
  }

  const variable = wordOfToken(state, variableToken)
  const valueWord = wordOfToken(state, valueToken)

  if (variable === undefined || valueWord === undefined) {
    return tokens.length
  }

  const value = numberValueOf(state, valueWord)
  const first = variable.charAt(0)

  if (first !== '#' && first !== '§' && first !== '&' && first !== '@') {
    return 3
  }

  const old = numberValueOf(state, variable)
  let result = 0

  switch (operator) {
    case 'add': {
      result = old + value
      break
    }

    case 'subtract': {
      result = old - value
      break
    }

    case 'multiply': {
      result = old * value
      break
    }

    case 'divide': {
      if (value === 0) {
        result = 0
      } else {
        result = old / value
      }

      break
    }
  }

  if (first === '#' || first === '§') {
    state.variables.set(variable, Math.trunc(result))
  } else {
    state.variables.set(variable, result)
  }

  return 3
}

/**
 * Applies a `USE_MESH` command.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The index after the command.
 */
function useMeshCommandOf(tokens: readonly AslToken[], state: ScriptState): number {
  const argument = tokens[1]

  if (argument === undefined) {
    return tokens.length
  }

  const requested = wordOfToken(state, argument)

  if (requested !== undefined && requested !== '') {
    const modelPath = modelPathOfUseMeshOf(state.entity, requested)

    state.modelPath = modelPath
    state.usemeshPath = modelPath
    state.partialTweaks.length = 0
    state.textureReplacements.clear()
  }

  return 2
}

/**
 * Applies a `TWEAK` command.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The index after the command.
 */
function tweakCommandOf(tokens: readonly AslToken[], state: ScriptState): number {
  const typeToken = tokens[1]

  if (typeToken === undefined) {
    return tokens.length
  }

  const type = wordOfToken(state, typeToken)

  if (type === 'skin') {
    const oldToken = tokens[2]
    const newToken = tokens[3]

    if (oldToken === undefined || newToken === undefined) {
      return tokens.length
    }

    const oldName = wordOfToken(state, oldToken)
    const newName = wordOfToken(state, newToken)

    if (oldName === undefined || newName === undefined) {
      return tokens.length
    }

    state.textureReplacements.set(textureStemOf(oldName), textureStemOf(newName))

    return 4
  }

  if (type === 'icon') {
    if (tokens[2] === undefined) {
      return tokens.length
    }

    return 3
  }

  if (type === 'remove') {
    return 2
  }

  const nameToken = tokens[2]

  if (nameToken === undefined) {
    return tokens.length
  }

  if (type === 'all') {
    const name = wordOfToken(state, nameToken)

    if (name === undefined) {
      return tokens.length
    }

    state.modelPath = tweakPathOf(state, name)
    state.partialTweaks.length = 0
    state.textureReplacements.clear()

    return 3
  }

  if (type === undefined) {
    return tokens.length
  }

  const parts = BODY_TWEAK_PARTS[type]

  if (parts === undefined) {
    return tokens.length
  }

  const name = wordOfToken(state, nameToken)

  if (name === undefined) {
    return tokens.length
  }

  state.partialTweaks.push({ parts, modelPath: tweakPathOf(state, name) })

  return 3
}

/**
 * Applies a `SETSCALE` command.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The index after the command.
 */
function setScaleCommandOf(tokens: readonly AslToken[], state: ScriptState): number {
  const valueToken = tokens[1]

  if (valueToken === undefined) {
    return tokens.length
  }

  const value = wordOfToken(state, valueToken)

  if (value === undefined) {
    return tokens.length
  }

  state.scale = numberValueOf(state, value) * 0.01

  return 2
}

/**
 * Applies a `SETTRANSPARENCY` command.
 *
 * @remarks
 * The command names the transparency in percent. The engine adds it to an invisibility of one, and the renderer draws
 * the result as `1 - transparency / 100` of the model with additive blending. The engine clamps nothing, but the script
 * values of the game and the generator stay in the 0 to 100 range, so the editor caps the result there.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The index after the command.
 */
function setTransparencyCommandOf(tokens: readonly AslToken[], state: ScriptState): number {
  const valueToken = tokens[1]

  if (valueToken === undefined) {
    return tokens.length
  }

  const value = wordOfToken(state, valueToken)

  if (value === undefined) {
    return tokens.length
  }

  const transparency = Math.min(100, Math.max(0, numberValueOf(state, value)))
  const transparentPart = transparency * 0.01

  state.opacity = 1 - transparentPart

  return 2
}

/**
 * Tells whether an `OBJECT_HIDE` target names the entity itself.
 *
 * @remarks
 * The engine resolves the target as an entity id (`EntityManager::getById`): `self` and `me` are the entity itself, and
 * a script can also name the id the entity has in the game (`hanged_gob_0001`), the same the engine `idString` returns.
 *
 * @param state The state of the script.
 * @param target The lower case target of the command.
 *
 * @returns True when the target hides or shows the entity itself.
 */
function isSelfTargetOf(state: ScriptState, target: string): boolean {
  if (target === 'self' || target === 'me') {
    return true
  }

  return target === asciiLowerCaseOf(entityNameOf(state.entity))
}

/**
 * Applies an `OBJECT_HIDE` command when it hides the entity itself.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The index after the command.
 */
function objectHideCommandOf(tokens: readonly AslToken[], state: ScriptState): number {
  let index = 1

  while (tokens[index]?.kind === 'flag') {
    index = index + 1
  }

  const targetToken = tokens[index]
  const hideToken = tokens[index + 1]

  if (targetToken === undefined || hideToken === undefined) {
    return tokens.length
  }

  const target = wordOfToken(state, targetToken)
  const hide = wordOfToken(state, hideToken)

  if (target !== undefined && hide !== undefined && isSelfTargetOf(state, target)) {
    state.hidden = booleanOf(hide)
  }

  return index + 2
}

/**
 * Executes one command of a statement.
 *
 * @param tokens The tokens of the statement.
 * @param index The index of the command in the tokens.
 * @param state The state of the script.
 *
 * @returns The index after the command and the flow it asks for.
 */
function executeCommandOf(tokens: readonly AslToken[], index: number, state: ScriptState): CommandResult {
  const token = tokens[index]

  if (token === undefined) {
    return { nextIndex: index, flow: 'continue' }
  }

  const command = commandNameOf(token.text)

  if (command === 'accept') {
    return { nextIndex: index + 1, flow: 'accept' }
  }

  if (command === 'refuse') {
    return { nextIndex: index + 1, flow: 'refuse' }
  }

  if (command === 'return') {
    return { nextIndex: index + 1, flow: 'return' }
  }

  if (command === 'set') {
    return { nextIndex: index + setCommandOf(tokens.slice(index), state), flow: 'continue' }
  }

  if (['inc', 'dec', 'mul', 'div'].includes(command)) {
    let operator: 'add' | 'subtract' | 'multiply' | 'divide'

    switch (command) {
      case 'inc': {
        operator = 'add'
        break
      }

      case 'dec': {
        operator = 'subtract'
        break
      }

      case 'mul': {
        operator = 'multiply'
        break
      }

      default: {
        operator = 'divide'
      }
    }

    return { nextIndex: index + arithmeticCommandOf(tokens.slice(index), state, operator), flow: 'continue' }
  }

  if (command === 'usemesh') {
    return { nextIndex: index + useMeshCommandOf(tokens.slice(index), state), flow: 'continue' }
  }

  if (command === 'tweak') {
    return { nextIndex: index + tweakCommandOf(tokens.slice(index), state), flow: 'continue' }
  }

  if (command === 'setscale') {
    return { nextIndex: index + setScaleCommandOf(tokens.slice(index), state), flow: 'continue' }
  }

  if (command === 'settransparency') {
    return { nextIndex: index + setTransparencyCommandOf(tokens.slice(index), state), flow: 'continue' }
  }

  if (command === 'objecthide') {
    return { nextIndex: index + objectHideCommandOf(tokens.slice(index), state), flow: 'continue' }
  }

  return { nextIndex: index, flow: 'continue' }
}

/**
 * Executes the commands of one statement.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns What the event does after the statement.
 */
function runTokenSequenceOf(tokens: readonly AslToken[], state: ScriptState): ScriptFlow {
  let index = 0

  while (index < tokens.length) {
    const result = executeCommandOf(tokens, index, state)

    if (result.flow !== 'continue') {
      return result.flow
    }

    if (result.nextIndex === index) {
      return 'continue'
    }

    index = result.nextIndex
  }

  return 'continue'
}

/**
 * Reads the tokens of an inline statement after a control condition.
 *
 * @param tokens The tokens of the control statement.
 * @param count The number of tokens the control command and its operands take.
 *
 * @returns The tokens after the operands, or `undefined` when the statement has no inline statement.
 */
function tokensAfterOf(tokens: readonly AslToken[], count: number): readonly AslToken[] | undefined {
  if (tokens.length <= count) {
    return undefined
  }

  return tokens.slice(count)
}

/**
 * Reads the control condition of an `IF`, `RANDOM`, `IFVISIBLE` or `IFEXISTINTERNAL` statement.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The condition and the inline statement after it, or `undefined` when the statement has too few operands.
 */
function controlOf(tokens: readonly AslToken[], state: ScriptState): ScriptControl | undefined {
  const commandToken = tokens[0]

  if (commandToken === undefined) {
    return undefined
  }

  const command = commandNameOf(commandToken.text)

  if (command === 'if') {
    const leftToken = tokens[1]
    const operatorToken = tokens[2]
    const rightToken = tokens[3]

    if (leftToken === undefined || operatorToken === undefined || rightToken === undefined) {
      return undefined
    }

    const left = wordOfToken(state, leftToken)
    const operator = wordOfToken(state, operatorToken)
    const right = wordOfToken(state, rightToken)

    if (left === undefined || operator === undefined || right === undefined) {
      return undefined
    }

    return {
      condition: conditionOf(state, left, operator, right),
      inline: tokensAfterOf(tokens, 4),
    }
  }

  if (command === 'random') {
    const chanceToken = tokens[1]
    const chanceWord = wordOfToken(state, chanceToken)
    let chance = 0

    if (chanceWord !== undefined) {
      chance = numberValueOf(state, chanceWord)
    }

    const clamped = Math.min(100, Math.max(0, chance))
    const roll = state.random() * 100

    return {
      condition: roll <= clamped,
      inline: tokensAfterOf(tokens, 2),
    }
  }

  if (['ifvisible', 'ifexistinternal'].includes(command)) {
    const targetToken = tokens[1]
    const target = wordOfToken(state, targetToken)

    return {
      condition: target === 'self',
      inline: tokensAfterOf(tokens, 2),
    }
  }

  return undefined
}

/**
 * Tells whether a node is an `ELSE` statement.
 *
 * @param node The node to read.
 *
 * @returns True when the node is an `ELSE` statement.
 */
function isElseStatementOf(node: ScriptNode): boolean {
  if (node.kind !== 'statement') {
    return false
  }

  const token = node.tokens[0]

  return token !== undefined && commandNameOf(token.text) === 'else'
}

/**
 * Executes the nodes of an event body.
 *
 * @param nodes The nodes of the event body.
 * @param state The state of the script.
 *
 * @returns What the event does after the nodes.
 */
function runNodesOf(nodes: readonly ScriptNode[], state: ScriptState): ScriptFlow {
  let index = 0

  /**
   * Runs or skips the `ELSE` block after a conditional statement.
   *
   * @param nextIndex The index after the body of the conditional.
   * @param condition Whether the condition of the conditional held.
   *
   * @returns The flow of the `ELSE` block and the index after it.
   */
  function runElseOf(nextIndex: number, condition: boolean): ControlResult {
    const elseNode = nodes[nextIndex]

    if (elseNode?.kind !== 'statement' || !isElseStatementOf(elseNode)) {
      return { flow: 'continue', nextIndex }
    }

    const elseInline = elseNode.tokens.slice(1)

    if (elseInline.length > 0) {
      let flow: ScriptFlow = 'continue'

      if (!condition) {
        flow = runTokenSequenceOf(elseInline, state)
      }

      return { flow, nextIndex: nextIndex + 1 }
    }

    const elseBody = nodes[nextIndex + 1]

    if (elseBody === undefined) {
      return { flow: 'continue', nextIndex: nextIndex + 1 }
    }

    let flow: ScriptFlow = 'continue'

    if (!condition) {
      if (elseBody.kind === 'block') {
        flow = runNodesOf(elseBody.children, state)
      } else {
        flow = runTokenSequenceOf(elseBody.tokens, state)
      }
    }

    return { flow, nextIndex: nextIndex + 2 }
  }

  /**
   * Runs the body of a conditional statement and its `ELSE` block.
   *
   * @param control The condition and the inline statement of the conditional.
   * @param statementIndex Where the conditional statement stands in the nodes.
   *
   * @returns The flow of the body and the index after the statement.
   */
  function runConditionalOf(control: ScriptControl, statementIndex: number): ControlResult {
    let flow: ScriptFlow = 'continue'
    let nextIndex = statementIndex + 1

    if (control.inline === undefined) {
      const body = nodes[nextIndex]

      if (body !== undefined) {
        if (control.condition) {
          if (body.kind === 'block') {
            flow = runNodesOf(body.children, state)
          } else {
            flow = runTokenSequenceOf(body.tokens, state)
          }
        }

        nextIndex = nextIndex + 1
      }
    } else if (control.condition) {
      flow = runTokenSequenceOf(control.inline, state)
    }

    if (flow !== 'continue') {
      return { flow, nextIndex }
    }

    return runElseOf(nextIndex, control.condition)
  }

  while (index < nodes.length) {
    const node = nodes[index]

    if (node === undefined) {
      index = index + 1
      continue
    }

    if (node.kind === 'block') {
      const flow = runNodesOf(node.children, state)

      if (flow !== 'continue') {
        return flow
      }

      index = index + 1
      continue
    }

    const { tokens } = node

    const first = tokens[0]
    let command = ''

    if (first !== undefined) {
      command = commandNameOf(first.text)
    }

    if (['if', 'random', 'ifvisible', 'ifexistinternal'].includes(command)) {
      const control = controlOf(tokens, state)

      if (control === undefined) {
        index = index + 1
        continue
      }

      const result = runConditionalOf(control, index)

      if (result.flow !== 'continue') {
        return result.flow
      }

      index = result.nextIndex
      continue
    }

    if (command === 'else') {
      index = index + 1

      if (nodes[index] !== undefined) {
        index = index + 1
      }

      continue
    }

    const flow = runTokenSequenceOf(tokens, state)

    if (flow !== 'continue') {
      return flow
    }

    index = index + 1
  }

  return 'continue'
}

/**
 * Executes one event of a script.
 *
 * @param events The event bodies of the script.
 * @param event The name of the event.
 * @param state The state of the script.
 *
 * @returns The result of the event.
 */
function runEventOf(events: ScriptEvents, event: string, state: ScriptState): EventResult {
  const nodes = events.get(event)

  if (nodes === undefined) {
    return 'accept'
  }

  const flow = runNodesOf(nodes, state)

  if (flow === 'continue') {
    return 'accept'
  }

  return flow
}

/**
 * Runs the first-load events of the two scripts in the order of the engine.
 *
 * @param events The event bodies of the main and the instance script.
 * @param state The state of the script.
 */
function runEventsOf(events: EntityScriptEvents, state: ScriptState): void {
  const { main, instance } = events
  let result: EventResult = 'accept'

  if (instance !== undefined) {
    result = runEventOf(instance, 'load', state)
  }

  if (main !== undefined && result !== 'refuse') {
    runEventOf(main, 'load', state)
  }

  if (main !== undefined) {
    runEventOf(main, 'init', state)
  }

  if (instance !== undefined) {
    runEventOf(instance, 'init', state)
  }

  if (main !== undefined) {
    runEventOf(main, 'initend', state)
  }

  if (instance !== undefined) {
    runEventOf(instance, 'initend', state)
  }

  let readyResult: EventResult = 'accept'

  if (instance !== undefined) {
    readyResult = runEventOf(instance, 'game_ready', state)
  }

  if (main !== undefined && readyResult !== 'refuse') {
    runEventOf(main, 'game_ready', state)
  }
}

/**
 * Reads the appearance after the first-load events run.
 *
 * @param entity The interactive object of the DLF.
 * @param events The event bodies of the main and the instance script.
 *
 * @returns The model, the texture swaps, the scale, the opacity and the hidden state of the entity.
 */
function appearanceOfEventsOf(entity: AppearanceEntity, events: EntityScriptEvents): EntityAppearance {
  const state: ScriptState = {
    entity,
    variables: new Map(),
    random: createRandomOf(entity),
    modelPath: baseModelPathOf(entity),
    usemeshPath: undefined,
    partialTweaks: [],
    textureReplacements: new Map(),
    scale: 1,
    opacity: 1,
    hidden: false,
  }

  runEventsOf(events, state)

  return {
    modelPath: state.modelPath,
    partialTweaks: state.partialTweaks,
    textureReplacements: state.textureReplacements,
    scale: state.scale,
    opacity: state.opacity,
    hidden: state.hidden,
  }
}

/**
 * Reads the event bodies of a script text.
 *
 * @param text The ASL source to split into events.
 *
 * @returns The event bodies, or `undefined` when the source has no script.
 */
function eventBodiesOfScriptOf(text: string | undefined): ScriptEvents | undefined {
  if (text === undefined) {
    return undefined
  }

  return scriptEventsOf(text)
}

/**
 * Reads the appearance of an entity from the text of its scripts.
 *
 * @remarks
 * The events run in the order of the engine: the `ON LOAD` goes to the instance script first and to the main script
 * after it, while `ON INIT` and `ON INITEND` go to the main script first and to the instance script after it
 * (`SendIOScriptEvent` and `SendInitScriptEvent` in `Script.cpp`). The `ON GAME_READY` runs after the init events,
 * through the same instance-then-main path as `ON LOAD`.
 *
 * The interpreter reads the top-level statements and the brace blocks of those events, and it handles the variable
 * assignments, the arithmetic, the comparisons and the `IF`/`ELSE`/`RANDOM` control flow the engine uses for the
 * type branches of the NPCs. The commands that draw the appearance (`USE_MESH`, `TWEAK`, `SETSCALE`,
 * `OBJECT_HIDE`, `SETTRANSPARENCY`) are applied in the order of the script.
 *
 * @param entity The interactive object of the DLF.
 * @param scripts The text of the main and the instance scripts, when the source has them.
 *
 * @returns The model, the texture swaps, the scale, the opacity and the hidden state the first load leaves.
 */
export function appearanceOfScriptsOf(entity: AppearanceEntity, scripts: EntityScriptTexts): EntityAppearance {
  const main = eventBodiesOfScriptOf(scripts.main)
  const instance = eventBodiesOfScriptOf(scripts.instance)

  return appearanceOfEventsOf(entity, { main, instance })
}

/**
 * Reads the text of one script: the edit of the author first, then the zip of the level, then the data directory.
 *
 * @param path The path of the script inside the data directory.
 * @param source The fetch, the zip and the fingerprint of the level to read the script with.
 *
 * @returns The text of the script, or `undefined` when no source has it.
 */
export async function scriptTextOf(path: string, source: EntityScriptSource): Promise<string | undefined> {
  const { fetchImpl, zipFiles, levelFingerprint } = source

  try {
    if (levelFingerprint !== undefined) {
      const edit = scriptEditStore.readOf(scriptEditKeyOf(levelFingerprint, path))

      if (edit !== undefined) {
        return normalizeScriptTextOf(edit.text)
      }
    }

    if (zipFiles !== undefined) {
      const fromZip = await zipFiles.readByPath(path)

      if (fromZip !== undefined) {
        return normalizeScriptTextOf(new TextDecoder('iso-8859-15').decode(fromZip))
      }
    }

    const bytes = await readDataFile(path, fetchImpl)

    if (bytes === undefined) {
      return undefined
    }

    return normalizeScriptTextOf(new TextDecoder('iso-8859-15').decode(bytes))
  } catch {
    return undefined
  }
}

/**
 * Reads the event bodies of a script at a path.
 *
 * @param path The path of the script inside the data directory.
 * @param source The fetch, the zip and the fingerprint of the level to read the script with.
 *
 * @returns The event bodies of the script, or `undefined` when no source has it.
 */
async function scriptEventsOfPathOf(path: string, source: EntityScriptSource): Promise<ScriptEvents | undefined> {
  const text = await scriptTextOf(path, source)

  if (text === undefined) {
    return undefined
  }

  return scriptEventsOf(text)
}

/**
 * Reads the event bodies of a script at a path through the cache of the level.
 *
 * @param path The path of the script inside the data directory.
 * @param source The fetch, the zip and the fingerprint of the level to read the script with.
 * @param cache The reads of the scripts of the level.
 *
 * @returns The event bodies of the script, or `undefined` when no source has it.
 */
async function cachedScriptEventsOf(
  path: string,
  source: EntityScriptSource,
  cache: Map<string, Promise<ScriptEvents | undefined>> | undefined,
): Promise<ScriptEvents | undefined> {
  if (cache === undefined) {
    return await scriptEventsOfPathOf(path, source)
  }

  const cached = cache.get(path)

  if (cached !== undefined) {
    return await cached
  }

  const read = scriptEventsOfPathOf(path, source)

  cache.set(path, read)

  return await read
}

/**
 * Reads the appearance of an entity from its scripts and the edits of the author.
 *
 * @param entity The interactive object of the DLF.
 * @param source The fetch, the zip and the fingerprint of the level to read the scripts with.
 * @param cache The event bodies of the scripts of the level, so a main script shared by many entities is read once.
 *
 * @returns The model, the texture swaps, the scale, the opacity and the hidden state the first load leaves.
 */
export async function appearanceOfEntity(
  entity: ArxInteractiveObject,
  source: EntityScriptSource,
  cache?: Map<string, Promise<ScriptEvents | undefined>>,
): Promise<EntityAppearance> {
  const paths = entityScriptPathsOf(entity)
  const [main, instance] = await Promise.all([
    cachedScriptEventsOf(paths.main, source, cache),
    cachedScriptEventsOf(paths.instance, source, cache),
  ])

  return appearanceOfEventsOf(entity, { main, instance })
}
