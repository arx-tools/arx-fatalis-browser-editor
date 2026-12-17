import { Box3, Group, Raycaster, Sphere, Vector2, type Mesh, type Object3D, type PerspectiveCamera } from 'three'
import type { ArxInteractiveObject } from 'arx-convert/types'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { arxVector3toVector3 } from '../../../../generator/meshes.ts'
import type { ZipFiles } from '../source/zipFiles.ts'
import { createMissingModel } from './interactiveModel/missingModel.ts'
import { modelPathOf } from './interactiveModel/paths.ts'
import { disposeModelGroups, loadInteractiveModel, placeByEntityAngles } from './interactiveModel/views.ts'

/**
 * The middle of the view, in normalized device coordinates: where the crosshair of the walkable view is.
 */
const CROSSHAIR_POINT = new Vector2(0, 0)

/**
 * The models of the entities of a level, as one group over the scene.
 *
 * @remarks
 * Every interactive object of the DLF gets the model the game draws at its place, the one its script asks for or its
 * own name (`modelPathOf`). The **cache is by the path of the model**: the levels share their models (the level 11 has
 * 445 entities, most of them a `human_base`), so an FTL is loaded once, and the instances are clones that share the
 * geometries and the materials of it: the draw calls are the only cost of an instance. A model the data directory does
 * not have is a **sign of a missing model** at the place of the entity (two planes with the words on them, see
 * `missingModel.ts`), so the place is not a hole: the editor says the path once, and the level stays editable.
 *
 * The pieces of the model are **not** the pieces of the level: they are not pickable, they do not take part in the
 * selection, and the group is drawn over the mesh of the level (the game draws its interactive objects over the scene
 * the same way). The group carries the index of the entity of every instance in `userData.entityIndex`, the sphere of
 * the model in `userData.bounds` for the pick, and the local box of it in `userData.localBounds` for the selection box
 * of the entities.
 */
export type EntityModels = {
  /**
   * The group of the models, one group for each entity of the level.
   */
  readonly group: Group
  /**
   * Frees the geometries and the materials of the models.
   */
  readonly dispose: () => void
}

/**
 * The bounds of the model of an entity, in the local space of the model.
 */
type ModelBounds = {
  /**
   * The box around the model, which is what the selection box of the entities reads.
   */
  readonly box: Box3
  /**
   * The sphere around the model, which is what the pick of the crosshair tests first.
   */
  readonly sphere: Sphere
}

/**
 * Reads the bounds of the model of an entity, in the local space of the model.
 *
 * @param template The group of the model the instance is a clone of.
 *
 * @returns The box and the sphere around the model.
 */
function boundsOfModelOf(template: Group): ModelBounds {
  const box = new Box3().setFromObject(template)

  return { box, sphere: box.getBoundingSphere(new Sphere()) }
}

/**
 * Loads the models of every entity of a level.
 *
 * @remarks
 * An entity is drawn where the DLF puts it, with the angles the game turns it by (`placeByEntityAngles`). The load is
 * one FTL per distinct model, in the order of the DLF list: the group of an instance is the clone of the template, so
 * the instances of the same model cost their draw calls only.
 *
 * @param map The map the store loaded.
 * @param fetchImpl The fetch to read the data directory with.
 * @param zipFiles The files of the zip the level came from, when it came from one: its models win over the game's own.
 *
 * @returns The group of the models, with the dispose of them.
 */
export async function loadEntityModels(
  map: ArxMap,
  fetchImpl: typeof fetch = fetch,
  zipFiles?: ZipFiles,
): Promise<EntityModels> {
  const group = new Group()

  group.name = 'entity-models'

  const templates = new Map<string, Group>()
  const bounds = new Map<string, ModelBounds>()
  /**
   * The sign of the models the data directory does not have: one sprite, shared by every missing model of the level.
   *
   * @remarks
   * It is built with the models, before the load: a level of the game has every model of its data directory, and a
   * level opened without one draws it for every entity whose model is missing.
   */
  const missingModel = createMissingModel()

  // the list is read as it was when the load started: a step that adds or takes an entity out while the files are on
  // their way writes the level, and the group is about the list of the moment the read began (the view reads the models
  // again if the list moved on, see `View3DWidget`)
  for (const [index, entity] of [...map.dlf.interactiveObjects].entries()) {
    const modelPath = await modelPathOf(entity, fetchImpl, zipFiles)

    if (!templates.has(modelPath)) {
      const model = await loadInteractiveModel(modelPath, fetchImpl, zipFiles)
      let template = model

      if (template === undefined) {
        // one line per model: a data directory without an FTL is a level the editor still opens, and the place of its
        // entities shows the sign of a missing model
        template = missingModel
        console.warn(
          `[entity-models] the data directory has no ${modelPath}; the sign of a missing model stands in its place.`,
        )
      }

      templates.set(modelPath, template)
      bounds.set(modelPath, boundsOfModelOf(template))
    }

    const template = templates.get(modelPath)

    if (template === undefined) {
      continue
    }

    const instance = template.clone(true)

    instance.position.copy(arxVector3toVector3(entity.position))
    placeByEntityAngles(instance, entity.orientation)
    instance.visible = !map.isHiddenEntity(entity)
    instance.userData.entityIndex = index
    instance.userData.bounds = bounds.get(modelPath)?.sphere.clone()
    instance.userData.localBounds = bounds.get(modelPath)?.box.clone()
    group.add(instance)
  }

  return {
    group,
    dispose: (): void => {
      disposeModelGroups(group)
    },
  }
}

/**
 * Tells the models which entities of a hidden group are off the view.
 *
 * @remarks
 * The models are built once for the list of the level: a group that is shown or hidden writes the visibility of the
 * instances, so the picking and the renderer leave the hidden models out. The outline and the selection read the models
 * through their own state, so a hidden entity selected from the list stays editable.
 *
 * @param models The group {@link loadEntityModels} built.
 * @param map The level the models belong to.
 */
export function updateEntityModelVisibility(models: Group, map: ArxMap): void {
  for (const instance of models.children) {
    const index: unknown = instance.userData.entityIndex

    if (typeof index !== 'number') {
      continue
    }

    const entity = map.entities.at(index)

    if (entity === undefined) {
      continue
    }

    instance.visible = !map.isHiddenEntity(entity)
  }
}

/**
 * Moves the models to the places and the angles the entities have now.
 *
 * @remarks
 * The instances are built once, when the level is attached, so an edit of an entity (the drop to the floor of the entity
 * editor, and the undo or the redo of that step) has to write them. The matrices go with the write: the pick of the
 * crosshair reads the bounds of the instance from its world matrix, and the next frame of the view has not drawn yet.
 *
 * @param models The group {@link loadEntityModels} built.
 * @param entities The interactive objects of the level, in the order of the DLF.
 */
export function updateEntityModels(models: Group, entities: readonly ArxInteractiveObject[]): void {
  for (const instance of models.children) {
    if (!(instance instanceof Group)) {
      continue
    }

    const index: unknown = instance.userData.entityIndex

    if (typeof index !== 'number') {
      continue
    }

    const entity = entities.at(index)

    if (entity === undefined) {
      continue
    }

    instance.position.copy(arxVector3toVector3(entity.position))
    placeByEntityAngles(instance, entity.orientation)
    instance.updateMatrixWorld(true)
  }
}

/**
 * A model of an entity under the crosshair of a view: the entity, and how far its model is.
 */
export type EntityModelHit = {
  /**
   * How far the model stands from the camera, in the units of the level.
   */
  readonly distance: number
  /**
   * The index of the entity in the DLF list.
   */
  readonly index: number
}

/**
 * Reads the entity whose model the crosshair of a view points at.
 *
 * @remarks
 * The markers of the first slice picked a sprite at the place of the entity; the models are the things the author sees,
 * so the ray reads their triangles (2026-11-28, the owner). The cost is kept down by the bounds of every model: a ray
 * that misses the sphere of an instance is not a raycast on the model (the level 11 has 445 entities), and a model
 * **behind the level is not the target** of the crosshair, the way the model of the player is not: the wall is what the
 * author looks at.
 *
 * @param camera The camera of the view.
 * @param models The group {@link loadEntityModels} built.
 * @param level The meshes of the level, the thing that hides a model.
 *
 * @returns The entity and the distance of its model, or `undefined` when no model is under the crosshair.
 */
export function entityModelHitAt(
  camera: PerspectiveCamera,
  models: Group,
  level: readonly Mesh[],
): EntityModelHit | undefined {
  if (!models.visible) {
    return undefined
  }

  camera.updateMatrixWorld()

  const raycaster = new Raycaster()

  raycaster.near = camera.near
  raycaster.far = camera.far
  raycaster.setFromCamera(CROSSHAIR_POINT, camera)

  const sphere = new Sphere()
  const candidates: Array<{ readonly instance: Object3D; readonly index: number }> = []

  for (const instance of models.children) {
    const { bounds, entityIndex } = instance.userData as { bounds?: unknown; entityIndex?: unknown }

    if (typeof entityIndex !== 'number' || !(bounds instanceof Sphere) || !instance.visible) {
      continue
    }

    sphere.copy(bounds).applyMatrix4(instance.matrixWorld)

    // the ray misses the model of the entity: the triangles of it are not read (the level 11 has 445 of these)
    if (!raycaster.ray.intersectsSphere(sphere)) {
      continue
    }

    candidates.push({ instance, index: entityIndex })
  }

  // no model is near the crosshair: the level is not read at all, the pick of the face behind the models follows this
  // call on the same frame, and a long ray of the level costs 11,6 ms on level 11 (measured, see `pickInterval.ts`)
  if (candidates.length === 0) {
    return undefined
  }

  const wallHit = raycaster.intersectObjects([...level], false)[0]
  let nearestDistance = camera.far

  if (wallHit !== undefined) {
    nearestDistance = wallHit.distance
  }

  let nearest: EntityModelHit | undefined

  for (const candidate of candidates) {
    const hit = raycaster.intersectObject(candidate.instance, true)[0]

    if (hit === undefined || hit.distance >= nearestDistance) {
      continue
    }

    nearest = { distance: hit.distance, index: candidate.index }
    nearestDistance = hit.distance
  }

  return nearest
}

/**
 * Reads the entity whose model the crosshair of a view points at.
 *
 * @param camera The camera of the view.
 * @param models The group {@link loadEntityModels} built.
 * @param level The meshes of the level, the thing that hides a model.
 *
 * @returns The index of the entity in the DLF list, or `undefined` when no model is under the crosshair.
 */
export function entityModelIndexAt(
  camera: PerspectiveCamera,
  models: Group,
  level: readonly Mesh[],
): number | undefined {
  return entityModelHitAt(camera, models, level)?.index
}

/**
 * Reads the local box of the model of an entity of the models group.
 *
 * @remarks
 * The box is the one the model has in its own space, so the selection box of the entities transforms it by the place
 * and the angles the entity has now. The box belongs to the group: the caller copies it before it changes it.
 *
 * @param models The group the view has.
 * @param index The entity, by its index in the DLF.
 *
 * @returns The local box of the model, or `undefined` when the group has no model for the entity.
 */
export function localBoundsOfEntityModel(models: Group | undefined, index: number): Box3 | undefined {
  if (models === undefined) {
    return undefined
  }

  for (const instance of models.children) {
    if (!(instance instanceof Group) || instance.userData.entityIndex !== index) {
      continue
    }

    const bounds: unknown = instance.userData.localBounds

    if (bounds instanceof Box3) {
      return bounds
    }

    return undefined
  }

  return undefined
}
