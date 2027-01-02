import { Box3, Group, Raycaster, Sphere, Vector2, type Mesh, type Object3D, type PerspectiveCamera } from 'three'
import type { ArxInteractiveObject } from 'arx-convert/types'
import type { ArxMap } from '../../../../generator/ArxMap.ts'
import { categoryOf } from '../../../../generator/arxMap/entityNames.ts'
import { arxVector3toVector3, floorBelow } from '../../../../generator/meshes.ts'
import { zipFilesWithAssetsOf } from '../assets/assetFiles.ts'
import type { ZipFiles } from '../source/zipFiles.ts'
import { appearanceOfEntity, type EntityAppearance, type EntityScriptSource } from './interactiveModel/appearance.ts'
import { appearanceWorldOfMap } from './interactiveModel/appearanceWorld.ts'
import {
  HALO_ANIMATED_CAMERA_DEPTH,
  HALO_FIXED_CAMERA_DEPTH,
  haloGroupOf,
  shadowMeshOf,
} from './interactiveModel/effects.ts'
import { createMissingModel } from './interactiveModel/missingModel.ts'
import { entityScriptPathsOf } from './interactiveModel/paths.ts'
import type { ScriptProgram } from './interactiveModel/scriptProgram.ts'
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
 * own name, the one the first-load events of its scripts leave (`appearanceOfEntity`). The **cache is by the appearance
 * of the model**: the levels share their models (the level 11 has 445 entities, most of them a `human_base`), so an FTL
 * is loaded once, and the instances are clones that share the geometries and the materials of it: the draw calls are
 * the only cost of an instance. Two entities with the same model but different texture swaps get their own template,
 * because the material of a model holds the texture. A model the data directory does not have is a **sign of a missing
 * model** at the place of the entity (two planes with the words on them, see `missingModel.ts`), so the place is not a
 * hole: the editor says the path once, and the level stays editable.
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
 * The source of the model and the cache the load of the level keeps for a later refresh of a single entity.
 */
type EntityModelLoader = {
  /**
   * The fetch to read the data directory with.
   */
  readonly fetchImpl: typeof fetch
  /**
   * The files of the zip the level came from, with the assets of the level, when it has files.
   */
  zipFiles: ZipFiles | undefined
  /**
   * The fingerprint of the level, whose edits of the scripts are keyed by the path.
   */
  readonly levelFingerprint: string | undefined
  /**
   * The sign of the models the data directory does not have, shared by every missing model of the level.
   */
  readonly missingModel: Group
  /**
   * The template of every appearance the load has built.
   */
  readonly templates: Map<string, Group>
  /**
   * The bounds of the templates, by the key of the appearance.
   */
  readonly bounds: Map<string, ModelBounds>
  /**
   * How many instances draw with a template, by the key of the appearance.
   */
  readonly templateUses: Map<string, number>
  /**
   * The template key of every entity, by its index in the DLF list.
   */
  readonly templateKeys: Map<number, string>
  /**
   * The parsed programs of the scripts, by the path of the script.
   */
  readonly scriptEvents: Map<string, Promise<ScriptProgram | undefined>>
  /**
   * The chain of the refreshes of the group, so a close that follows a close reads the scripts after the one before.
   */
  refreshQueue: Promise<void>
}

/**
 * The loaders of the model groups, by the group they built.
 */
const modelLoaders = new WeakMap<Group, EntityModelLoader>()

/**
 * The entity and the model an instance of it is built from.
 */
type EntityInstanceOptions = {
  /**
   * The model, the tweaks and the opacity the instance draws with.
   */
  readonly appearance: EntityAppearance
  /**
   * The level, for the floor under the shadow of the entity.
   */
  readonly map: ArxMap
  /**
   * The interactive object of the DLF.
   */
  readonly entity: ArxInteractiveObject
  /**
   * Whether the entity is in a hidden group.
   */
  readonly hiddenByGroup: boolean
  /**
   * The index of the entity in the DLF list.
   */
  readonly index: number
  /**
   * Whether the entities the scripts hide with `OBJECT_HIDE` are drawn.
   */
  readonly showHiddenEntities: boolean
  /**
   * The template of the appearance.
   */
  readonly template: Group
  /**
   * The box and the sphere around the template.
   */
  readonly templateBounds: ModelBounds
}

/**
 * Reads the key of the cache of the model templates: the model, the partial tweaks, the texture swaps and the opacity it
 * draws with.
 *
 * @param appearance The model and the texture swaps of an entity.
 *
 * @returns The key of the template of the appearance.
 */
function templateKeyOf(appearance: EntityAppearance): string {
  const tweaks = appearance.partialTweaks
    .map((tweak) => {
      return `${tweak.parts.join('+')}:${tweak.modelPath}`
    })
    .join('|')
  const swaps = [...appearance.textureReplacements]
    .map(([oldName, newName]) => {
      return `${oldName}=${newName}`
    })
    .toSorted()
    .join(';')
  return `${appearance.modelPath}\n${tweaks}\n${swaps}\n${appearance.opacity}`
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
 * Reads the source of the scripts and the models of the loader.
 *
 * @param loader The loader of the models of the level.
 *
 * @returns The source the scripts of the level are read with.
 */
function scriptSourceOf(loader: EntityModelLoader): EntityScriptSource {
  return { fetchImpl: loader.fetchImpl, zipFiles: loader.zipFiles, levelFingerprint: loader.levelFingerprint }
}

/**
 * Reads the template of an appearance, loading and measuring it when the cache has none.
 *
 * @param loader The loader of the models of the level.
 * @param appearance The appearance of an entity.
 *
 * @returns The key of the appearance, and the template and bounds of its model.
 */
async function templateOf(
  loader: EntityModelLoader,
  appearance: EntityAppearance,
): Promise<{ readonly key: string; readonly template: Group; readonly bounds: ModelBounds }> {
  const key = templateKeyOf(appearance)
  const cachedTemplate = loader.templates.get(key)
  const cachedBounds = loader.bounds.get(key)

  if (cachedTemplate !== undefined && cachedBounds !== undefined) {
    return { key, template: cachedTemplate, bounds: cachedBounds }
  }

  const model = await loadInteractiveModel(appearance.modelPath, loader.fetchImpl, {
    zipFiles: loader.zipFiles,
    textureReplacements: appearance.textureReplacements,
    partialTweaks: appearance.partialTweaks,
    opacity: appearance.opacity,
  })
  let template = model

  if (template === undefined) {
    // one line per model: a data directory without an FTL is a level the editor still opens, and the place of its
    // entities shows the sign of a missing model
    template = loader.missingModel
    console.warn(
      `[entity-models] the data directory has no ${appearance.modelPath}; the sign of a missing model stands in its place.`,
    )
  }

  const bounds = boundsOfModelOf(template)

  loader.templates.set(key, template)
  loader.bounds.set(key, bounds)

  return { key, template, bounds }
}

/**
 * Counts a new instance that draws with a template.
 *
 * @param loader The loader of the models of the level.
 * @param key The key of the appearance of the template.
 */
function retainTemplateOf(loader: EntityModelLoader, key: string): void {
  loader.templateUses.set(key, (loader.templateUses.get(key) ?? 0) + 1)
}

/**
 * Takes an instance out of a template, and frees the template when the last instance of it leaves.
 *
 * @param loader The loader of the models of the level.
 * @param key The key of the appearance of the template.
 */
function releaseTemplateOf(loader: EntityModelLoader, key: string): void {
  const remaining = (loader.templateUses.get(key) ?? 0) - 1

  if (remaining > 0) {
    loader.templateUses.set(key, remaining)

    return
  }

  loader.templateUses.delete(key)

  const template = loader.templates.get(key)

  loader.templates.delete(key)
  loader.bounds.delete(key)

  // the sign of a missing model is shared by every missing model of the level: its group stays for the next one
  if (template !== undefined && template !== loader.missingModel) {
    disposeModelGroups(template)
  }
}

/**
 * Writes whether the group of the models has a halo, so the view can keep the breathing of the halos alive.
 *
 * @param models The group of the models.
 */
function syncHaloFlagOf(models: Group): void {
  models.userData.hasHalo = models.getObjectByName('entity-halo') !== undefined
}

/**
 * Builds the instance of one entity from the template of its appearance.
 *
 * @param options The entity and the model its instance draws with.
 *
 * @returns The group of the instance of the entity.
 */
function instanceOfEntityOf(options: EntityInstanceOptions): Group {
  const { appearance, entity, hiddenByGroup, index, map, showHiddenEntities, template, templateBounds } = options
  const instance = template.clone(true)
  const localBounds = templateBounds.box.clone()

  localBounds.min.multiplyScalar(appearance.scale)
  localBounds.max.multiplyScalar(appearance.scale)

  instance.position.copy(arxVector3toVector3(entity.position))
  placeByEntityAngles(instance, entity.orientation)
  instance.scale.setScalar(appearance.scale)
  instance.userData.entityIndex = index
  instance.userData.bounds = templateBounds.sphere.clone()
  instance.userData.localBounds = localBounds
  instance.userData.scriptHidden = appearance.hidden
  instance.visible = showHiddenEntities || (!hiddenByGroup && !appearance.hidden)

  let cameraDepth = HALO_FIXED_CAMERA_DEPTH

  if (categoryOf(entity.name) === 'npc') {
    cameraDepth = HALO_ANIMATED_CAMERA_DEPTH
  }

  const halo = haloGroupOf(template, appearance.halo, cameraDepth)

  if (halo !== undefined) {
    instance.add(halo)
  }

  const floorMesh = map.solidMeshes[0]

  if (floorMesh !== undefined) {
    const floor = floorBelow(floorMesh, entity.position)

    if (floor !== undefined) {
      const shadow = shadowMeshOf(instance, appearance, entity, templateBounds.box, floor)

      if (shadow !== undefined) {
        instance.add(shadow)
      }
    }
  }

  return instance
}

/**
 * What the load of the entity models reads from its caller.
 */
export type LoadEntityModelsOptions = {
  /**
   * The fetch to read the data directory with.
   */
  readonly fetchImpl?: typeof fetch
  /**
   * The files of the zip the level came from, when it came from one: its models win over the game's own.
   */
  readonly zipFiles?: ZipFiles
  /**
   * Whether the hidden entities (those of a hidden group and those the scripts hide with `OBJECT_HIDE`) are drawn.
   */
  readonly showHiddenEntities?: boolean
  /**
   * Called after every entity, with how many models are in and how many entities the level has.
   */
  readonly onProgress?: (done: number, total: number) => void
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
 * @param options The fetch, the zip, the hidden switch and the progress callback of the load.
 *
 * @returns The group of the models, with the dispose of them.
 */
export async function loadEntityModels(map: ArxMap, options: LoadEntityModelsOptions = {}): Promise<EntityModels> {
  const fetchImpl = options.fetchImpl ?? fetch
  const { zipFiles, showHiddenEntities = false, onProgress } = options
  const group = new Group()

  group.name = 'entity-models'
  group.userData.hasHalo = false

  /**
   * The sign of the models the data directory does not have: one sprite, shared by every missing model of the level.
   *
   * @remarks
   * It is built with the models, before the load: a level of the game has every model of its data directory, and a
   * level opened without one draws it for every entity whose model is missing.
   */
  const missingModel = createMissingModel()
  const loader: EntityModelLoader = {
    fetchImpl,
    zipFiles,
    levelFingerprint: map.fingerprint,
    missingModel,
    templates: new Map(),
    bounds: new Map(),
    templateUses: new Map(),
    templateKeys: new Map(),
    scriptEvents: new Map(),
    refreshQueue: Promise.resolve(),
  }

  modelLoaders.set(group, loader)

  const scriptSource = scriptSourceOf(loader)
  const world = appearanceWorldOfMap(map)

  // the list is read as it was when the load started: a step that adds or takes an entity out while the files are on
  // their way writes the level, and the group is about the list of the moment the read began (the view reads the models
  // again if the list moved on, see `View3DWidget`)
  const entities = [...map.dlf.interactiveObjects]

  for (const [index, entity] of entities.entries()) {
    const appearance = await appearanceOfEntity(entity, scriptSource, loader.scriptEvents, world)
    const { key, template, bounds } = await templateOf(loader, appearance)
    const instance = instanceOfEntityOf({
      appearance,
      entity,
      hiddenByGroup: map.isHiddenEntity(entity),
      index,
      map,
      showHiddenEntities,
      template,
      templateBounds: bounds,
    })

    retainTemplateOf(loader, key)
    loader.templateKeys.set(index, key)
    group.add(instance)
    onProgress?.(index + 1, entities.length)
  }

  syncHaloFlagOf(group)

  return {
    group,
    dispose: (): void => {
      modelLoaders.delete(group)
      disposeModelGroups(group)
    },
  }
}

/**
 * What the append of the entity models reads from its caller.
 */
export type AppendEntityModelsOptions = {
  /**
   * Whether the hidden entities are drawn.
   */
  readonly showHiddenEntities?: boolean
  /**
   * Whether the level and the group are still the ones the load is for.
   */
  readonly isCurrent?: () => boolean
}

/**
 * Adds the models of the entities appended after a place, without reading the list before them again.
 *
 * @remarks
 * A paste or a copy appends to the DLF, and the models of the earlier entities stand on the same objects: the loader of
 * the group loads the new templates and instances only, so the scene keeps the models it already has. The instances are
 * held back until the caller says the list is still the current one; a list that moved on releases the templates it
 * retained and touches nothing in the group.
 *
 * @param models The group of the models, with its loader.
 * @param map The level whose DLF list is read.
 * @param fromIndex The first entity the group does not hold yet.
 * @param options The hidden switch and the check of the current level.
 *
 * @returns True when the models were added, false when the loader is gone or the call was cancelled.
 */
export async function appendEntityModelsOf(
  models: Group,
  map: ArxMap,
  fromIndex: number,
  options: AppendEntityModelsOptions = {},
): Promise<boolean> {
  const {
    showHiddenEntities = false,
    isCurrent = (): boolean => {
      return true
    },
  } = options
  const loader = modelLoaders.get(models)

  if (loader === undefined) {
    return false
  }

  const activeLoader = loader

  // a paste adds the scripts and models of the copied entities to the assets of the level: they have to be in the
  // source of the append before the appearance is read, or the copy falls back to the main script and the base model
  activeLoader.zipFiles = zipFilesWithAssetsOf(activeLoader.zipFiles, map.assets)

  for (const path of map.assets.keys()) {
    activeLoader.scriptEvents.delete(path.toLowerCase())
  }

  const additions: Group[] = []
  const retained: Array<{ readonly index: number; readonly key: string }> = []

  function cleanup(): void {
    for (const entry of retained.toReversed()) {
      releaseTemplateOf(activeLoader, entry.key)
      activeLoader.templateKeys.delete(entry.index)
    }

    retained.length = 0
  }

  const scriptSource = scriptSourceOf(loader)
  const world = appearanceWorldOfMap(map)

  try {
    for (let index = fromIndex; index < map.entities.length; index = index + 1) {
      if (!isCurrent()) {
        cleanup()

        return false
      }

      const entity = map.entities[index]

      if (entity === undefined) {
        continue
      }

      const appearance = await appearanceOfEntity(entity, scriptSource, loader.scriptEvents, world)
      const { key, template, bounds } = await templateOf(loader, appearance)

      retainTemplateOf(loader, key)
      loader.templateKeys.set(index, key)
      retained.push({ index, key })

      if (!isCurrent()) {
        cleanup()

        return false
      }

      additions.push(
        instanceOfEntityOf({
          appearance,
          entity,
          hiddenByGroup: map.isHiddenEntity(entity),
          index,
          map,
          showHiddenEntities,
          template,
          templateBounds: bounds,
        }),
      )
    }
  } catch (error) {
    cleanup()
    throw error
  }

  if (!isCurrent()) {
    cleanup()

    return false
  }

  for (const instance of additions) {
    models.add(instance)
  }

  syncHaloFlagOf(models)

  return true
}

/**
 * Takes the models of the entities after a place out of the group, when the DLF list was truncated at that place.
 *
 * @remarks
 * The undo of an append and the delete of the last entities leave the earlier ones on their objects, so the models
 * before the place stay in the scene. The templates of the removed instances lose their uses; a template no instance
 * draws with any more is freed by the loader.
 *
 * @param models The group of the models, with its loader.
 * @param fromIndex The first index whose model leaves the group.
 *
 * @returns True when the group had a loader and the removal was done.
 */
export function truncateEntityModelsOf(models: Group, fromIndex: number): boolean {
  const loader = modelLoaders.get(models)

  if (loader === undefined) {
    return false
  }

  const removed = models.children.filter((child) => {
    const index: unknown = child.userData.entityIndex

    return typeof index === 'number' && index >= fromIndex
  })

  for (const child of removed) {
    const index = child.userData.entityIndex as number
    const key = loader.templateKeys.get(index)

    if (key !== undefined) {
      releaseTemplateOf(loader, key)
      loader.templateKeys.delete(index)
    }

    models.remove(child)
  }

  syncHaloFlagOf(models)

  return true
}

/**
 * The panels of a script of an entity that changed in a way other than whitespace.
 */
export type EntityModelScriptChange = {
  /**
   * The index of the entity in `map.dlf.interactiveObjects`.
   */
  readonly entityIndex: number
  /**
   * Whether the main script changed.
   */
  readonly main: boolean
  /**
   * Whether the instance script changed.
   */
  readonly instance: boolean
}

/**
 * Reads the models of the entities a non-whitespace script change can touch again.
 *
 * @remarks
 * The instance script of an entity changes the model of that entity; the main script is shared by every entity of the
 * model, so a change of it reloads the models of those entities. The other entities keep their instances. The script
 * events and the templates of the load are reused, and a template no instance draws with any more is freed.
 *
 * The refreshes of one group are chained, so a close that follows a close reads the scripts after the one before and the
 * cache of the events never serves a stale script.
 *
 * @param models The group {@link loadEntityModels} built.
 * @param map The level the models belong to.
 * @param change The entity whose script dialog closed, and the panels that changed.
 * @param showHiddenEntities Whether the hidden entities (those of a hidden group and those the scripts hide with
 * `OBJECT_HIDE`) are drawn.
 *
 * @returns A promise that resolves when the affected instances are rebuilt.
 */
export async function refreshEntityModelsOf(
  models: Group,
  map: ArxMap,
  change: EntityModelScriptChange,
  showHiddenEntities = false,
): Promise<void> {
  const loader = modelLoaders.get(models)

  if (loader === undefined) {
    return
  }

  const run = loader.refreshQueue.then(async () => {
    const target = map.entities.at(change.entityIndex)

    if (target === undefined) {
      return
    }

    const targetPaths = entityScriptPathsOf(target)
    let initial: number[] = []

    if (change.instance) {
      initial = [change.entityIndex]
    }

    const affected = new Set<number>(initial)

    if (change.main) {
      for (const [index, entity] of map.entities.entries()) {
        if (entityScriptPathsOf(entity).main === targetPaths.main) {
          affected.add(index)
        }
      }
    }

    if (affected.size === 0) {
      return
    }

    if (change.main) {
      loader.scriptEvents.delete(targetPaths.main)
    }

    if (change.instance) {
      loader.scriptEvents.delete(targetPaths.instance)
    }

    const scriptSource = scriptSourceOf(loader)
    const world = appearanceWorldOfMap(map)

    for (const index of [...affected].toSorted((left, right) => {
      return left - right
    })) {
      const entity = map.entities.at(index)
      const oldInstance = models.children.find((child) => {
        return child.userData.entityIndex === index
      })

      if (entity === undefined || oldInstance === undefined) {
        continue
      }

      const appearance = await appearanceOfEntity(entity, scriptSource, loader.scriptEvents, world)
      const { key, template, bounds } = await templateOf(loader, appearance)

      // the level may have moved on while the model was on its way: the instance that is gone is not replaced
      if (!models.children.includes(oldInstance)) {
        continue
      }

      const instance = instanceOfEntityOf({
        appearance,
        entity,
        hiddenByGroup: map.isHiddenEntity(entity),
        index,
        map,
        showHiddenEntities,
        template,
        templateBounds: bounds,
      })
      const oldKey = loader.templateKeys.get(index)

      models.remove(oldInstance)
      models.add(instance)
      retainTemplateOf(loader, key)
      loader.templateKeys.set(index, key)

      if (oldKey !== undefined) {
        releaseTemplateOf(loader, oldKey)
      }
    }

    syncHaloFlagOf(models)
  })

  loader.refreshQueue = run.catch(() => {
    // a script that could not be read keeps the instances of the moment; the next close starts from a resolved queue
  })

  await run
}

/**
 * Tells the models which entities are off the view: the ones of a hidden group and the ones the scripts hide with
 * `OBJECT_HIDE`, unless the hidden entities are shown.
 *
 * @remarks
 * The models are built once for the list of the level: a group that is shown or hidden writes the visibility of the
 * instances, so the picking and the renderer leave the hidden models out. The outline and the selection read the models
 * through their own state, so a hidden entity selected from the list stays editable.
 *
 * @param models The group {@link loadEntityModels} built.
 * @param map The level the models belong to.
 * @param showHiddenEntities Whether the hidden entities (those of a hidden group and those the scripts hide with
 * `OBJECT_HIDE`) are drawn.
 */
export function updateEntityModelVisibility(models: Group, map: ArxMap, showHiddenEntities = false): void {
  for (const instance of models.children) {
    const index: unknown = instance.userData.entityIndex

    if (typeof index !== 'number') {
      continue
    }

    const entity = map.entities.at(index)

    if (entity === undefined) {
      continue
    }

    const scriptHidden = instance.userData.scriptHidden === true

    instance.visible = showHiddenEntities || (!map.isHiddenEntity(entity) && !scriptHidden)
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
