import type { ArxFTL, ArxInteractiveObject, ArxRotation } from 'arx-convert/types'
import { FTL } from 'arx-convert'
import { explode } from 'node-pkware/simple'
import {
  AdditiveBlending,
  Euler,
  Group,
  MathUtils,
  Mesh,
  Quaternion,
  Vector3,
  type Box3,
  type BufferGeometry,
  type Material,
} from 'three'
import { arxVector3toVector3 } from '../../../../../generator/meshes.ts'
import { readDataFile } from '../../source/dataDir.ts'
import { stemOf } from '../../source/dataDir/url.ts'
import type { ZipFiles } from '../../source/zipFiles.ts'
import { appearanceOfEntity } from './appearance.ts'
import type { AppearanceWorld } from './appearanceWorld.ts'
import { boundsOfSelection, geometryOfModel, goreTexturesOf } from './geometry.ts'
import { disposeMaterial, materialsOf } from './materials.ts'
import { applyMeshTweaksOf, type PartialTweak } from './meshTweak.ts'

/**
 * The fingerprint and the world of the events a model is loaded with.
 */
export type EntityModelLoadOptions = {
  /**
   * The fingerprint of the level, whose script edits are keyed by the path.
   */
  readonly levelFingerprint?: string
  /**
   * The other entities, the sender and the parameters of the events, when the caller has them.
   */
  readonly world?: AppearanceWorld
}

/**
 * The first three bytes of an FTL the game stores uncompressed.
 */
const FTL_MAGIC = 'FTL'

/**
 * Unpacks an FTL the way the game reads it.
 *
 * @remarks
 * The data directory of the game keeps the models as the PAK has them: an uncompressed file starts with `FTL`, and the
 * engine blasts every other stream (`ARX_FTL_Load` in `src/graphics/data/FTL.cpp`). The level files go through the
 * same unpacking (`unpackArxFile`), and a model read raw is not a mesh the parser can take.
 *
 * @param bytes The file as the data directory has it.
 *
 * @returns The bytes of the FTL, ready for the parser.
 */
function unpackedFtlOf(bytes: ArrayBuffer): ArrayBuffer {
  const head = new Uint8Array(bytes, 0, Math.min(FTL_MAGIC.length, bytes.byteLength))
  const plain = head.every((byte, index) => {
    return byte === (FTL_MAGIC.codePointAt(index) ?? 0)
  })

  if (plain) {
    return bytes
  }

  return explode(bytes)
}

/**
 * Applies the texture names the scripts of an entity swap (`TWEAK SKIN`) to the containers of its FTL.
 *
 * @param ftl The model of the entity.
 * @param replacements The names of the new textures, keyed by the stem of the old one.
 */
function applyTextureReplacementsOf(ftl: ArxFTL, replacements: ReadonlyMap<string, string> | undefined): void {
  if (replacements === undefined || replacements.size === 0) {
    return
  }

  for (const container of ftl.textureContainers) {
    const replacement = replacements.get(stemOf(container.filename).toLowerCase())

    if (replacement === undefined) {
      continue
    }

    // the script names the new texture without its extension: the game appends the extensions of the texture loader,
    // and the material reads the file through the same candidates (materials.ts)
    container.filename = replacement
  }
}

/**
 * Reads the bytes of a model file: the zip of the level first, then the data directory, then the url of the build.
 *
 * @param modelPath The path of the FTL inside the data directory.
 * @param fetchImpl The fetch to read the data directory with.
 * @param zipFiles The files of the zip the level came from, when it came from one.
 * @param modelUrl The url of the model, when the build carries it without a data directory.
 *
 * @returns The bytes of the file, or `undefined` when no source has it.
 */
async function modelBytesOf(
  modelPath: string,
  fetchImpl: typeof fetch,
  zipFiles: ZipFiles | undefined,
  modelUrl: string | undefined,
): Promise<ArrayBuffer | undefined> {
  let bytes = await readDataFile(modelPath, fetchImpl)

  if (zipFiles !== undefined) {
    const fromZip = await zipFiles.read(modelPath)

    if (fromZip !== undefined) {
      bytes = fromZip
    }
  }

  if (bytes === undefined && modelUrl !== undefined) {
    const response = await fetchImpl(modelUrl)

    if (!response.ok) {
      return undefined
    }

    bytes = await response.arrayBuffer()
  }

  return bytes
}

/**
 * The axes the game turns an entity around.
 */
const X_AXIS = new Vector3(1, 0, 0)

const Y_AXIS = new Vector3(0, 1, 0)

const Z_AXIS = new Vector3(0, 0, 1)

/**
 * Turns the angles of a DLF entity into radians.
 *
 * @param degrees The angle of the game, in degrees.
 *
 * @returns The angle in radians.
 */
function degreesToRadians(degrees: number): number {
  return (degrees * Math.PI) / 180
}

/**
 * What a view of a model leaves out.
 */
export type InteractiveModelOptions = {
  /**
   * Leaves the faces of the gore textures out, the way the game draws a whole body.
   *
   * @remarks
   * The player of the game never shows its gore (`ARX_INTERACTIVE_HideGore(entities.player(), 1)` on load), and an NPC
   * of the level shows it only when something opened its body. The editor draws the bodies whole, so the gore stays
   * out; a later body variant would turn it back on, the way `ARX_INTERACTIVE_HideGore(io)` does with no flag.
   */
  readonly hideGore?: boolean
  /**
   * The url of the model, for the case the data directory has no such file.
   *
   * @remarks
   * A level made from nothing has no data directory to read the player's model from, and the generator carries it: the
   * url is where the file of the build is read. A data directory that has the model wins over it, so a level of the game
   * draws the model of its own install.
   */
  readonly modelUrl?: string
  /**
   * The urls of the textures of the model, by the name its containers store.
   *
   * @remarks
   * A level made from nothing has no data directory, and the model of the generator draws with flat colors without its
   * textures: the map says where the build keeps the files, and a data directory that has one wins over it (the way the
   * model itself does).
   */
  readonly textureUrls?: Readonly<Record<string, string>>
  /**
   * The textures the scripts of the entity swap, keyed by the stem of the old texture.
   *
   * @remarks
   * A `TWEAK SKIN` command replaces a texture of the current model with another one at the load of a level, and the
   * model has to draw the new one (TODO 477). The new name is the one the script writes (without an extension), and the
   * texture read tries the extensions of the game.
   */
  readonly textureReplacements?: ReadonlyMap<string, string>
  /**
   * The partial `TWEAK` commands the scripts of the entity apply.
   *
   * @remarks
   * A `TWEAK HEAD`/`TORSO`/`LEGS` replaces one part of the current model; the parts merge in the order of the
   * engine's `CreateIntermediaryMesh` (TODO 477).
   */
  readonly partialTweaks?: readonly PartialTweak[]
  /**
   * The opacity the `SETTRANSPARENCY` command leaves: one is fully opaque, zero is fully transparent.
   *
   * @remarks
   * The engine draws an entity the command made transparent with additive blending and this factor, so the level
   * behind it stays visible; the editor follows that (TODO 477).
   */
  readonly opacity?: number
  /**
   * The files of the zip the level came from, when it came from one.
   *
   * @remarks
   * A custom level carries the models and the textures it uses, and the file of the zip wins over the game's own: a
   * model the author added or re-textured draws what the zip has (2026-11-30, the owner).
   */
  readonly zipFiles?: ZipFiles
}

/**
 * The options of {@link loadInteractiveModel}: the files and the appearance of the entity.
 */
export type InteractiveModelLoadOptions = Pick<
  InteractiveModelOptions,
  'opacity' | 'partialTweaks' | 'textureReplacements' | 'zipFiles'
>

/**
 * The meshes of an interactive model: the whole one, and the variant the game draws in first person.
 */
export type InteractiveModelViews = {
  readonly whole: Mesh
  /**
   * The mesh without the faces of the selection, hidden by default.
   *
   * @remarks
   * The game hides the `1st` selection of the player in first person (`ARX_INTERACTIVE_Show_Hide_1st`), so the model
   * drawn while the camera stands on the spawn has no head and no chest. It is `undefined` when the model has no such
   * selection, or the selection is empty.
   */
  readonly firstPerson: Mesh | undefined
  /**
   * The group that holds the meshes: the caller moves and turns this one.
   */
  readonly group: Group
  /**
   * The bounds of the selection in the local space of the group, or `undefined` when there is no such selection.
   */
  readonly selectionBounds: Box3 | undefined
}

/**
 * Loads the model of an interactive object: its mesh, its textures, and the variant of a first person view.
 *
 * @remarks
 * The FTL is the game's own model file, so the shape is the one the game draws. The faces of the model are grouped by
 * their texture (one material for each), and the model is put in a group at the origin: the caller moves it to the place
 * and the angle of the thing it draws (an entity, or the player of the level).
 *
 * @param modelPath The path of the FTL inside the data directory.
 * @param selectionName The name of the selection the first person variant keeps out.
 * @param fetchImpl The fetch to read the data directory with.
 * @param options What the view reads and leaves out.
 *
 * @returns The meshes and the group of the model, or `undefined` when neither the zip nor the data directory has it.
 */
export async function loadInteractiveModelViews(
  modelPath: string,
  selectionName: string,
  fetchImpl: typeof fetch = fetch,
  options: InteractiveModelOptions = {},
): Promise<InteractiveModelViews | undefined> {
  // the zip of a custom level carries the models of the level, and its file wins over the game's own
  const bytes = await modelBytesOf(modelPath, fetchImpl, options.zipFiles, options.modelUrl)

  if (bytes === undefined) {
    return undefined
  }

  let ftl = FTL.load(unpackedFtlOf(bytes))

  for (const partialTweak of options.partialTweaks ?? []) {
    const tweakBytes = await modelBytesOf(partialTweak.modelPath, fetchImpl, options.zipFiles, undefined)

    if (tweakBytes === undefined) {
      continue
    }

    ftl = applyMeshTweaksOf(ftl, FTL.load(unpackedFtlOf(tweakBytes)), partialTweak.parts)
  }

  applyTextureReplacementsOf(ftl, options.textureReplacements)

  const materials = await materialsOf(ftl, fetchImpl, options.textureUrls, options.zipFiles)

  const transparency = Math.min(1, Math.max(0, options.opacity ?? 1))

  if (transparency < 1) {
    for (const material of materials) {
      material.transparent = true
      material.opacity = transparency
      material.depthWrite = false
      material.blending = AdditiveBlending
      material.needsUpdate = true
    }
  }

  let gore: Set<number> | undefined

  if (options.hideGore === true) {
    gore = goreTexturesOf(ftl)
  }

  const whole = new Mesh(geometryOfModel(ftl, { textures: gore }), materials)
  const selected = ftl.selections.find((selection) => {
    return selection.name === selectionName
  })?.selected
  const hasSelection = selected !== undefined && selected.length > 0
  let firstPerson: Mesh | undefined
  let selectionBounds: Box3 | undefined

  if (hasSelection) {
    firstPerson = new Mesh(geometryOfModel(ftl, { vertices: new Set(selected), textures: gore }), materials)
    selectionBounds = boundsOfSelection(ftl, selected)
  }

  const group = new Group()

  group.name = 'interactive-model'
  group.add(whole)

  if (firstPerson !== undefined) {
    firstPerson.name = 'interactive-model-first-person'
    firstPerson.visible = false
    group.add(firstPerson)
  }

  return { whole, firstPerson, group, selectionBounds }
}

/**
 * Loads the model of an interactive object: its mesh and its textures.
 *
 * @remarks
 * The FTL is the game's own model file, so the shape is the one the game draws. The faces of the model are grouped by
 * their texture (one material for each), and the model is put in a group at the origin: the caller moves it to the place
 * and the angle of the thing it draws (an entity, or the player of the level).
 *
 * @param modelPath The path of the FTL inside the data directory.
 * @param fetchImpl The fetch to read the data directory with.
 * @param options The files of the zip and the appearance of the entity.
 *
 * @returns The group of the model, or `undefined` when neither the zip nor the data directory has it.
 */
export async function loadInteractiveModel(
  modelPath: string,
  fetchImpl: typeof fetch = fetch,
  options: InteractiveModelLoadOptions = {},
): Promise<Group | undefined> {
  const views = await loadInteractiveModelViews(modelPath, '', fetchImpl, options)

  return views?.group
}

/**
 * Reads the names of the textures a model draws with.
 *
 * @remarks
 * A copied entity brings its model, and the model names its textures in its containers: the textures of the source level
 * go with the model when the entity is copied to another level (TODO 463). The files are read from the zip of the source
 * level, so only the textures the source itself has are copied; a texture of the game stays with the game.
 *
 * @param bytes The bytes of the model, as the data directory or the zip has them.
 *
 * @returns The names of the texture containers, each once.
 */
export function textureNamesOfModelOf(bytes: ArrayBuffer): readonly string[] {
  const ftl = FTL.load(unpackedFtlOf(bytes))

  return [
    ...new Set(
      ftl.textureContainers.map((container) => {
        return container.filename
      }),
    ),
  ]
}

/**
 * The degrees of an angle, kept in the range the game's `MAKEANGLE` keeps.
 *
 * @param angle The value to keep in the range of the game.
 *
 * @returns The angle in `[0, 360)`.
 */
export function normalizedDegreesOf(angle: number): number {
  return ((angle % 360) + 360) % 360
}

/**
 * The quaternion the game turns an entity with, from its `a`/`b`/`g` angles.
 *
 * @remarks
 * The game does not turn a static entity with `toRotationMatrix`: `RenderInter` (`Interactive.cpp`) sets the yaw to
 * `270 - yaw` first, and then builds the rotation of `toQuaternion`, which is `Rz(-roll) * Rx(pitch) * Ry(yaw)`.
 * The editor's mesh is `M(x, y, z) = (-x, -y, z)`, a half turn around the z axis, and the game's scene goes through
 * the same `M`, so the rotation of the entity is `M * R * M^-1`: the roll keeps its sign, and the pitch and the yaw
 * turn to the other side. The double door of the throne room then stands in the plane of its arch, facing the stairs.
 *
 * @param orientation The orientation of the entity, in degrees.
 *
 * @returns The quaternion of the model in the scene of the editor.
 */
export function entityQuaternionOf(orientation: ArxRotation): Quaternion {
  const pitch = degreesToRadians(-orientation.a)
  const yaw = degreesToRadians(orientation.b - 270)
  const roll = degreesToRadians(-orientation.g)

  return new Quaternion()
    .setFromAxisAngle(Z_AXIS, roll)
    .multiply(new Quaternion().setFromAxisAngle(X_AXIS, pitch))
    .multiply(new Quaternion().setFromAxisAngle(Y_AXIS, yaw))
}

/**
 * The `a`/`b`/`g` angles of an entity, from the quaternion its model stands turned by.
 *
 * @remarks
 * It is the inverse of {@link entityQuaternionOf}: the rotation is `Rz(-g) * Rx(-a) * Ry(b-270)`, the order `ZXY` of
 * the Euler angles, and the three angles come back in the range of the game's `MAKEANGLE` (2026-11-30, the owner).
 *
 * @param quaternion The quaternion of the model.
 *
 * @returns The orientation of the entity, in degrees.
 */
export function entityAnglesOf(quaternion: Quaternion): ArxRotation {
  const euler = new Euler().setFromQuaternion(quaternion, 'ZXY')

  return {
    a: normalizedDegreesOf(-MathUtils.radToDeg(euler.x)),
    b: normalizedDegreesOf(MathUtils.radToDeg(euler.y) + 270),
    g: normalizedDegreesOf(-MathUtils.radToDeg(euler.z)),
  }
}

/**
 * Turns a model the way the game turns a static entity.
 *
 * @param group The model to turn.
 * @param orientation The orientation of the entity, in degrees.
 */
export function placeByEntityAngles(group: Group, orientation: ArxRotation): void {
  group.quaternion.copy(entityQuaternionOf(orientation))
}

/**
 * Loads the model of one interactive object, and puts it at the place and the angle of the entity.
 *
 * @remarks
 * The model and the texture swaps are the ones the first-load events of the entity's scripts leave
 * ({@link appearanceOfEntity}), the FTL is the game's own model file, so the shape is the one the game draws. The DLF
 * position is the local space of the level: the scene position of the FTS is the offset the camera adds at load, and
 * the map's own polygons are drawn in this same local space (`ArxMap.finalize` keeps the two together).
 *
 * @param entity The interactive object of the DLF.
 * @param fetchImpl The fetch to read the data directory with.
 * @param zipFiles The files of the zip the level came from, when it came from one: its scripts and models win over the
 * game's own.
 * @param options The fingerprint of the level and the world of the events, or the fingerprint alone.
 *
 * @returns The group of the model, or `undefined` when neither the zip nor the data directory has it.
 */
export async function loadEntityModelOf(
  entity: ArxInteractiveObject,
  fetchImpl: typeof fetch = fetch,
  zipFiles?: ZipFiles,
  options: string | EntityModelLoadOptions = {},
): Promise<Group | undefined> {
  let source: EntityModelLoadOptions = {}

  if (typeof options === 'string') {
    source = { levelFingerprint: options }
  } else {
    source = options
  }

  const appearance = await appearanceOfEntity(
    entity,
    { fetchImpl, zipFiles, levelFingerprint: source.levelFingerprint },
    undefined,
    source.world,
  )
  const group = await loadInteractiveModel(appearance.modelPath, fetchImpl, {
    zipFiles,
    textureReplacements: appearance.textureReplacements,
    partialTweaks: appearance.partialTweaks,
    opacity: appearance.opacity,
  })

  if (group === undefined) {
    return undefined
  }

  group.position.copy(arxVector3toVector3(entity.position))
  placeByEntityAngles(group, entity.orientation)
  group.scale.setScalar(appearance.scale)

  return group
}

/**
 * Takes the meshes of a model out of the scene, and frees them.
 *
 * @remarks
 * The models of the entities are a group over the scene, one group per entity and the meshes of the FTL under it: the
 * walk takes every mesh, and frees a geometry or a material only once, because the instances of a model share them.
 *
 * @param group The group {@link loadEntityModelOf} built, or the group of a level's entities.
 */
export function disposeModelGroups(group: Group): void {
  const geometries = new Set<BufferGeometry>()
  const materials = new Set<Material>()

  group.traverse((child) => {
    if (!(child instanceof Mesh)) {
      return
    }

    geometries.add(child.geometry as BufferGeometry)

    const material = child.material as Material | Material[]

    if (Array.isArray(material)) {
      for (const entry of material) {
        materials.add(entry)
      }
    } else {
      materials.add(material)
    }
  })

  for (const geometry of geometries) {
    geometry.dispose()
  }

  for (const material of materials) {
    disposeMaterial(material)
  }

  group.clear()
}
