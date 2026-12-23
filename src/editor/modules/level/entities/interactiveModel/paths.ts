import type { ArxInteractiveObject } from 'arx-convert/types'
import { categoryOf, entityKindOf } from '../../../../../generator/arxMap/entityNames.ts'

/**
 * The script of the player, inside the data directory.
 *
 * @remarks
 * The player is not an entity of the level: its script sits beside the model of the player, and the game loads it from
 * there (`Player.cpp`: `g_resources->getFile("graph/obj3d/interactive/player/player.asl")`). The data directory keys the
 * paths in lower case, so the capital letters of the file of the game do not matter here.
 */
export const PLAYER_SCRIPT_PATH = 'graph/obj3d/interactive/player/player.asl'

/**
 * The folder and the file name of an entity inside the interactive models of the game.
 *
 * @remarks
 * The name of a DLF object is a **folder and the model inside it** (`system/marker` → `system/marker/marker.ftl`), except
 * the objects whose file name is not the name of their folder: the game writes those with the `.asl` extension kept
 * (`fix_inter/floor_bag/flour_bag.asl`), and the folder of the model is the parent, with the last part as the file
 * (`fix_inter/floor_bag/flour_bag.ftl`).
 *
 * @param entity The interactive object of the DLF.
 *
 * @returns The folder and the model name of the entity.
 */
function partsOf(entity: Pick<ArxInteractiveObject, 'name'>): { readonly folder: string; readonly modelName: string } {
  const modelName = entityKindOf(entity.name)
  let folder = entity.name

  // the name keeps the `.asl` when the file of the object is not in a folder of its own name (see above)
  if (entity.name.endsWith('.asl')) {
    folder = entity.name.slice(0, entity.name.lastIndexOf('/'))
  }

  return { folder, modelName }
}

/**
 * Reads the two scripts of an entity in the data directory: the one of its model, and the one of its instance.
 *
 * @remarks
 * The **main** script of an entity is beside its model, in the folder of the model (`system/marker/marker.asl`), and the
 * **instance** script sits in a folder of its own, named with the four digit identifier
 * (`system/marker/marker_0003/marker.asl`): the game loads the second beside the first (2026-12-03, the owner). A file
 * named with the identifier beside the model is not the shape of the game.
 *
 * @param entity The interactive object of the DLF.
 *
 * @returns The path of the main script and the path of the instance script, inside the data directory.
 */
export function entityScriptPathsOf(entity: Pick<ArxInteractiveObject, 'identifier' | 'name'>): {
  readonly main: string
  readonly instance: string
} {
  const { folder, modelName } = partsOf(entity)
  const instanceFolder = `${modelName}_${entity.identifier.toString().padStart(4, '0')}`

  return {
    main: `graph/obj3d/interactive/${folder}/${modelName}.asl`,
    instance: `graph/obj3d/interactive/${folder}/${instanceFolder}/${modelName}.asl`,
  }
}

/**
 * Reads the name of the entity a main script belongs to.
 *
 * @remarks
 * The reverse of {@link entityScriptPathsOf}: the folder of the model is the entity name when the file carries the
 * name of its folder, and the name with the `.asl` extension when the file of the object is not in a folder of its
 * own. The path is lower case, the way the data directory keys its files.
 *
 * @param path The path of the main script inside the data directory.
 *
 * @returns The name of the entity, as a DLF name.
 */
export function entityNameOfScriptPathOf(path: string): string {
  const normalized = path.replaceAll('\\', '/').toLowerCase()
  const prefix = 'graph/obj3d/interactive/'
  let relative = normalized

  if (normalized.startsWith(prefix)) {
    relative = normalized.slice(prefix.length)
  }

  const slash = relative.lastIndexOf('/')

  if (slash === -1) {
    return relative.replace(/\.asl$/u, '')
  }

  const folder = relative.slice(0, slash)
  const file = relative.slice(slash + 1)
  const stem = file.replace(/\.asl$/u, '')
  const parent = folder.slice(folder.lastIndexOf('/') + 1)

  if (parent === stem) {
    return folder
  }

  return relative
}

/**
 * Reads the path of the model an entity has by its name.
 *
 * @remarks
 * The name of the DLF object is the folder of the model and the name of the file in it; the `.asl` of an object whose
 * file is not in a folder of its own is kept in the name (see {@link partsOf}). This is the model of the entity before
 * any script asks for another one with `USE_MESH`.
 *
 * @param entity The interactive object of the DLF.
 *
 * @returns The path of the FTL inside the data directory.
 */
export function baseModelPathOf(entity: Pick<ArxInteractiveObject, 'name'>): string {
  const { folder, modelName } = partsOf(entity)

  return `graph/obj3d/interactive/${folder}/${modelName}.ftl`
}

/**
 * Reads the two paths of an entity in the data directory: the model, and the script that may ask for another one.
 *
 * @remarks
 * The name of a DLF object is a **folder and the model inside it** (`system/marker` → `system/marker/marker.ftl`), except
 * the objects whose file name is not the name of their folder: the game writes those with the `.asl` extension kept
 * (`fix_inter/floor_bag/flour_bag.asl`), and the folder of the model is the parent, with the last part as the file
 * (`fix_inter/floor_bag/flour_bag.ftl`). The script of one instance sits in a folder of its own, named with the four
 * digit identifier (`fix_inter/light_door/light_door_0113/light_door.asl`): a file named with the identifier beside the
 * model is not the shape of the game, and the `USE_MESH` of a door then reads as a missing script (measured: the door of
 * the throne room of level 0 showed its plain model, 2026-11-28).
 *
 * @param entity The interactive object of the DLF.
 *
 * @returns The path of the model and the path of the script, inside the data directory.
 */
export function entityPathsOf(entity: Pick<ArxInteractiveObject, 'identifier' | 'name'>): {
  readonly model: string
  readonly script: string
} {
  const { folder, modelName } = partsOf(entity)

  return {
    model: `graph/obj3d/interactive/${folder}/${modelName}.ftl`,
    script: entityScriptPathsOf(entity).instance,
  }
}

/**
 * Reads the model a `USE_MESH` command of an entity asks for.
 *
 * @remarks
 * The engine builds the path of the mesh from the category of the entity (`ARX_INTERACTIVE_USEMESH` in
 * `Interactive.cpp`), and the script names the mesh relative to that category. The `.teo` of the script is the `.ftl` of
 * the editor; a `USE_MESH` may also name the `.ftl` itself.
 *
 * @param entity The interactive object of the DLF.
 * @param requested The mesh name of the command, like `door_double_throne` or `HUMAN_FEMALE_BASE\TWEAKS\human_female_villager.teo`.
 *
 * @returns The path of the FTL inside the data directory.
 */
export function modelPathOfUseMeshOf(entity: Pick<ArxInteractiveObject, 'name'>, requested: string): string {
  const category = categoryOf(entity.name) ?? 'fix_inter'
  const name = requested
    .trim()
    .replaceAll('\\', '/')
    .replace(/\.(?:teo|ftl)$/iu, '')
    .split('/')
    .filter((part) => {
      return part !== ''
    })
    .join('/')

  return `graph/obj3d/interactive/${category}/${name}.ftl`.toLowerCase()
}
