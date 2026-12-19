import type { ArxInteractiveObject } from 'arx-convert/types'
import { aslLinesOf, type AslToken, type AslTokenKind } from '../../../asl/tokens.ts'
import { baseModelPathOf, modelPathOfUseMeshOf } from './paths.ts'

/**
 * The assets a script of an entity may apply to it.
 */
export type EntityScriptAssets = {
  /**
   * The paths of the models the entity may show: the model of its name, the models of its `USE_MESH` commands and the
   * models of its `TWEAK` commands, each once.
   */
  readonly models: ReadonlySet<string>
  /**
   * The names of the textures a `TWEAK SKIN` command may apply, each once.
   */
  readonly textureNames: ReadonlySet<string>
  /**
   * The paths of the icons a `TWEAK ICON` command may apply.
   */
  readonly icons: ReadonlySet<string>
  /**
   * The names of the sounds a `PLAY` command may play, each once, without the `.wav` extension.
   *
   * @remarks
   * The engine reads a sound of the `PLAY` command from `sfx/<name>.wav`.
   */
  readonly soundNames: ReadonlySet<string>
  /**
   * The names of the speech a `SPEAK` command may say, each once, without the `.wav` extension.
   *
   * @remarks
   * The engine reads a speech from `speech/<language>/<name>.wav`, with the language the player set. The copy brings
   * every language the source has the file in.
   */
  readonly speechNames: ReadonlySet<string>
}

/**
 * The decoder of the scripts of the game, which are ISO 8859-15.
 */
const decoder = new TextDecoder('iso-8859-15')

/**
 * The subcommands of `TWEAK` that replace a part of the model with another FTL.
 */
const BODY_TWEAKS = new Set(['all', 'head', 'legs', 'lower', 'torso', 'uplo', 'upper'])

/**
 * The kinds of a token that can be a parameter of a command.
 */
const PARAMETER_KINDS = new Set<AslTokenKind>(['string', 'plain', 'number', 'variable', 'interpolation'])

/**
 * The extension the model of a `TWEAK` carries in the data directory.
 */
const TEO_OR_FTL = /\.(?:teo|ftl)$/iu

/**
 * The extension of an icon.
 */
const BMP_END = /\.bmp$/iu

/**
 * The underscores of a command name.
 */
const UNDERSCORES = /_/gu

/**
 * The command name the engine compares: lower case and without underscores.
 *
 * @param text The text of the command or the subcommand.
 *
 * @returns The name the engine reads.
 */
function normalizedOf(text: string): string {
  return text.toLowerCase().replaceAll(UNDERSCORES, '')
}

/**
 * Reads the value of a parameter of a command, when the script writes it literally.
 *
 * @param token The token of the parameter.
 *
 * @returns The value without the quotes, or `undefined` when the script computes it at runtime.
 */
function literalOf(token: AslToken): string | undefined {
  if (token.kind === 'string') {
    let text = token.text.slice(1)

    if (text.endsWith('"')) {
      text = text.slice(0, -1)
    }

    if (text === '' || text.includes('~')) {
      return undefined
    }

    return text
  }

  if (token.kind === 'plain' || token.kind === 'number') {
    if (token.text.trim() === '' || token.text.includes('~')) {
      return undefined
    }

    return token.text
  }

  return undefined
}

/**
 * Reads the name of an audio file a `PLAY` or `SPEAK` command uses.
 *
 * @remarks
 * A `SPEAK` command writes the name of the speech in brackets (`[goblin_wants_to_play_games]`), the way the
 * localisation of the text keys works, while a `PLAY` command writes the name of the sound as a string. The engine
 * sets the `.wav` extension itself, so the name of the file is the value without it.
 *
 * @param token The token of the parameter.
 *
 * @returns The name without the brackets and the extension, or `undefined` when the script computes it at runtime.
 */
function audioNameOf(token: AslToken): string | undefined {
  const value = literalOf(token)

  if (value === undefined) {
    return undefined
  }

  const clean = value.replaceAll('\\', '/')
  let unlocalised = clean

  if (clean.startsWith('[') && clean.endsWith(']')) {
    unlocalised = clean.slice(1, -1)
  }

  const name = unlocalised.replace(/\.wav$/iu, '')

  if (name === '') {
    return undefined
  }

  return name
}

/**
 * The parameter a command reads after a place of its line.
 */
type CommandParameter = {
  /**
   * The token of the parameter.
   */
  readonly token: AslToken
  /**
   * The index of the token in the line.
   */
  readonly index: number
}

/**
 * Reads the next parameter of a command.
 *
 * @remarks
 * The spaces and the flags between the command and its parameter are skipped. A command, a flow word, a punctuation
 * mark or the end of the line means the parameter is not there: the script is malformed at that place, and the reader
 * stops instead of taking the next command as a value.
 *
 * @param tokens The tokens of the line.
 * @param start The index after the command or the previous parameter.
 *
 * @returns The parameter and its index, or `undefined` when there is none.
 */
function nextParameterOf(tokens: readonly AslToken[], start: number): CommandParameter | undefined {
  for (let index = start; index < tokens.length; index = index + 1) {
    const token = tokens[index]

    if (token === undefined || token.kind === 'comment') {
      return undefined
    }

    if (token.kind === 'plain' && token.text.trim() === '') {
      continue
    }

    if (token.kind === 'flag') {
      continue
    }

    if (PARAMETER_KINDS.has(token.kind)) {
      return { index, token }
    }

    return undefined
  }

  return undefined
}

/**
 * Reads the path of a `TWEAK` model inside the folder of a model.
 *
 * @remarks
 * The engine builds the path of a body-part tweak from the current mesh (or the name of the entity) by removing its file
 * name and putting the tweak under `Tweaks/` (`ARX_Script.cpp`). The `.teo` of the script is the `.ftl` of the editor.
 *
 * @param baseFolder The folder of the model the tweak starts from.
 * @param name The name of the tweak in the command.
 *
 * @returns The path of the tweak FTL inside the data directory, in lower case.
 */
function tweakModelPathOf(baseFolder: string, name: string): string {
  const clean = name.replaceAll('\\', '/').replace(TEO_OR_FTL, '')

  return `${baseFolder}/tweaks/${clean}.ftl`.toLowerCase()
}

/**
 * Reads the path of an icon a `TWEAK ICON` command applies.
 *
 * @remarks
 * The icon sits beside the model of the entity's name: the command replaces the extension with `.bmp` and reads the file
 * from the folder of the model (`ARX_INTERACTIVE_TWEAK_Icon` in `ARX_Interactive.cpp`).
 *
 * @param baseFolder The folder of the model of the entity.
 * @param name The name of the icon in the command.
 *
 * @returns The path of the icon inside the data directory, in lower case.
 */
function iconPathOf(baseFolder: string, name: string): string {
  const clean = name.replaceAll('\\', '/').replace(BMP_END, '')

  return `${baseFolder}/${clean}.bmp`.toLowerCase()
}

/**
 * The names a script scan collects.
 */
type ScriptAssetSink = {
  /**
   * The entity the script belongs to.
   */
  readonly entity: Pick<ArxInteractiveObject, 'name'>
  /**
   * The models collected so far.
   */
  readonly models: Set<string>
  /**
   * The names of the body-part tweaks the script uses.
   */
  readonly tweakNames: Set<string>
  /**
   * The names of the textures the `TWEAK SKIN` commands use.
   */
  readonly textureNames: Set<string>
  /**
   * The names of the icons the `TWEAK ICON` commands use.
   */
  readonly iconNames: Set<string>
  /**
   * The names of the sounds the `PLAY` commands use.
   */
  readonly soundNames: Set<string>
  /**
   * The names of the speech the `SPEAK` commands use.
   */
  readonly speechNames: Set<string>
}

/**
 * Reads a command line and collects the names of one command.
 */
type CommandScanner = (line: readonly AslToken[], index: number, sink: ScriptAssetSink) => void

/**
 * Reads the `USE_MESH` command of a line.
 *
 * @param line The tokens of the line.
 * @param index The index of the command token.
 * @param sink The names of the script.
 */
function scanUseMeshCommandOf(line: readonly AslToken[], index: number, sink: ScriptAssetSink): void {
  const parameter = nextParameterOf(line, index + 1)

  if (parameter === undefined) {
    return
  }

  const value = literalOf(parameter.token)

  if (value !== undefined) {
    sink.models.add(modelPathOfUseMeshOf(sink.entity, value))
  }
}

/**
 * Reads the name of an audio command.
 *
 * @param line The tokens of the line.
 * @param index The index of the command token.
 * @param names The set of names the command fills.
 */
function scanAudioCommandOf(line: readonly AslToken[], index: number, names: Set<string>): void {
  const parameter = nextParameterOf(line, index + 1)

  if (parameter === undefined) {
    return
  }

  const value = audioNameOf(parameter.token)

  if (value !== undefined) {
    names.add(value)
  }
}

/**
 * Reads a `PLAY` command.
 *
 * @param line The tokens of the line.
 * @param index The index of the command token.
 * @param sink The names of the script.
 */
function scanPlayCommandOf(line: readonly AslToken[], index: number, sink: ScriptAssetSink): void {
  scanAudioCommandOf(line, index, sink.soundNames)
}

/**
 * Reads a `SPEAK` command.
 *
 * @param line The tokens of the line.
 * @param index The index of the command token.
 * @param sink The names of the script.
 */
function scanSpeakCommandOf(line: readonly AslToken[], index: number, sink: ScriptAssetSink): void {
  scanAudioCommandOf(line, index, sink.speechNames)
}

/**
 * Reads the `TWEAK SKIN` command.
 *
 * @param line The tokens of the line.
 * @param subcommand The token of the subcommand.
 * @param sink The names of the script.
 */
function scanTweakSkinOf(line: readonly AslToken[], subcommand: CommandParameter, sink: ScriptAssetSink): void {
  const first = nextParameterOf(line, subcommand.index + 1)

  if (first === undefined) {
    return
  }

  const second = nextParameterOf(line, first.index + 1)

  if (second === undefined) {
    return
  }

  const oldName = literalOf(first.token)
  const newName = literalOf(second.token)

  if (oldName !== undefined) {
    sink.textureNames.add(oldName)
  }

  if (newName !== undefined) {
    sink.textureNames.add(newName)
  }
}

/**
 * Reads the `TWEAK ICON` command.
 *
 * @param line The tokens of the line.
 * @param subcommand The token of the subcommand.
 * @param sink The names of the script.
 */
function scanTweakIconOf(line: readonly AslToken[], subcommand: CommandParameter, sink: ScriptAssetSink): void {
  const parameter = nextParameterOf(line, subcommand.index + 1)

  if (parameter === undefined) {
    return
  }

  const value = literalOf(parameter.token)

  if (value !== undefined) {
    sink.iconNames.add(value)
  }
}

/**
 * Reads a `TWEAK` command.
 *
 * @param line The tokens of the line.
 * @param index The index of the command token.
 * @param sink The names of the script.
 */
function scanTweakCommandOf(line: readonly AslToken[], index: number, sink: ScriptAssetSink): void {
  const subcommandParameter = nextParameterOf(line, index + 1)

  if (subcommandParameter === undefined) {
    return
  }

  const subcommand = literalOf(subcommandParameter.token)

  if (subcommand === undefined) {
    return
  }

  const subcommandName = normalizedOf(subcommand)

  if (subcommandName === 'skin') {
    scanTweakSkinOf(line, subcommandParameter, sink)

    return
  }

  if (subcommandName === 'icon') {
    scanTweakIconOf(line, subcommandParameter, sink)

    return
  }

  if (!BODY_TWEAKS.has(subcommandName)) {
    return
  }

  const parameter = nextParameterOf(line, subcommandParameter.index + 1)

  if (parameter === undefined) {
    return
  }

  const value = literalOf(parameter.token)

  if (value !== undefined) {
    sink.tweakNames.add(value)
  }
}

/**
 * The scanners of the commands that name an asset.
 */
const COMMAND_SCANNERS = new Map<string, CommandScanner>([
  ['usemesh', scanUseMeshCommandOf],
  ['play', scanPlayCommandOf],
  ['speak', scanSpeakCommandOf],
  ['tweak', scanTweakCommandOf],
])

/**
 * Reads the assets of a script: the models, the textures and the icons of its `USE_MESH` and `TWEAK` commands, and the
 * sounds and the speech of its `PLAY` and `SPEAK` commands.
 *
 * @param text The script text whose commands are read.
 * @param sink The names of the script.
 */
function scanScriptOf(text: string, sink: ScriptAssetSink): void {
  for (const line of aslLinesOf(text)) {
    for (let index = 0; index < line.length; index = index + 1) {
      const token = line[index]

      if (token?.kind !== 'command') {
        continue
      }

      COMMAND_SCANNERS.get(normalizedOf(token.text))?.(line, index, sink)
    }
  }
}

/**
 * Reads the assets the scripts of an entity may apply to it.
 *
 * @remarks
 * A script can switch the model of an entity with more than one `USE_MESH`, and it can replace parts of it with `TWEAK`
 * commands that read another FTL from the `Tweaks` folder of the model in use. The body-part tweak is built from the model
 * at the moment of the command, so the tweak paths are made for the model of the name and for every `USE_MESH` model: the
 * copy brings all of them, not only the one the editor shows (TODO 463).
 *
 * Only the literal names are read. A name the script computes with `~...~` or a variable is not known before the game
 * runs, so the copy can not bring that file; the ticket says so.
 *
 * @param entity The entity the scripts belong to.
 * @param scripts The bytes of the main and the instance scripts, when the source has them.
 *
 * @returns The models, the texture names, the icons, the sounds and the speech the commands may use.
 */
export function entityScriptAssetsOf(
  entity: Pick<ArxInteractiveObject, 'name'>,
  scripts: ReadonlyArray<ArrayBuffer | undefined>,
): EntityScriptAssets {
  const baseModel = baseModelPathOf(entity).toLowerCase()
  const models = new Set([baseModel])
  const tweakNames = new Set<string>()
  const textureNames = new Set<string>()
  const iconNames = new Set<string>()
  const soundNames = new Set<string>()
  const speechNames = new Set<string>()

  const sink: ScriptAssetSink = {
    entity,
    models,
    tweakNames,
    textureNames,
    iconNames,
    soundNames,
    speechNames,
  }

  for (const script of scripts) {
    if (script === undefined) {
      continue
    }

    scanScriptOf(decoder.decode(script), sink)
  }

  const baseModels = [...models]
  const baseFolders = new Set(
    baseModels.map((model) => {
      return model.slice(0, model.lastIndexOf('/'))
    }),
  )

  for (const baseFolder of baseFolders) {
    for (const name of tweakNames) {
      models.add(tweakModelPathOf(baseFolder, name))
    }
  }

  const baseFolder = baseModel.slice(0, baseModel.lastIndexOf('/'))
  const icons = new Set<string>()

  for (const name of iconNames) {
    icons.add(iconPathOf(baseFolder, name))
  }

  return { icons, models, soundNames, speechNames, textureNames }
}
