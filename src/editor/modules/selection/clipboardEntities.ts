import type { ArxInteractiveObject } from 'arx-convert/types'
import { MISSING_ENTITY_ICON } from '../../../generator/assets.ts'
import { zipFilesWithAssetsOf } from '../level/assets/assetFiles.ts'
import { baseModelPathOf, entityScriptPathsOf } from '../level/entities/interactiveModel/paths.ts'
import { entityScriptAssetsOf, type EntityScriptAssets } from '../level/entities/interactiveModel/scriptAssets.ts'
import { textureNamesOfModelOf } from '../level/entities/interactiveModel/views.ts'
import { readDataFile } from '../level/source/dataDir.ts'
import { TEXTURE_EXTENSIONS } from '../level/source/dataDir/url.ts'
import { zipFilesOf, type ZipFiles } from '../level/source/zipFiles.ts'
import { t as tr } from '../i18n/i18n.ts'

/**
 * The files of the source level a copy of an entity may need.
 *
 * @remarks
 * A copy takes the zip the source level came from and the assets the source level already had from earlier copies. The
 * files of the copied entity are read from this snapshot when the paste lands, so the source level can go away before
 * the paste (the clipboard is one for the whole editor, and a paste is on another level as well).
 */
export type ClipboardSourceFiles = {
  /**
   * The bytes of the zip the source level came from, when it came from one.
   */
  readonly zipData?: ArrayBuffer
  /**
   * The assets the source level had, by their lower case path.
   */
  readonly assets: ReadonlyMap<string, ArrayBuffer>
}

/**
 * A file the paste puts into the assets of the target level.
 */
export type ClipboardAssetFile = {
  /**
   * The path of the file inside the data directory, in lower case.
   */
  readonly path: string
  /**
   * The bytes of the file.
   */
  readonly bytes: ArrayBuffer
}

/**
 * What the paste of the entities puts into the target level.
 */
export type EntityPaste = {
  /**
   * The copied entities, with the identifiers they take in the target level.
   */
  readonly entities: readonly ArxInteractiveObject[]
  /**
   * The files the paste adds to the assets of the target level: the models, the scripts, the textures of the models, the
   * icons of the entities and the sounds and speech the scripts use.
   */
  readonly assets: readonly ClipboardAssetFile[]
}

/**
 * The parts of the target level the paste of the entities reads.
 */
export type EntityPasteMap = {
  /**
   * The entities of the target level, by their order in the DLF.
   */
  readonly entities: readonly ArxInteractiveObject[]
  /**
   * The assets the target level already has, by their lower case path.
   */
  readonly assets: ReadonlyMap<string, ArrayBuffer>
}

/**
 * The target level of the paste of the entities.
 */
export type EntityPasteTarget = {
  /**
   * The level the entities go into.
   */
  readonly map: EntityPasteMap
  /**
   * The bytes of the zip the target level came from, when it came from one.
   */
  readonly baseZipData?: ArrayBuffer
  /**
   * The fetch to read the data directory with; the tests pass a fake one.
   */
  readonly fetchImpl?: typeof fetch
}

/**
 * Reads the file of a source script, and says whether the source level itself has it.
 *
 * @param sourceReader The reader of the zip and the assets of the source level.
 * @param path The path of the script in the data directory.
 * @param fetchImpl The fetch to read the data directory with.
 *
 * @returns The bytes and whether they came from the source level, or `undefined` when neither source has the file.
 */
async function sourceFileOf(
  sourceReader: ZipFiles | undefined,
  path: string,
  fetchImpl: typeof fetch,
): Promise<{ readonly bytes: ArrayBuffer; readonly fromSource: boolean } | undefined> {
  if (sourceReader !== undefined) {
    const bytes = await sourceReader.readByPath(path)

    if (bytes !== undefined) {
      return { bytes, fromSource: true }
    }
  }

  const bytes = await readDataFile(path, fetchImpl)

  if (bytes === undefined) {
    return undefined
  }

  return { bytes, fromSource: false }
}

/**
 * Reads the name of the texture files of a model, without letting a model the editor can not parse stop the copy.
 *
 * @param bytes The model the texture names are read from.
 *
 * @returns The names of the textures, or an empty list when the model can not be read.
 */
function textureNamesOfModelBytesOf(bytes: ArrayBuffer): readonly string[] {
  try {
    return textureNamesOfModelOf(bytes)
  } catch {
    return []
  }
}

/**
 * The extensions a texture file of a zip may carry.
 *
 * @remarks
 * The data directory tries the ones the editor knows, and the `.tga` of the zip reader is the one the list of the data
 * directory does not carry.
 */
const TEXTURE_FILE_EXTENSIONS = [...TEXTURE_EXTENSIONS, '.tga']

/**
 * The folders the game keeps the speech of a language in (`speech/<language>`).
 *
 * @remarks
 * The engine enumerates the folders under `speech` of the game, and its own audio language picks one of them. The
 * shipped game has these three; a mod can add another. The copy tries the ones the game has, so a custom speech that
 * exists in more than one language comes with all of them.
 */
const SPEECH_LANGUAGES = ['deutsch', 'english', 'francais'] as const

/**
 * The extension of an audio file of the engine.
 */
const WAV_EXTENSION = '.wav'

/**
 * Reads the name of a texture without its extension.
 *
 * @param name The name of the texture, as a script or an FTL calls it.
 *
 * @returns The name without a known texture extension.
 */
function textureStemOf(name: string): string {
  const lower = name.toLowerCase()

  for (const extension of TEXTURE_FILE_EXTENSIONS) {
    if (extension !== '' && lower.endsWith(extension)) {
      return name.slice(0, -extension.length)
    }
  }

  return name
}

/**
 * Reads a texture of the source level, when the source zip or its assets have it.
 *
 * @param sourceReader The reader of the zip and the assets of the source level.
 * @param name The name of the texture, with or without its extension.
 *
 * @returns The bytes and the path of the file in the data directory, or `undefined` when the source has no such file.
 */
async function sourceTextureOf(
  sourceReader: ZipFiles | undefined,
  name: string,
): Promise<{ readonly bytes: ArrayBuffer; readonly path: string } | undefined> {
  if (sourceReader === undefined) {
    return undefined
  }

  const clean = name.replaceAll('\\', '/')
  const stem = textureStemOf(clean)

  for (const extension of TEXTURE_FILE_EXTENSIONS) {
    const path = `graph/obj3d/textures/${stem}${extension}`.toLowerCase()
    const bytes = await sourceReader.readByPath(path)

    if (bytes !== undefined) {
      return { bytes, path }
    }
  }

  return undefined
}

/**
 * Reads the path the model takes in the data directory the game reads.
 *
 * @remarks
 * The engine keeps the FTL models under `game/graph/obj3d/...`, beside the scene of the level, while the scripts, the
 * icons and the textures are under `graph/obj3d/...`. The model path the editor uses is the lower case path of the
 * script and the texture root, which the readers of the editor find in either root. The copy writes the model to the
 * `game/graph` tree the game loads it from (TODO 463).
 *
 * @param path The path of the model inside the model tree, starting at `graph/`.
 *
 * @returns The path of the model file in the target level.
 */
function modelAssetPathOf(path: string): string {
  if (path.startsWith('graph/')) {
    return `game/${path}`
  }

  return path
}

/**
 * Reads the bytes of a model of the source level, from either root of the data directory.
 *
 * @remarks
 * A custom level of the editor may still keep its model under `graph/`, the `game/graph` path is the one the game
 * reads. The exact `game/graph` path is tried first, so a zip that has both takes the file the game would load, and
 * the `graph` path is the fallback of a level written before the copy put the models under the game tree.
 *
 * @param sourceReader The reader of the zip and the assets of the source level.
 * @param path The path of the model inside the model tree.
 *
 * @returns The bytes of the model, or `undefined` when the source has no such file.
 */
async function sourceModelOf(sourceReader: ZipFiles, path: string): Promise<ArrayBuffer | undefined> {
  const fromGame = await sourceReader.readByPath(modelAssetPathOf(path))

  if (fromGame !== undefined) {
    return fromGame
  }

  return await sourceReader.readByPath(path)
}

/**
 * Reads the path of the icon of an entity.
 *
 * @remarks
 * The icon sits beside the model: the path is the one of the model with the icon suffix instead of `.ftl`. The engine
 * needs it for every item (`AddItem` in `Interactive.cpp` drops an item without it); the owner wants every copied
 * entity to carry one, even the ones the 1.2.1 engine does not look up an icon for.
 *
 * @param entity The entity to read the icon path of.
 *
 * @returns The path of the icon in the data directory, in lower case.
 */
function baseIconPathOf(entity: Pick<ArxInteractiveObject, 'name'>): string {
  return baseModelPathOf(entity)
    .replace(/\.ftl$/iu, '[icon].bmp')
    .toLowerCase()
}

/**
 * Reads the fallback icon of an entity that has no icon of its own.
 *
 * @remarks
 * The bytes are the question mark icon of the vanilla game, the one the PAKs use for the items without a picture; the
 * editor carries a copy as one of its own assets. A fetch that fails leaves the entity without an icon, the way the
 * source level had it; the copy still adds every other asset of the entity.
 *
 * @param fetchImpl The fetch to read the asset with; the tests pass a fake one.
 *
 * @returns The bytes of the fallback icon, or `undefined` when it can not be read.
 */
async function fallbackIconBytesOf(fetchImpl: typeof fetch): Promise<ArrayBuffer | undefined> {
  try {
    const response = await fetchImpl(MISSING_ENTITY_ICON)

    if (!response.ok) {
      return undefined
    }

    return await response.arrayBuffer()
  } catch {
    return undefined
  }
}

/**
 * Copies the entities into the target level, with their models, their scripts, their textures and their audio.
 *
 * @remarks
 * The copy carries the files the source level itself has: the model of the entity, every model its `USE_MESH` and
 * `TWEAK` commands can apply, the textures of those models, the textures of the `TWEAK SKIN` commands and the icons of the
 * `TWEAK ICON` commands. Every copied entity also takes the `<model>[icon].bmp` beside its model: the copy takes the
 * one of the source, keeps the icon of the data directory the game already has, or takes the question mark icon of the
 * vanilla game when neither has one (the engine drops an item without it, 1.2.1). The `TWEAK` commands that replace a
 * body part read a model from the `Tweaks` folder of the model in effect, so their files are collected under the model
 * of the entity's name and under every `USE_MESH` model as well.
 * The sounds of the `PLAY` commands come from `sfx/`, and the speech of the `SPEAK` and `PLAYSPEECH` commands from
 * `speech/<language>/`, with every language the source has the file in.
 * A model or a script of the data directory of the game stays with the game, the game has it on both levels. A name the
 * script computes at runtime is not known before the game runs, so its file is not carried.
 *
 * The identifier of an entity is the model and a number: it is kept when the target level does not use it for an entity
 * of the same model and has no custom script of its own at its path. When the source has an instance script, the copy
 * takes the same identifier even if the data directory has an original instance script there: the copied script wins
 * over it, and the entity behaves as it did in the source. A copy without an instance script takes an identifier that has
 * no original instance script at all, so it does not pick up one. When the source identifier is taken, the next free one
 * is used.
 *
 * The files of the target get their lower case path, the way the zip and the data directory look them up. A file the
 * target level already has in its own zip or assets is left as it is; the copy uses that file. The files of the data
 * directory do not count as such: a model or a script of the source zip shadows the game's file.
 *
 * @param entities The entities of the clipboard, already moved to the target level's place.
 * @param sourceFiles The zip and the assets of the source level, as the copy took them.
 * @param target The target level.
 *
 * @returns The entities with their new identifiers, and the files the paste adds.
 *
 * @throws When no free identifier is left for an entity of a model.
 */
export async function pasteEntitiesOf(
  entities: readonly ArxInteractiveObject[],
  sourceFiles: ClipboardSourceFiles | undefined,
  target: EntityPasteTarget,
): Promise<EntityPaste> {
  if (entities.length === 0) {
    return { entities: [], assets: [] }
  }

  const fetchImpl = target.fetchImpl ?? fetch
  let sourceZipFiles: ZipFiles | undefined

  if (sourceFiles?.zipData !== undefined) {
    sourceZipFiles = await zipFilesOf(sourceFiles.zipData)
  }

  const sourceReader = zipFilesWithAssetsOf(sourceZipFiles, sourceFiles?.assets ?? new Map())
  let targetZipFiles: ZipFiles | undefined

  if (target.baseZipData !== undefined) {
    targetZipFiles = await zipFilesOf(target.baseZipData)
  }

  const targetReader = zipFilesWithAssetsOf(targetZipFiles, target.map.assets)
  const added = new Map<string, ArrayBuffer>()
  const usedIdentifiers = new Map<string, Set<number>>()

  for (const entity of target.map.entities) {
    let identifiers = usedIdentifiers.get(entity.name)

    if (identifiers === undefined) {
      identifiers = new Set()

      usedIdentifiers.set(entity.name, identifiers)
    }

    identifiers.add(entity.identifier)
  }

  /**
   * Tells whether the target level already has a file of its own at a path: in its assets, or in the zip it came from.
   *
   * @param path The path to look for in the custom source and the pending files.
   *
   * @returns True when the level has the file.
   */
  async function targetHasFileOf(path: string): Promise<boolean> {
    const lower = path.toLowerCase()

    if (added.has(lower)) {
      return true
    }

    if (targetReader === undefined) {
      return false
    }

    return (await targetReader.readByPath(lower)) !== undefined
  }

  /**
   * Adds a file to the paste, when the target level does not have it.
   *
   * @param path The path the new file takes in the target.
   * @param bytes The file to add to the target.
   *
   * @returns True when the file is new to the target level.
   */
  async function addFileOf(path: string, bytes: ArrayBuffer): Promise<boolean> {
    const lower = path.toLowerCase()

    if (await targetHasFileOf(lower)) {
      return false
    }

    added.set(lower, bytes)

    return true
  }

  /**
   * Reads an identifier for a copied entity, when the source one is not free.
   *
   * @param entity The source entity whose identifier is checked.
   * @param identifiers The identifiers of the same model already used in the target.
   * @param hasInstance Whether the source has an instance script.
   *
   * @returns The identifier and the path of the instance script at it.
   */
  async function identifierOf(
    entity: ArxInteractiveObject,
    identifiers: ReadonlySet<number>,
    hasInstance: boolean,
  ): Promise<{ readonly identifier: number; readonly instancePath: string }> {
    const sourceIdentifier = entity.identifier
    let start = 0

    if (sourceIdentifier >= 0 && sourceIdentifier <= 9999) {
      start = sourceIdentifier
    }

    for (let offset = 0; offset < 10_000; offset = offset + 1) {
      const candidate = (start + offset) % 10_000

      if (identifiers.has(candidate)) {
        continue
      }

      const candidateScripts = entityScriptPathsOf({ ...entity, identifier: candidate })
      const instancePath = candidateScripts.instance.toLowerCase()

      if (added.has(instancePath)) {
        continue
      }

      if (targetReader !== undefined && (await targetReader.readByPath(instancePath)) !== undefined) {
        continue
      }

      // without an instance script of its own the copy would take the original one of the data directory at this
      // identifier; the generator's hard list is the same rule (the original override would change the entity)
      if (!hasInstance && (await readDataFile(candidateScripts.instance, fetchImpl)) !== undefined) {
        continue
      }

      return { identifier: candidate, instancePath }
    }

    throw new Error(tr('ui.modules.selection.clipboardEntities.noFreeEntityIdentifierIsLeftForP0', { p0: entity.name }))
  }

  const resultEntities: ArxInteractiveObject[] = []

  /**
   * Adds the files of the models of an entity, and the textures of those models.
   *
   * @param sourceReader The reader of the zip and the assets of the source level.
   * @param references The models and the textures the scripts of the entity may use.
   */
  async function addModelAssetsOf(sourceReader: ZipFiles, references: EntityScriptAssets): Promise<void> {
    for (const modelPath of references.models) {
      const model = await sourceModelOf(sourceReader, modelPath)

      if (model === undefined) {
        continue
      }

      await addFileOf(modelAssetPathOf(modelPath), model)

      for (const name of textureNamesOfModelBytesOf(model)) {
        const texture = await sourceTextureOf(sourceReader, name)

        if (texture !== undefined) {
          await addFileOf(texture.path, texture.bytes)
        }
      }
    }
  }

  /**
   * Adds the textures of the `TWEAK SKIN` commands of an entity.
   *
   * @param sourceReader The reader of the zip and the assets of the source level.
   * @param names The names of the textures.
   */
  async function addTextureAssetsOf(sourceReader: ZipFiles, names: ReadonlySet<string>): Promise<void> {
    for (const name of names) {
      const texture = await sourceTextureOf(sourceReader, name)

      if (texture !== undefined) {
        await addFileOf(texture.path, texture.bytes)
      }
    }
  }

  /**
   * Adds the icons of the `TWEAK ICON` commands of an entity.
   *
   * @param sourceReader The reader of the zip and the assets of the source level.
   * @param icons The paths of the icons.
   */
  async function addIconAssetsOf(sourceReader: ZipFiles, icons: ReadonlySet<string>): Promise<void> {
    for (const iconPath of icons) {
      const icon = await sourceReader.readByPath(iconPath)

      if (icon !== undefined) {
        await addFileOf(iconPath, icon)
      }
    }
  }

  /**
   * Adds the sounds of the `PLAY` commands of an entity.
   *
   * @param sourceReader The reader of the zip and the assets of the source level.
   * @param soundNames The names of the sounds.
   */
  async function addSoundAssetsOf(sourceReader: ZipFiles, soundNames: ReadonlySet<string>): Promise<void> {
    for (const name of soundNames) {
      const path = `sfx/${name}${WAV_EXTENSION}`.toLowerCase()
      const sound = await sourceReader.readByPath(path)

      if (sound !== undefined) {
        await addFileOf(path, sound)
      }
    }
  }

  /**
   * Adds the speech of the `SPEAK` and `PLAYSPEECH` commands of an entity, in every language the source has it.
   *
   * @param sourceReader The reader of the zip and the assets of the source level.
   * @param speechNames The speech names the `SPEAK` and `PLAYSPEECH` commands use.
   */
  async function addSpeechAssetsOf(sourceReader: ZipFiles, speechNames: ReadonlySet<string>): Promise<void> {
    for (const name of speechNames) {
      for (const language of SPEECH_LANGUAGES) {
        const path = `speech/${language}/${name}${WAV_EXTENSION}`.toLowerCase()
        const speech = await sourceReader.readByPath(path)

        if (speech !== undefined) {
          await addFileOf(path, speech)
        }
      }
    }
  }

  /**
   * Adds the files the scripts of an entity may use.
   *
   * @param sourceReader The reader of the zip and the assets of the source level.
   * @param references The models, textures, icons, sounds and speech of the scripts.
   */
  async function addAssetFilesOf(sourceReader: ZipFiles, references: EntityScriptAssets): Promise<void> {
    await addModelAssetsOf(sourceReader, references)
    await addTextureAssetsOf(sourceReader, references.textureNames)
    await addIconAssetsOf(sourceReader, references.icons)
    await addSoundAssetsOf(sourceReader, references.soundNames)
    await addSpeechAssetsOf(sourceReader, references.speechNames)
  }

  /**
   * Adds the icon of a copied entity.
   *
   * @param sourceReader The reader of the zip and the assets of the source level.
   * @param entity The copied entity.
   */
  async function addEntityIconOf(sourceReader: ZipFiles, entity: ArxInteractiveObject): Promise<void> {
    const iconPath = baseIconPathOf(entity)
    let icon = await sourceReader.readByPath(iconPath)

    if (icon === undefined) {
      const fromGame = await readDataFile(iconPath, fetchImpl)

      if (fromGame === undefined && !(await targetHasFileOf(iconPath))) {
        icon = await fallbackIconBytesOf(fetchImpl)
      }
    }

    if (icon !== undefined) {
      await addFileOf(iconPath, icon)
    }
  }

  /**
   * Copies one entity and adds the files it needs to the paste.
   *
   * @param sourceEntity The entity of the clipboard.
   */
  async function pasteEntityOf(sourceEntity: ArxInteractiveObject): Promise<void> {
    const copy = structuredClone(sourceEntity)
    const sourceScripts = entityScriptPathsOf(copy)
    const instance = await sourceFileOf(sourceReader, sourceScripts.instance, fetchImpl)
    let main: { readonly bytes: ArrayBuffer; readonly fromSource: boolean } | undefined
    let references: EntityScriptAssets | undefined

    if (sourceReader !== undefined) {
      main = await sourceFileOf(sourceReader, sourceScripts.main, fetchImpl)
      references = entityScriptAssetsOf(copy, [main?.bytes, instance?.bytes])
    }

    let identifiers = usedIdentifiers.get(copy.name)

    if (identifiers === undefined) {
      identifiers = new Set()

      usedIdentifiers.set(copy.name, identifiers)
    }

    const chosen = await identifierOf(copy, identifiers, instance !== undefined)

    copy.identifier = chosen.identifier
    identifiers.add(chosen.identifier)
    resultEntities.push(copy)

    // the instance script is the one of the instance: a data directory script with the same identifier is the same file
    // in both levels, so a copy that keeps its identifier has it already; any other copy needs the file at its new path
    if (instance !== undefined && (chosen.identifier !== sourceEntity.identifier || instance.fromSource)) {
      await addFileOf(chosen.instancePath, instance.bytes)
    }

    if (sourceReader === undefined) {
      return
    }

    if (main?.fromSource === true) {
      await addFileOf(sourceScripts.main, main.bytes)
    }

    await addEntityIconOf(sourceReader, copy)

    if (references === undefined) {
      return
    }

    await addAssetFilesOf(sourceReader, references)
  }

  for (const sourceEntity of entities) {
    await pasteEntityOf(sourceEntity)
  }

  const assets = [...added]
    .map(([path, bytes]) => {
      return { bytes, path }
    })
    .toSorted((one, other) => {
      return one.path.localeCompare(other.path)
    })

  return { assets, entities: resultEntities }
}
