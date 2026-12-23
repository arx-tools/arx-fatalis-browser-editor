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
   * The names of the speech a `SPEAK` or a `PLAYSPEECH` command may use, each once, without the `.wav` extension.
   *
   * @remarks
   * The engine reads a speech from `speech/<language>/<name>.wav`, with the language the player set. The copy brings
   * every language the source has the file in.
   */
  readonly speechNames: ReadonlySet<string>
}

/**
 * What an asset reference of a script is.
 */
export type ScriptAssetReferenceKind = 'model' | 'texture' | 'icon' | 'sound' | 'speech'

/**
 * One literal asset reference of a script, with the place it stands on.
 */
export type ScriptAssetReference = {
  /**
   * The kind of the asset.
   */
  readonly kind: ScriptAssetReferenceKind
  /**
   * The name the script writes, without the quotes or the brackets.
   */
  readonly name: string
  /**
   * The candidate paths of the asset inside the data directory, in lower case.
   */
  readonly paths: readonly string[]
  /**
   * The index of the script the reference belongs to.
   */
  readonly script: number
  /**
   * The line of the reference, from one.
   */
  readonly line: number
  /**
   * The column of the reference, from one.
   */
  readonly column: number
  /**
   * The column after the reference.
   */
  readonly endColumn: number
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
 * The folder of the textures of the game.
 */
const TEXTURE_FOLDER = 'graph/obj3d/textures'

/**
 * The extensions a texture file may have.
 */
const TEXTURE_EXTENSIONS = ['', '.jpg', '.bmp', '.png', '.jpeg', '.tga'] as const

/**
 * The pattern of the known texture extensions.
 */
const TEXTURE_EXTENSION_END = /\.(?:jpe?g|bmp|png|tga)$/iu

/**
 * The folders of the speech of the shipped game.
 */
const SPEECH_LANGUAGES = ['deutsch', 'english', 'francais'] as const

/**
 * The folder of the sounds of the game.
 */
const SOUND_FOLDER = 'sfx'

/**
 * The folder of the speech of the game.
 */
const SPEECH_FOLDER = 'speech'

/**
 * The extension of an audio file of the engine.
 */
const WAV_EXTENSION = '.wav'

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
 * The line and the script a command scan is on.
 */
type ScanContext = {
  /**
   * The index of the script.
   */
  readonly script: number
  /**
   * The line of the script, from one.
   */
  readonly line: number
  /**
   * The columns of the tokens of the line, from one.
   */
  readonly columns: readonly number[]
}

/**
 * A body-part tweak whose paths wait for the base models of the scripts.
 */
type TweakReference = {
  /**
   * The name of the tweak in the command.
   */
  readonly name: string
  /**
   * The index of the script.
   */
  readonly script: number
  /**
   * The line of the name, from one.
   */
  readonly line: number
  /**
   * The column of the name, from one.
   */
  readonly column: number
  /**
   * The column after the name.
   */
  readonly endColumn: number
}

/**
 * The fields of an asset reference of a command parameter.
 */
type ReferenceFields = {
  /**
   * The kind of the asset.
   */
  readonly kind: ScriptAssetReferenceKind
  /**
   * The name the script writes.
   */
  readonly name: string
  /**
   * The candidate paths of the asset.
   */
  readonly paths: readonly string[]
  /**
   * The line and the script of the command.
   */
  readonly context: ScanContext
  /**
   * The parameter of the command.
   */
  readonly parameter: CommandParameter
}

/**
 * Builds an asset reference of a command parameter.
 *
 * @param fields The kind, the name, the paths and the place of the reference.
 *
 * @returns The reference, with the place of the parameter.
 */
function referenceOf(fields: ReferenceFields): ScriptAssetReference {
  const { kind, name, paths, context, parameter } = fields
  const column = context.columns[parameter.index] ?? 1

  return {
    kind,
    name,
    paths,
    script: context.script,
    line: context.line,
    column,
    endColumn: column + parameter.token.text.length,
  }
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
 * Reads the folder of a model.
 *
 * @param model The path of the model inside the data directory.
 *
 * @returns The folder of the model, in lower case.
 */
function baseFolderOfModel(model: string): string {
  return model.slice(0, model.lastIndexOf('/')).toLowerCase()
}

/**
 * Reads the candidate paths of a texture.
 *
 * @param name The name of the texture, with or without its extension.
 *
 * @returns The paths of the extensions the data directory and the zip reader know.
 */
function texturePathsOf(name: string): readonly string[] {
  const clean = name.replaceAll('\\', '/')
  const stem = clean.replace(TEXTURE_EXTENSION_END, '')

  return TEXTURE_EXTENSIONS.map((extension) => {
    return `${TEXTURE_FOLDER}/${stem}${extension}`.toLowerCase()
  })
}

/**
 * Reads the path of a sound.
 *
 * @param name The name of the sound, without the `.wav` extension.
 *
 * @returns The path of the sound inside the data directory.
 */
function soundPathOf(name: string): string {
  return `${SOUND_FOLDER}/${name}${WAV_EXTENSION}`.toLowerCase()
}

/**
 * Reads the candidate paths of a speech, one for every shipped language.
 *
 * @param name The name of the speech, without the `.wav` extension.
 *
 * @returns The paths of the speech inside the data directory.
 */
function speechPathsOf(name: string): readonly string[] {
  return SPEECH_LANGUAGES.map((language) => {
    return `${SPEECH_FOLDER}/${language}/${name}${WAV_EXTENSION}`.toLowerCase()
  })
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
   * The path of the model of the entity.
   */
  readonly baseModel: string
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
   * The names of the speech the `SPEAK` and `PLAYSPEECH` commands use.
   */
  readonly speechNames: Set<string>
  /**
   * The references of the commands, without the body-part tweaks that wait for the base models.
   */
  readonly references: ScriptAssetReference[]
  /**
   * The body-part tweaks whose paths wait for the base models.
   */
  readonly tweakReferences: TweakReference[]
}

/**
 * Reads a command line and collects the names of one command.
 */
type CommandScanner = (line: readonly AslToken[], index: number, sink: ScriptAssetSink, context: ScanContext) => void

/**
 * One audio command with its place.
 */
type AudioCommand = {
  /**
   * The tokens of the line.
   */
  readonly line: readonly AslToken[]
  /**
   * The index of the command token.
   */
  readonly index: number
  /**
   * The kind of the audio file.
   */
  readonly kind: 'sound' | 'speech'
  /**
   * Whether the command is an asset reference.
   *
   * @remarks
   * A `SPEAK` names a localisation key, whose audio is optional; a `PLAY` and a `PLAYSPEECH` read an audio file.
   */
  readonly reference: boolean
}

/**
 * Reads the `USE_MESH` command of a line.
 *
 * @param line The tokens of the line.
 * @param index The index of the command token.
 * @param sink The names of the script.
 * @param context The line and the script of the command.
 */
function scanUseMeshCommandOf(
  line: readonly AslToken[],
  index: number,
  sink: ScriptAssetSink,
  context: ScanContext,
): void {
  const parameter = nextParameterOf(line, index + 1)

  if (parameter === undefined) {
    return
  }

  const value = literalOf(parameter.token)

  if (value !== undefined) {
    const path = modelPathOfUseMeshOf(sink.entity, value)

    sink.models.add(path)
    sink.references.push(referenceOf({ kind: 'model', name: value, paths: [path], context, parameter }))
  }
}

/**
 * Reads the name of an audio command.
 *
 * @param command The audio command and its place.
 * @param sink The names of the script.
 * @param context The line and the script of the command.
 */
function scanAudioCommandOf(command: AudioCommand, sink: ScriptAssetSink, context: ScanContext): void {
  const parameter = nextParameterOf(command.line, command.index + 1)

  if (parameter === undefined) {
    return
  }

  const value = audioNameOf(parameter.token)

  if (value !== undefined) {
    let names: Set<string>

    if (command.kind === 'sound') {
      names = sink.soundNames
    } else {
      names = sink.speechNames
    }

    names.add(value)
    let paths: readonly string[]

    if (command.kind === 'sound') {
      paths = [soundPathOf(value)]
    } else {
      paths = speechPathsOf(value)
    }

    if (command.reference) {
      sink.references.push(referenceOf({ kind: command.kind, name: value, paths, context, parameter }))
    }
  }
}

/**
 * Reads a `PLAY` command.
 *
 * @param line The tokens of the line.
 * @param index The index of the command token.
 * @param sink The names of the script.
 * @param context The line and the script of the command.
 */
function scanPlayCommandOf(
  line: readonly AslToken[],
  index: number,
  sink: ScriptAssetSink,
  context: ScanContext,
): void {
  scanAudioCommandOf({ line, index, kind: 'sound', reference: true }, sink, context)
}

/**
 * Reads a `SPEAK` command.
 *
 * @param line The tokens of the line.
 * @param index The index of the command token.
 * @param sink The names of the script.
 * @param context The line and the script of the command.
 */
function scanSpeakCommandOf(
  line: readonly AslToken[],
  index: number,
  sink: ScriptAssetSink,
  context: ScanContext,
): void {
  scanAudioCommandOf({ line, index, kind: 'speech', reference: false }, sink, context)
}

/**
 * Reads a `PLAYSPEECH` command.
 *
 * @param line The tokens of the line.
 * @param index The index of the command token.
 * @param sink The names of the script.
 * @param context The line and the script of the command.
 */
function scanPlaySpeechCommandOf(
  line: readonly AslToken[],
  index: number,
  sink: ScriptAssetSink,
  context: ScanContext,
): void {
  scanAudioCommandOf({ line, index, kind: 'speech', reference: true }, sink, context)
}

/**
 * Reads the `TWEAK SKIN` command.
 *
 * @param line The tokens of the line.
 * @param subcommand The token of the subcommand.
 * @param sink The names of the script.
 * @param context The line and the script of the command.
 */
function scanTweakSkinOf(
  line: readonly AslToken[],
  subcommand: CommandParameter,
  sink: ScriptAssetSink,
  context: ScanContext,
): void {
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
    sink.references.push(
      referenceOf({ kind: 'texture', name: newName, paths: texturePathsOf(newName), context, parameter: second }),
    )
  }
}

/**
 * Reads the `TWEAK ICON` command.
 *
 * @param line The tokens of the line.
 * @param subcommand The token of the subcommand.
 * @param sink The names of the script.
 * @param context The line and the script of the command.
 */
function scanTweakIconOf(
  line: readonly AslToken[],
  subcommand: CommandParameter,
  sink: ScriptAssetSink,
  context: ScanContext,
): void {
  const parameter = nextParameterOf(line, subcommand.index + 1)

  if (parameter === undefined) {
    return
  }

  const value = literalOf(parameter.token)

  if (value !== undefined) {
    sink.iconNames.add(value)
    const path = iconPathOf(baseFolderOfModel(sink.baseModel), value)

    sink.references.push(referenceOf({ kind: 'icon', name: value, paths: [path], context, parameter }))
  }
}

/**
 * Reads a `TWEAK` command.
 *
 * @param line The tokens of the line.
 * @param index The index of the command token.
 * @param sink The names of the script.
 * @param context The line and the script of the command.
 */
function scanTweakCommandOf(
  line: readonly AslToken[],
  index: number,
  sink: ScriptAssetSink,
  context: ScanContext,
): void {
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
    scanTweakSkinOf(line, subcommandParameter, sink, context)

    return
  }

  if (subcommandName === 'icon') {
    scanTweakIconOf(line, subcommandParameter, sink, context)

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
    sink.tweakReferences.push({
      name: value,
      script: context.script,
      line: context.line,
      column: context.columns[parameter.index] ?? 1,
      endColumn: (context.columns[parameter.index] ?? 1) + parameter.token.text.length,
    })
  }
}

/**
 * The scanners of the commands that name an asset.
 */
const COMMAND_SCANNERS = new Map<string, CommandScanner>([
  ['usemesh', scanUseMeshCommandOf],
  ['play', scanPlayCommandOf],
  ['playspeech', scanPlaySpeechCommandOf],
  ['speak', scanSpeakCommandOf],
  ['tweak', scanTweakCommandOf],
])

/**
 * Reads the assets of a script: the models, the textures and the icons of its `USE_MESH` and `TWEAK` commands, and the
 * sounds and the speech of its `PLAY` and `SPEAK` commands.
 *
 * @param text The script text whose commands are read.
 * @param sink The names of the script.
 * @param script The index of the script.
 */
function scanScriptOf(text: string, sink: ScriptAssetSink, script: number): void {
  for (const [lineIndex, line] of aslLinesOf(text).entries()) {
    const columns: number[] = []
    let column = 1

    for (const token of line) {
      columns.push(column)
      column = column + token.text.length
    }

    const context: ScanContext = { script, line: lineIndex + 1, columns }

    for (let index = 0; index < line.length; index = index + 1) {
      const token = line[index]

      if (token?.kind !== 'command') {
        continue
      }

      COMMAND_SCANNERS.get(normalizedOf(token.text))?.(line, index, sink, context)
    }
  }
}

/**
 * The assets and the literal asset references a script scan collected.
 */
type ScannedEntityScriptAssets = {
  /**
   * The assets the scripts may apply.
   */
  readonly assets: EntityScriptAssets
  /**
   * The literal asset references, in the order of the scripts.
   */
  readonly references: readonly ScriptAssetReference[]
}

/**
 * Orders the asset references by script, line and column.
 *
 * @param left The reference to compare.
 * @param right The reference to compare it with.
 *
 * @returns The order of the two references.
 */
function compareReferencesOf(left: ScriptAssetReference, right: ScriptAssetReference): number {
  if (left.script !== right.script) {
    return left.script - right.script
  }

  if (left.line !== right.line) {
    return left.line - right.line
  }

  return left.column - right.column
}

/**
 * Reads the assets and the literal asset references of the scripts of an entity.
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
 * @param scripts The text of the main and the instance scripts, when the source has them.
 *
 * @returns The models, the texture names, the icons, the sounds and the speech the commands may use.
 */
function scanEntityScriptAssetsOf(
  entity: Pick<ArxInteractiveObject, 'name'>,
  scripts: ReadonlyArray<string | undefined>,
): ScannedEntityScriptAssets {
  const baseModel = baseModelPathOf(entity).toLowerCase()
  const models = new Set([baseModel])
  const tweakNames = new Set<string>()
  const textureNames = new Set<string>()
  const iconNames = new Set<string>()
  const soundNames = new Set<string>()
  const speechNames = new Set<string>()
  const references: ScriptAssetReference[] = []
  const tweakReferences: TweakReference[] = []

  const sink: ScriptAssetSink = {
    entity,
    baseModel,
    models,
    tweakNames,
    textureNames,
    iconNames,
    soundNames,
    speechNames,
    references,
    tweakReferences,
  }

  for (const [index, text] of scripts.entries()) {
    if (text === undefined) {
      continue
    }

    scanScriptOf(text, sink, index)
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

  for (const tweak of tweakReferences) {
    const paths = [...baseFolders].map((folder) => {
      return tweakModelPathOf(folder, tweak.name)
    })

    references.push({
      kind: 'model',
      name: tweak.name,
      paths,
      script: tweak.script,
      line: tweak.line,
      column: tweak.column,
      endColumn: tweak.endColumn,
    })
  }

  const baseFolder = baseModel.slice(0, baseModel.lastIndexOf('/'))
  const icons = new Set<string>()

  for (const name of iconNames) {
    icons.add(iconPathOf(baseFolder, name))
  }

  return {
    assets: { icons, models, soundNames, speechNames, textureNames },
    references: references.toSorted(compareReferencesOf),
  }
}

/**
 * Reads the assets the scripts of an entity may apply to it.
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
  const texts = scripts.map((script) => {
    if (script === undefined) {
      return undefined
    }

    return decoder.decode(script)
  })

  return scanEntityScriptAssetsOf(entity, texts).assets
}

/**
 * Reads the literal asset references of the scripts of an entity, with the place of each.
 *
 * @param entity The entity the scripts belong to.
 * @param scripts The text of the main and the instance scripts, when the source has them.
 *
 * @returns The references of the commands, in the order of the scripts, lines and columns.
 */
export function entityScriptAssetReferencesOf(
  entity: Pick<ArxInteractiveObject, 'name'>,
  scripts: ReadonlyArray<string | undefined>,
): readonly ScriptAssetReference[] {
  return scanEntityScriptAssetsOf(entity, scripts).references
}
