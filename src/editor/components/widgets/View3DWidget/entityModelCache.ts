import type { Group, PerspectiveCamera } from 'three'
import { disposeModelGroups } from '../../../modules/level/entities/interactiveModel/views.ts'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import type { ViewScene } from '../shared/viewScene.ts'

/**
 * How many groups of entity models the cache keeps.
 */
const ENTITY_MODEL_CACHE_LIMIT = 4

/**
 * The cache of the entity model groups of the view.
 */
export type EntityModelCache = {
  /**
   * The key of the list the models of the present group stand on.
   */
  key: string | undefined
  /**
   * The key of the list of entities of a level.
   *
   * @param map The level whose list is read.
   *
   * @returns The key of the order of the entity objects.
   */
  readonly listKeyOf: (map: ArxMap) => string
  /**
   * Takes a group of entity models out of the scene, and puts it into the cache.
   *
   * @param group The group of the models.
   * @param scene The scene of the view.
   */
  readonly store: (group: Group, scene: ViewScene<PerspectiveCamera>) => void
  /**
   * Takes a cached group of entity models out of the cache.
   *
   * @param key The key of the list of the group.
   *
   * @returns The group, or `undefined` when the list was not built before.
   */
  readonly take: (key: string) => Group | undefined
  /**
   * Frees the cached groups of entity models.
   */
  readonly clear: () => void
}

/**
 * Builds the cache of the entity model groups: the keys, the groups of the lists before, and the limit of them.
 *
 * @remarks
 * An undo or a redo of a step that changes the list of the entities (a delete, a paste) brings back a list the view
 * already built. The group of the models stands on the same entity objects, so it is kept out of the scene with the
 * key of its list: the way back puts it on the scene at once, without reading the files of every model again.
 *
 * @returns A new cache, with no group yet.
 */
export function createEntityModelCache(): EntityModelCache {
  const cachedGroups = new Map<string, Group>()
  const entityObjectIds = new WeakMap<object, number>()
  let nextEntityObjectId = 0

  /**
   * The stable number of an entity object: the undo puts the same objects back, so the number follows them.
   *
   * @param entity The entity of the DLF.
   *
   * @returns The number of the object.
   */
  function entityObjectIdOf(entity: object): number {
    const known = entityObjectIds.get(entity)

    if (known !== undefined) {
      return known
    }

    const id = nextEntityObjectId

    nextEntityObjectId = nextEntityObjectId + 1
    entityObjectIds.set(entity, id)

    return id
  }

  const cache: EntityModelCache = {
    key: undefined,
    listKeyOf: (map: ArxMap): string => {
      return map.entities.map(entityObjectIdOf).join(',')
    },
    store: (group: Group, scene: ViewScene<PerspectiveCamera>): void => {
      scene.scene.remove(group)

      if (cache.key === undefined) {
        disposeModelGroups(group)

        return
      }

      const previous = cachedGroups.get(cache.key)

      if (previous !== undefined && previous !== group) {
        disposeModelGroups(previous)
      }

      cachedGroups.delete(cache.key)
      cachedGroups.set(cache.key, group)

      while (cachedGroups.size > ENTITY_MODEL_CACHE_LIMIT) {
        const oldest = cachedGroups.entries().next()

        if (oldest.done) {
          break
        }

        cachedGroups.delete(oldest.value[0])
        disposeModelGroups(oldest.value[1])
      }
    },
    take: (key: string): Group | undefined => {
      const group = cachedGroups.get(key)

      if (group !== undefined) {
        cachedGroups.delete(key)
      }

      return group
    },
    clear: (): void => {
      for (const group of cachedGroups.values()) {
        disposeModelGroups(group)
      }

      cachedGroups.clear()
      cache.key = undefined
    },
  }

  return cache
}
