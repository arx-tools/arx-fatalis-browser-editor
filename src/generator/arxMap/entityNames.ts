import type { ArxInteractiveObject } from 'arx-convert/types'

/**
 * The folders of the entities of the game, in the order the editor lists them.
 *
 * @remarks
 * The first segment of the `name` of a DLF interactive object is its category (`fix_inter/light_door`), and the words
 * are the names of the folders the game keeps the models in (`GRAPH/obj3d/interactive`), as the owner asked
 * (2026-11-22). The `player` folder is not among them: the player is not an entity of a level, and the folder never holds
 * one (the owner, 2026-11-22).
 */
export const ENTITY_CATEGORY_IDS = ['fix_inter', 'items', 'npc', 'system'] as const

/**
 * The slot an entity belongs to, read from the first segment of its name.
 */
export type EntityCategory = (typeof ENTITY_CATEGORY_IDS)[number]

/**
 * Reads the category of an entity out of its name.
 *
 * @param name The name of the DLF object.
 *
 * @returns Its category, or `undefined` when the first segment is not one the game uses.
 */
export function categoryOf(name: string): EntityCategory | undefined {
  const [segment] = name.split('/', 1)

  return ENTITY_CATEGORY_IDS.find((category) => {
    return category === segment
  })
}

/**
 * Reads the model of an entity out of its path: the last segment, without the `.asl` some of them carry.
 *
 * @param name The name of the DLF object, like `fix_inter/light_door`.
 *
 * @returns The model, like `light_door`.
 */
export function entityKindOf(name: string): string {
  const segment = name.slice(name.lastIndexOf('/') + 1)

  if (segment.endsWith('.asl')) {
    return segment.slice(0, -4)
  }

  return segment
}

/**
 * Reads the name an entity has in the game: the model and the identifier on four digits, like `light_door_0113`.
 *
 * @remarks
 * The list and the entity editor write the same name (2026-11-22, the owner: the rows read the game's names), so the
 * rule lives here once.
 *
 * @param object The interactive object of the DLF.
 *
 * @returns The name of the entity in the game.
 */
export function entityNameOf(object: Pick<ArxInteractiveObject, 'identifier' | 'name'>): string {
  return `${entityKindOf(object.name)}_${object.identifier.toString().padStart(4, '0')}`
}
