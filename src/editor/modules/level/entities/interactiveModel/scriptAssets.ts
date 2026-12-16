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
 * Reads the assets of a script: the models, the textures and the icons of its `USE_MESH` and `TWEAK` commands, and the
 * sounds and the speech of its `PLAY` and `SPEAK` commands.
 *
 * @param text The script text whose commands are read.
 * @param entity The entity the script belongs to.
 * @param models The models collected so far: the commands add theirs.
 * @param tweakNames The names of the body-part tweaks the script uses.
 * @param textureNames The names of the textures the `TWEAK SKIN` commands use.
 * @param iconNames The names of the icons the `TWEAK ICON` commands use.
 * @param soundNames The names of the sounds the `PLAY` commands use.
 * @param speechNames The names of the speech the `SPEAK` commands use.
 */
function scanScriptOf(
  text: string,
  entity: Pick<ArxInteractiveObject, 'name'>,
  models: Set<string>,
  tweakNames: Set<string>,
  textureNames: Set<string>,
  iconNames: Set<string>,
  soundNames: Set<string>,
  speechNames: Set<string>,
): void {
  for (const line of aslLinesOf(text)) {
    for (let index = 0; index < line.length; index = index + 1) {
      const token = line[index]

      if (token?.kind !== 'command') {
        continue
      }

      const command = normalizedOf(token.text)

      if (command === 'usemesh') {
        const parameter = nextParameterOf(line, index + 1)

        if (parameter === undefined) {
          continue
        }

        const value = literalOf(parameter.token)

        if (value !== undefined) {
          models.add(modelPathOfUseMeshOf(entity, value))
        }

        continue
      }

      if (command === 'play' || command === 'speak') {
        const parameter = nextParameterOf(line, index + 1)

        if (parameter === undefined) {
          continue
        }

        const value = audioNameOf(parameter.token)

        if (value === undefined) {
          continue
        }

        if (command === 'play') {
          soundNames.add(value)
        } else {
          speechNames.add(value)
        }

        continue
      }

      if (command !== 'tweak') {
        continue
      }

      const subcommandParameter = nextParameterOf(line, index + 1)

      if (subcommandParameter === undefined) {
        continue
      }

      const subcommand = literalOf(subcommandParameter.token)

      if (subcommand === undefined) {
        continue
      }

      const subcommandName = normalizedOf(subcommand)

      if (subcommandName === 'skin') {
        const first = nextParameterOf(line, subcommandParameter.index + 1)
        let second: CommandParameter | undefined

        if (first !== undefined) {
          second = nextParameterOf(line, first.index + 1)
        }

        if (first === undefined || second === undefined) {
          continue
        }

        const oldName = literalOf(first.token)
        const newName = literalOf(second.token)

        if (oldName !== undefined) {
          textureNames.add(oldName)
        }

        if (newName !== undefined) {
          textureNames.add(newName)
        }

        continue
      }

      if (subcommandName === 'icon') {
        const parameter = nextParameterOf(line, subcommandParameter.index + 1)

        if (parameter === undefined) {
          continue
        }

        const value = literalOf(parameter.token)

        if (value !== undefined) {
          iconNames.add(value)
        }

        continue
      }

      if (!BODY_TWEAKS.has(subcommandName)) {
        continue
      }

      const parameter = nextParameterOf(line, subcommandParameter.index + 1)

      if (parameter === undefined) {
        continue
      }

      const value = literalOf(parameter.token)

      if (value !== undefined) {
        tweakNames.add(value)
      }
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

  for (const script of scripts) {
    if (script === undefined) {
      continue
    }

    scanScriptOf(decoder.decode(script), entity, models, tweakNames, textureNames, iconNames, soundNames, speechNames)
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
