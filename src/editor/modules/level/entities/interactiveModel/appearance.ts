import seedrandom from 'seedrandom'
import { ASL_COMMANDS } from '../../../asl/commands.ts'
import { normalizeScriptTextOf, scriptEditKeyOf, scriptEditStore } from '../../../asl/scriptEdits.ts'
import type { AslToken } from '../../../asl/tokens.ts'
import { readDataFile } from '../../source/dataDir.ts'
import type { ZipFiles } from '../../source/zipFiles.ts'
import { asciiLowerCaseOf, typeFlagsOfFacts, type AppearanceWorld } from './appearanceWorld.ts'
import {
  entityIdOf,
  existsEntityInternalOf,
  isVisibleEntityOf,
  normalizedTargetOf,
  senderTextOf,
  type AppearanceEntity,
} from './appearanceLookup.ts'
import {
  booleanOf,
  conditionOf,
  numberValueOf,
  setGroupCommandOf,
  setObjectTypeCommandOf,
  setTargetCommandOf,
  stringValueOf,
  wordOfToken,
  type AppearanceScriptState,
} from './appearanceScriptValues.ts'
import type { BodyPart, PartialTweak } from './meshTweak.ts'
import { baseModelPathOf, entityScriptPathsOf, modelPathOfUseMeshOf } from './paths.ts'
import { commandNameOf, type ScriptProgram, scriptProgramOf } from './scriptProgram.ts'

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
 * The halo of an entity, as the `HALO` command leaves it for the first load.
 */
export type EntityHalo = {
  /**
   * Whether the halo is on.
   */
  readonly active: boolean
  /**
   * Whether the halo uses the negative blend of the game.
   */
  readonly negative: boolean
  /**
   * The colour of the halo, in the game's 0 to 1 channels.
   */
  readonly color: { readonly r: number; readonly g: number; readonly b: number }
  /**
   * The radius of the halo, in the units of the game.
   */
  readonly radius: number
}

/**
 * A reason the first-load appearance of a script could not be fully read.
 */
export type EntityAppearanceIssue =
  | {
      /**
       * The main script of the model has no file in the source.
       */
      readonly kind: 'missing-script'
      /**
       * Which script of the entity the issue belongs to.
       */
      readonly script: 'main' | 'instance'
    }
  | {
      /**
       * The script ran a command the engine does not know.
       */
      readonly kind: 'unknown-command'
      /**
       * Which script of the entity the issue belongs to.
       */
      readonly script: 'main' | 'instance'
      /**
       * The event the command ran in.
       */
      readonly event: string
      /**
       * The command as the script wrote it, without underscores and in lower case.
       */
      readonly command: string
    }
  | {
      /**
       * The interpreter stopped the event on an error: a missing label, an empty return stack or a limit.
       */
      readonly kind: 'script-error'
      /**
       * Which script of the entity the issue belongs to.
       */
      readonly script: 'main' | 'instance'
      /**
       * The event the error stopped.
       */
      readonly event: string
    }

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
  /**
   * The halo the `HALO` command leaves.
   */
  readonly halo: EntityHalo
  /**
   * Whether the entity keeps its blob shadow: `SETSHADOW OFF` turns it off.
   */
  readonly shadow: boolean
  /**
   * The scripts and commands of the first load that could not be fully interpreted.
   */
  readonly issues: readonly EntityAppearanceIssue[]
}

/**
 * The programs of an entity's scripts.
 */
type EntityScriptPrograms = {
  /**
   * The program of the main (class) script.
   */
  readonly main?: ScriptProgram
  /**
   * The program of the instance script.
   */
  readonly instance?: ScriptProgram
}

/**
 * The result of a script event, as far as the next script and the appearance care.
 */
type EventResult = 'accept' | 'error' | 'refuse'

/**
 * What the execution of a statement does after the current command.
 */
type ScriptFlow =
  | {
      /**
       * The statement ended, and the event continues at the next instruction.
       */
      readonly kind: 'continue'
    }
  | {
      /**
       * The event ended with `ACCEPT`.
       */
      readonly kind: 'accept'
    }
  | {
      /**
       * The event ended with `REFUSE`.
       */
      readonly kind: 'refuse'
    }
  | {
      /**
       * The event stopped on a script error.
       */
      readonly kind: 'error'
    }
  | {
      /**
       * A `RETURN` asks the interpreter to go back to the caller of a `GOSUB`.
       */
      readonly kind: 'return'
    }
  | {
      /**
       * A `GOTO` or a `GOSUB` asks the interpreter to jump to a label.
       */
      readonly kind: 'jump'
      /**
       * The lower case name of the target label.
       */
      readonly target: string
      /**
       * Whether the jump is a `GOSUB` that has to remember its return position.
       */
      readonly gosub: boolean
      /**
       * The token index the `GOSUB` returns to, for the rest of the statement line.
       */
      readonly returnTokenIndex: number
    }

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
 * A return position of a `GOSUB`.
 */
type ReturnSite = {
  /**
   * The statement instruction that holds the `GOSUB`.
   */
  readonly instruction: number
  /**
   * The token index of the rest of the line after the target of the `GOSUB`.
   */
  readonly tokenIndex: number
}

/**
 * The state of the appearance while the scripts of an entity run.
 */
type ScriptState = AppearanceScriptState & {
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
   * The model state of the first geometric `TWEAK`, when one ran.
   *
   * @remarks
   * The engine keeps the object it had before the first geometric tweak as `tweaky` and restores it on `TWEAK REMOVE`.
   * The `USE_MESH` path is not part of this snapshot: the engine keeps `usemesh` separately, so a `TWEAK REMOVE` after
   * a later `USE_MESH` restores the old object but leaves the new path of the tweak folder.
   */
  tweaky: AppearanceMeshSnapshot | undefined
  /**
   * The opacity of the entity; one is fully opaque, zero is fully transparent.
   */
  opacity: number
  /**
   * Whether `OBJECT_HIDE` hides the entity.
   */
  hidden: boolean
  /**
   * The halo the `HALO` command leaves.
   */
  halo: EntityHalo
  /**
   * Whether the entity keeps its blob shadow.
   */
  shadow: boolean
  /**
   * The issues the first-load scripts leave.
   */
  readonly issues: EntityAppearanceIssue[]
  /**
   * The script the interpreter runs now.
   */
  currentScript: 'main' | 'instance'
  /**
   * The event the interpreter runs now.
   */
  currentEvent: string
}

/**
 * The model state a `TWEAK REMOVE` restores.
 */
type AppearanceMeshSnapshot = {
  /**
   * The full model path.
   */
  readonly modelPath: string
  /**
   * The partial tweak commands.
   */
  readonly partialTweaks: readonly PartialTweak[]
  /**
   * The texture swaps.
   */
  readonly textureReplacements: ReadonlyMap<string, string>
}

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
 * The pattern of a texture extension.
 */
const TEXTURE_EXTENSION_END = /\.(?:jpe?g|bmp|png|tga)$/iu

/**
 * The pattern of a model extension.
 */
const MODEL_EXTENSION_END = /\.(?:teo|ftl)$/iu

/**
 * The highest number of instructions one event may run.
 *
 * @remarks
 * The engine has no such limit, but a script with a cycle would hold the browser forever. The limit is far above the
 * longest first-load script, so it only cuts a broken script or a cycle.
 */
const MAX_STEPS_PER_EVENT = 100_000

/**
 * The deepest chain of `GOSUB` calls one event may have.
 */
const MAX_GOSUB_DEPTH = 256

/**
 * The commands the engine knows, in the canonical form of the interpreter.
 */
const ENGINE_COMMAND_SET = new Set(ASL_COMMANDS)

/**
 * Tells whether the engine knows a command.
 *
 * @param command The normalized command name.
 *
 * @returns True for a command of the engine, including the timers it builds from the word.
 */
function isEngineCommandOf(command: string): boolean {
  return ENGINE_COMMAND_SET.has(command) || command.startsWith('timer')
}

/**
 * Records a first-load appearance issue once.
 *
 * @param state The state of the script.
 * @param issue The issue to record.
 */
function recordIssueOf(state: ScriptState, issue: EntityAppearanceIssue): void {
  const duplicate = state.issues.some((existing) => {
    if (existing.kind !== issue.kind || existing.script !== issue.script) {
      return false
    }

    if (existing.kind === 'missing-script' || issue.kind === 'missing-script') {
      return true
    }

    if (existing.kind === 'unknown-command' && issue.kind === 'unknown-command') {
      return existing.command === issue.command && existing.event === issue.event
    }

    if (existing.kind === 'script-error' && issue.kind === 'script-error') {
      return existing.event === issue.event
    }

    return false
  })

  if (!duplicate) {
    state.issues.push(issue)
  }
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
 * Copies the current model state for `TWEAK REMOVE`.
 *
 * @param state The state of the script.
 *
 * @returns The snapshot of the current model.
 */
function currentMeshSnapshotOf(state: ScriptState): AppearanceMeshSnapshot {
  return {
    modelPath: state.modelPath,
    partialTweaks: [...state.partialTweaks],
    textureReplacements: new Map(state.textureReplacements),
  }
}

/**
 * Takes the backup of the first geometric `TWEAK`.
 *
 * @param state The state of the script.
 */
function ensureTweakyOf(state: ScriptState): void {
  const existing = state.tweaky

  if (existing !== undefined) {
    return
  }

  state.tweaky = currentMeshSnapshotOf(state)
}

/**
 * Restores the model state saved by `ensureTweakyOf`.
 *
 * @remarks
 * The `USE_MESH` path stays the one of the current state: the engine keeps `usemesh` outside `tweaky`, so a restore after
 * a later `USE_MESH` leaves the new tweak folder in place.
 *
 * @param state The state of the script.
 * @param snapshot The snapshot to restore.
 */
function restoreMeshSnapshotOf(state: ScriptState, snapshot: AppearanceMeshSnapshot): void {
  state.modelPath = snapshot.modelPath
  state.partialTweaks.length = 0
  state.partialTweaks.push(...snapshot.partialTweaks)
  state.textureReplacements.clear()

  for (const [oldName, newName] of snapshot.textureReplacements) {
    state.textureReplacements.set(oldName, newName)
  }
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
    // EERIE_MESH_TWEAK_Do checks the file of the path before its REMOVE branch, and the empty path of REMOVE misses
    // that check in ArxLibertatis 1.2.1. The ticket asks for the restore of the backup, so the editor restores it here.
    if (state.tweaky !== undefined) {
      const snapshot = state.tweaky

      state.tweaky = undefined
      restoreMeshSnapshotOf(state, snapshot)
    }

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

    ensureTweakyOf(state)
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

  ensureTweakyOf(state)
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
 * Reads one numeric argument of a command, the way the engine reads an empty one as zero.
 *
 * @param tokens The tokens of the statement.
 * @param index The place of the argument in the statement.
 * @param state The state of the script.
 *
 * @returns The number, or zero when the token is missing or not a word.
 */
function numericArgumentOf(tokens: readonly AslToken[], index: number, state: ScriptState): number {
  const token = tokens[index]

  if (token === undefined) {
    return 0
  }

  const word = wordOfToken(state, token)

  if (word === undefined) {
    return 0
  }

  return numberValueOf(state, word)
}

/**
 * Applies a `HALO` command.
 *
 * @remarks
 * The engine reads the flags as one word after the command (`-o`, `-f`, `-n`, `-c r g b`, `-s radius`), in the order
 * the flags are checked: colour, then radius. A flag word the engine does not accept leaves the command without effect.
 * The four flags of the look are the active switch, the negative blend, the colour and the radius; the `-n` flag not
 * being there clears the negative state, the way the engine clears it.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The index after the command.
 */
function haloCommandOf(tokens: readonly AslToken[], state: ScriptState): number {
  const flagToken = tokens[1]

  if (flagToken?.kind !== 'flag') {
    return 1
  }

  const flags = flagToken.text.slice(1).toLowerCase()
  const expected = 'ofnlcs'

  if (
    [...flags].some((flag) => {
      return !expected.includes(flag)
    })
  ) {
    return 1
  }

  let index = 2

  state.halo = {
    active: flags.includes('o') && !flags.includes('f'),
    negative: flags.includes('n'),
    color: { ...state.halo.color },
    radius: state.halo.radius,
  }

  if (flags.includes('c')) {
    const red = numericArgumentOf(tokens, index, state)
    const green = numericArgumentOf(tokens, index + 1, state)
    const blue = numericArgumentOf(tokens, index + 2, state)

    state.halo = {
      active: state.halo.active,
      negative: state.halo.negative,
      color: { r: red, g: green, b: blue },
      radius: state.halo.radius,
    }

    index = index + 3
  }

  if (flags.includes('s')) {
    const radius = numericArgumentOf(tokens, index, state)
    const { halo } = state

    state.halo = { active: halo.active, negative: halo.negative, color: halo.color, radius }

    index = index + 1
  }

  return index
}

/**
 * Applies a `SETSHADOW` command.
 *
 * @remarks
 * `SETSHADOW OFF` sets the `IO_NOSHADOW` flag of the engine and turns the blob shadow of the entity off; `ON` clears
 * it. The game checks the flag itself before drawing the shadow.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 *
 * @returns The index after the command.
 */
function setShadowCommandOf(tokens: readonly AslToken[], state: ScriptState): number {
  const valueToken = tokens[1]

  if (valueToken === undefined) {
    return tokens.length
  }

  const value = wordOfToken(state, valueToken)

  if (value === undefined) {
    return tokens.length
  }

  state.shadow = booleanOf(value)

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

  return target === entityIdOf(state.entity)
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
 * The commands that read and write the script state of the current entity.
 */
type LiveStateCommand = (tokens: readonly AslToken[], state: ScriptState) => number

/**
 * Finds the handler of a command that changes the script state of the current entity.
 *
 * @param command The normalized name of the command.
 *
 * @returns The handler of the command, or `undefined` when the command is not one of them.
 */
function liveStateCommandOf(command: string): LiveStateCommand | undefined {
  switch (command) {
    case 'setgroup': {
      return setGroupCommandOf
    }

    case 'setobjecttype': {
      return setObjectTypeCommandOf
    }

    case 'settarget': {
      return setTargetCommandOf
    }

    default: {
      return undefined
    }
  }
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
    return { nextIndex: index, flow: { kind: 'continue' } }
  }

  const command = commandNameOf(token.text)

  if (command === 'accept') {
    return { nextIndex: index + 1, flow: { kind: 'accept' } }
  }

  if (command === 'refuse') {
    return { nextIndex: index + 1, flow: { kind: 'refuse' } }
  }

  if (command === 'return') {
    return { nextIndex: index + 1, flow: { kind: 'return' } }
  }

  if (command === 'goto' || command === 'gosub') {
    const target = wordOfToken(state, tokens[index + 1])

    if (target === undefined || target === '') {
      return { nextIndex: tokens.length, flow: { kind: 'error' } }
    }

    return {
      nextIndex: tokens.length,
      flow: {
        kind: 'jump',
        target,
        gosub: command === 'gosub',
        returnTokenIndex: index + 2,
      },
    }
  }

  if (command === 'set') {
    return { nextIndex: index + setCommandOf(tokens.slice(index), state), flow: { kind: 'continue' } }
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

    return {
      nextIndex: index + arithmeticCommandOf(tokens.slice(index), state, operator),
      flow: { kind: 'continue' },
    }
  }

  if (command === 'usemesh') {
    return { nextIndex: index + useMeshCommandOf(tokens.slice(index), state), flow: { kind: 'continue' } }
  }

  if (command === 'tweak') {
    return { nextIndex: index + tweakCommandOf(tokens.slice(index), state), flow: { kind: 'continue' } }
  }

  if (command === 'setscale') {
    return { nextIndex: index + setScaleCommandOf(tokens.slice(index), state), flow: { kind: 'continue' } }
  }

  if (command === 'settransparency') {
    return { nextIndex: index + setTransparencyCommandOf(tokens.slice(index), state), flow: { kind: 'continue' } }
  }

  if (command === 'halo') {
    return { nextIndex: index + haloCommandOf(tokens.slice(index), state), flow: { kind: 'continue' } }
  }

  if (command === 'setshadow') {
    return { nextIndex: index + setShadowCommandOf(tokens.slice(index), state), flow: { kind: 'continue' } }
  }

  const liveCommand = liveStateCommandOf(command)

  if (liveCommand !== undefined) {
    return { nextIndex: index + liveCommand(tokens.slice(index), state), flow: { kind: 'continue' } }
  }

  if (command === 'objecthide') {
    return { nextIndex: index + objectHideCommandOf(tokens.slice(index), state), flow: { kind: 'continue' } }
  }

  if (!isEngineCommandOf(command)) {
    recordIssueOf(state, {
      kind: 'unknown-command',
      script: state.currentScript,
      event: state.currentEvent,
      command,
    })
  }

  return { nextIndex: index, flow: { kind: 'continue' } }
}

/**
 * Executes the commands of one statement.
 *
 * @param tokens The tokens of the statement.
 * @param state The state of the script.
 * @param startIndex The token index to start at, after a `GOSUB` returns into the statement.
 *
 * @returns What the event does after the statement.
 */
function runTokenSequenceOf(tokens: readonly AslToken[], state: ScriptState, startIndex = 0): ScriptFlow {
  let index = startIndex

  while (index < tokens.length) {
    const result = executeCommandOf(tokens, index, state)

    if (result.flow.kind !== 'continue') {
      return result.flow
    }

    if (result.nextIndex === index) {
      return { kind: 'continue' }
    }

    index = result.nextIndex
  }

  return { kind: 'continue' }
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

  if (command === 'ifvisible' || command === 'ifexistinternal') {
    const target = wordOfToken(state, tokens[1])
    let condition = false

    if (target !== undefined) {
      if (command === 'ifvisible') {
        condition = isVisibleEntityOf(state, target)
      } else {
        condition = existsEntityInternalOf(state, target)
      }
    }

    return {
      condition,
      inline: tokensAfterOf(tokens, 2),
    }
  }

  return undefined
}

/**
 * Reads the next instruction of a conditional command.
 *
 * @param tokens The tokens of the conditional, including its inline statement.
 * @param falseTarget The instruction of the false branch.
 * @param state The state of the script.
 * @param currentIndex The instruction of the conditional.
 *
 * @returns The instruction to execute next.
 */
function nextIndexAfterConditionalOf(
  tokens: readonly AslToken[],
  falseTarget: number,
  state: ScriptState,
  currentIndex: number,
): number {
  const control = controlOf(tokens, state)

  // the current interpreter skipped a conditional it could not read and went on with the body
  if (control === undefined || control.condition) {
    return currentIndex + 1
  }

  return falseTarget
}

/**
 * Runs one event of a script program.
 *
 * @remarks
 * The interpreter follows the engine's position through the program, not through an event tree: a jump may land in
 * another block, another event, or the top level. After any jump the closing brace of the event no longer ends the
 * event (the engine sets its bracket counter to a sentinel); the program ends the event only at `ACCEPT`, `REFUSE`, an
 * error, the end of the script, or, while no jump happened, at the end of the event body.
 *
 * @param program The flat program of the script.
 * @param event The name of the event to run.
 * @param state The state of the script.
 *
 * @returns The result of the event.
 */
function runEventOf(program: ScriptProgram, event: string, state: ScriptState): EventResult {
  const range = program.events.get(event)

  if (range === undefined) {
    return 'accept'
  }

  const calls: ReturnSite[] = []
  let instructionIndex = range.start
  let pendingTokenIndex = 0
  let jumped = false
  let steps = 0

  for (;;) {
    if (!jumped && instructionIndex >= range.end) {
      return 'accept'
    }

    if (instructionIndex >= program.instructions.length) {
      return 'accept'
    }

    if (steps >= MAX_STEPS_PER_EVENT) {
      return 'error'
    }

    steps = steps + 1

    const instruction = program.instructions[instructionIndex]

    if (instruction === undefined) {
      return 'accept'
    }

    if (instruction.kind === 'conditional') {
      instructionIndex = nextIndexAfterConditionalOf(
        instruction.tokens,
        instruction.falseTarget,
        state,
        instructionIndex,
      )
      continue
    }

    if (instruction.kind === 'else') {
      instructionIndex = instruction.skipTarget
      continue
    }

    const startIndex = pendingTokenIndex

    pendingTokenIndex = 0

    const flow = runTokenSequenceOf(instruction.tokens, state, startIndex)

    if (flow.kind === 'accept') {
      return 'accept'
    }

    if (flow.kind === 'refuse') {
      return 'refuse'
    }

    if (flow.kind === 'error') {
      return 'error'
    }

    if (flow.kind === 'jump') {
      const target = program.labels.get(flow.target)

      if (target === undefined) {
        return 'error'
      }

      if (flow.gosub) {
        if (calls.length >= MAX_GOSUB_DEPTH) {
          return 'error'
        }

        calls.push({ instruction: instructionIndex, tokenIndex: flow.returnTokenIndex })
      }

      jumped = true
      instructionIndex = target
      continue
    }

    if (flow.kind === 'return') {
      const site = calls.pop()

      if (site === undefined) {
        return 'error'
      }

      jumped = true
      instructionIndex = site.instruction
      pendingTokenIndex = site.tokenIndex
      continue
    }

    instructionIndex = instructionIndex + 1
  }
}

/**
 * Runs one event and records the error it stops on.
 *
 * @param program The flat program of the script.
 * @param event The name of the event to run.
 * @param state The state of the script.
 * @param script Which script of the entity the event belongs to.
 *
 * @returns The result of the event.
 */
function runEventWithIssuesOf(
  program: ScriptProgram,
  event: string,
  state: ScriptState,
  script: 'main' | 'instance',
): EventResult {
  state.currentScript = script
  state.currentEvent = event

  const result = runEventOf(program, event, state)

  if (result === 'error') {
    recordIssueOf(state, { kind: 'script-error', script, event })
  }

  return result
}

/**
 * Runs the first-load events of the two scripts in the order of the engine.
 *
 * @param programs The programs of the main and the instance script.
 * @param state The state of the script.
 */
function runEventsOf(programs: EntityScriptPrograms, state: ScriptState): void {
  const { main, instance } = programs
  let result: EventResult = 'accept'

  if (instance !== undefined) {
    result = runEventWithIssuesOf(instance, 'load', state, 'instance')
  }

  if (main !== undefined && result !== 'refuse') {
    runEventWithIssuesOf(main, 'load', state, 'main')
  }

  if (main !== undefined) {
    runEventWithIssuesOf(main, 'init', state, 'main')
  }

  if (instance !== undefined) {
    runEventWithIssuesOf(instance, 'init', state, 'instance')
  }

  if (main !== undefined) {
    runEventWithIssuesOf(main, 'initend', state, 'main')
  }

  if (instance !== undefined) {
    runEventWithIssuesOf(instance, 'initend', state, 'instance')
  }

  let readyResult: EventResult = 'accept'

  if (instance !== undefined) {
    readyResult = runEventWithIssuesOf(instance, 'game_ready', state, 'instance')
  }

  if (main !== undefined && readyResult !== 'refuse') {
    runEventWithIssuesOf(main, 'game_ready', state, 'main')
  }
}

/**
 * Reads the appearance after the first-load events run.
 *
 * @param entity The interactive object of the DLF.
 * @param programs The programs of the main and the instance script.
 * @param world The other entities, the sender and the parameters of the events, when the caller has them.
 * @param initialIssues The issues the read of the scripts already found.
 *
 * @returns The model, the texture swaps, the scale, the opacity and the hidden state of the entity.
 */
function appearanceOfProgramsOf(
  entity: AppearanceEntity,
  programs: EntityScriptPrograms,
  world?: AppearanceWorld,
  initialIssues: readonly EntityAppearanceIssue[] = [],
): EntityAppearance {
  const currentId = entityIdOf(entity)
  const self = world?.self ?? world?.entityOf?.(currentId)
  const state: ScriptState = {
    entity,
    world,
    variables: new Map(),
    random: createRandomOf(entity),
    groups: new Set(
      (self?.groups ?? []).map((group) => {
        return asciiLowerCaseOf(group)
      }),
    ),
    typeFlags: typeFlagsOfFacts(self),
    target: normalizedTargetOf(self?.target, currentId),
    sender: senderTextOf(world?.sender),
    parameters: world?.parameters ?? [],
    modelPath: baseModelPathOf(entity),
    usemeshPath: undefined,
    tweaky: undefined,
    partialTweaks: [],
    textureReplacements: new Map(),
    scale: 1,
    opacity: 1,
    hidden: false,
    halo: {
      active: false,
      negative: false,
      color: { r: 0.2, g: 0.5, b: 1 },
      radius: 45,
    },
    shadow: true,
    issues: [...initialIssues],
    currentScript: 'main',
    currentEvent: 'load',
  }

  runEventsOf(programs, state)

  return {
    modelPath: state.modelPath,
    partialTweaks: state.partialTweaks,
    textureReplacements: state.textureReplacements,
    scale: state.scale,
    opacity: state.opacity,
    hidden: state.hidden,
    halo: state.halo,
    shadow: state.shadow,
    issues: state.issues,
  }
}

/**
 * Reads a script text as a flat program.
 *
 * @param text The ASL source to read.
 *
 * @returns The program, or `undefined` when the source has no script.
 */
function programOfScriptOf(text: string | undefined): ScriptProgram | undefined {
  if (text === undefined) {
    return undefined
  }

  return scriptProgramOf(text)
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
 * The interpreter reads the whole script as one flat program: the top-level statements, the events, the labels and
 * the brace blocks, and it follows the position through them the way the engine does. It handles the variable
 * assignments, the arithmetic, the comparisons, the `IF`/`ELSE`/`RANDOM` control flow and the `GOTO`/`GOSUB`/`RETURN`
 * jumps the engine uses for the type branches and the subroutines of the NPCs. The commands that draw the appearance
 * (`USE_MESH`, `TWEAK`, `SETSCALE`, `OBJECT_HIDE`, `SETTRANSPARENCY`) are applied in the order of the script.
 *
 * @param entity The interactive object of the DLF.
 * @param scripts The text of the main and the instance scripts, when the source has them.
 * @param world The other entities, the sender and the parameters of the events, when the caller has them.
 *
 * @returns The model, the texture swaps, the scale, the opacity and the hidden state the first load leaves.
 */
export function appearanceOfScriptsOf(
  entity: AppearanceEntity,
  scripts: EntityScriptTexts,
  world?: AppearanceWorld,
): EntityAppearance {
  const main = programOfScriptOf(scripts.main)
  const instance = programOfScriptOf(scripts.instance)

  return appearanceOfProgramsOf(entity, { main, instance }, world)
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
 * Reads a script at a path as a flat program.
 *
 * @param path The path of the script inside the data directory.
 * @param source The fetch, the zip and the fingerprint of the level to read the script with.
 *
 * @returns The program of the script, or `undefined` when no source has it.
 */
async function scriptProgramOfPathOf(path: string, source: EntityScriptSource): Promise<ScriptProgram | undefined> {
  const text = await scriptTextOf(path, source)

  if (text === undefined) {
    return undefined
  }

  return scriptProgramOf(text)
}

/**
 * Reads a script at a path as a flat program through the cache of the level.
 *
 * @param path The path of the script inside the data directory.
 * @param source The fetch, the zip and the fingerprint of the level to read the script with.
 * @param cache The reads of the scripts of the level.
 *
 * @returns The program of the script, or `undefined` when no source has it.
 */
async function cachedScriptProgramsOf(
  path: string,
  source: EntityScriptSource,
  cache: Map<string, Promise<ScriptProgram | undefined>> | undefined,
): Promise<ScriptProgram | undefined> {
  if (cache === undefined) {
    return await scriptProgramOfPathOf(path, source)
  }

  const cached = cache.get(path)

  if (cached !== undefined) {
    return await cached
  }

  const read = scriptProgramOfPathOf(path, source)

  cache.set(path, read)

  return await read
}

/**
 * Reads the appearance of an entity from its scripts and the edits of the author.
 *
 * @param entity The interactive object of the DLF.
 * @param source The fetch, the zip and the fingerprint of the level to read the scripts with.
 * @param cache The programs of the scripts of the level, so a main script shared by many entities is read once.
 * @param world The other entities, the sender and the parameters of the events, when the caller has them.
 *
 * @returns The model, the texture swaps, the scale, the opacity and the hidden state the first load leaves.
 */
export async function appearanceOfEntity(
  entity: AppearanceEntity,
  source: EntityScriptSource,
  cache?: Map<string, Promise<ScriptProgram | undefined>>,
  world?: AppearanceWorld,
): Promise<EntityAppearance> {
  const paths = entityScriptPathsOf(entity)
  const [main, instance] = await Promise.all([
    cachedScriptProgramsOf(paths.main, source, cache),
    cachedScriptProgramsOf(paths.instance, source, cache),
  ])
  let issues: EntityAppearanceIssue[] = []

  if (main === undefined) {
    issues = [{ kind: 'missing-script', script: 'main' }]
  }

  return appearanceOfProgramsOf(entity, { main, instance }, world, issues)
}
