import type { ArxInteractiveObject } from 'arx-convert/types'
import { categoryOf, entityKindOf } from '../../../../../generator/arxMap/entityNames.ts'
import { readDataFile } from '../../source/dataDir.ts'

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
  const modelName = entityKindOf(entity.name)
  let folder = entity.name

  // the name keeps the `.asl` when the file of the object is not in a folder of its own name (see above)
  if (entity.name.endsWith('.asl')) {
    folder = entity.name.slice(0, entity.name.lastIndexOf('/'))
  }

  return {
    model: `graph/obj3d/interactive/${folder}/${modelName}.ftl`,
    script: `graph/obj3d/interactive/${folder}/${modelName}_${entity.identifier.toString().padStart(4, '0')}/${modelName}.asl`,
  }
}

/**
 * Reads the mesh an entity's script asks for, or the one of the entity itself.
 *
 * @remarks
 * An entity's ASL can switch its model in the `ON LOAD` block (`USE_MESH "door_double_throne\\door_double_throne.teo"`),
 * and the scripts of the game use that a lot: the `light_door_0113` of the throne chamber draws the double throne door,
 * not the light door its name says. The path of the script is the one the game uses ({@link entityPathsOf}), and the mesh
 * of the `USE_MESH` is relative to the folder of the **entity's category**, the way the engine builds it
 * (`ARX_INTERACTIVE_USEMESH` in `Interactive.cpp`): a `npc` path under `npc/`, a `fix_inter` one under `fix_inter/`. The
 * `human_base_0041` of level 0 asks for `HUMAN_FEMALE_BASE\TWEAKS\human_female_villager.TEO`, which is a model of the
 * npc folder, and the fixed interactive prefix left it without a model.
 *
 * @param entity The interactive object of the DLF.
 * @param fetchImpl The fetch to read the data directory with.
 *
 * @returns The path of the FTL to load.
 */
export async function modelPathOf(entity: ArxInteractiveObject, fetchImpl: typeof fetch): Promise<string> {
  const paths = entityPathsOf(entity)
  const script = await readDataFile(paths.script, fetchImpl)

  if (script === undefined) {
    return paths.model
  }

  const match = /use_mesh\s+"(?<mesh>[^"]+)"/iu.exec(new TextDecoder().decode(script))
  const requested = match?.groups?.mesh

  if (requested === undefined) {
    return paths.model
  }

  const category = categoryOf(entity.name) ?? 'fix_inter'

  return `graph/obj3d/interactive/${category}/${requested.replaceAll('\\', '/').replace(/\.teo$/iu, '')}.ftl`
}
